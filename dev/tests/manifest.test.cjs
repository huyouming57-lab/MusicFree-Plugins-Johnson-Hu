const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const src=fs.readFileSync(process.env.YOUTUBE_TEST_FILE||path.join(__dirname,"../../plugins/Youtube.js"),"utf8");
const id="aqz-KE-bpKQ", host="https://cdn.googlevideo.com/";
const hls={hlsManifestUrl:host+"stream.m3u8"};
const dash={dashManifestUrl:host+"stream.mpd"};
const audio={url:host+"aac",mimeType:"audio/mp4"};
function setup(make,config={}) {
  let now=1900000000000;
  let pages=0,probes=0;
  const mod={exports:{}};
  const get=async(url,c)=>{
    if(url.includes("/watch?")){
      const r=make(++pages);
      if(typeof r==="string")return {data:r};
      return {data:"var ytInitialPlayerResponse = "+JSON.stringify({
        playabilityStatus:{status:"OK"},videoDetails:{videoId:id},streamingData:r})+";"};
    }
    probes++;
    if(config.probe)await config.probe(url,c,probes);
    if(url===audio.url)return {status:206,headers:{"content-type":"audio/mp4"},data:Buffer.alloc(512)};
    assert(!c.headers.Range);
    return {status:200,data:url.includes(".mpd")?"<MPD></MPD>":"#EXTM3U\n#EXTINF:3,\nchunk.ts"};
  };
  class Clock extends Date {static now(){return now;}}
  Function("require","module","env","Date",src)(()=>({get}),mod,{getUserVariables:()=>config},Clock);
  return {run:q=>mod.exports.getMediaSource({id},q),counts:()=>[pages,probes],tick:t=>now+=t};
}
for(const stream of [hls,dash])test("stream-only "+Object.keys(stream)[0]+" shares one validated lookup for 2 seconds",async()=>{
  const config={};
  const f=setup(()=>stream,config);
  for(const q of ["super","high","standard","low"]){
    const s=await f.run(q);
    assert.equal(s.url,Object.values(stream)[0]);
    assert(!s.headers.Range);
  }
  assert.deepEqual(f.counts(),[1,1]);
  f.tick(2001);
  assert((await f.run("low")).manifestOnly);
  config.allowMuxed="false";
  await f.run("low");
  assert.deepEqual(f.counts(),[3,3]);
});
test("different qualities in flight share only a verified manifest, never mutable headers",async()=>{
  const f=setup(()=>hls);
  const a=await Promise.all(["low","high","super"].map(f.run));
  a[0].headers.Range="forbidden";
  assert(!a[1].headers.Range);
  assert.deepEqual(f.counts(),[1,1]);
});
test("a manifest after a failed direct probe must not hide another quality",async()=>{
  const f=setup(()=>({...hls,formats:[audio]}),{probe:(u,c,n)=>{if(n===1)throw Error("network")}});
  const first=await f.run("low");
  assert.equal(first.url,hls.hlsManifestUrl);
  assert(!first.manifestOnly);
  assert.equal((await f.run("high")).url,audio.url);
  assert.deepEqual(f.counts(),[2,3]);
});
test("an expiring manifest is rechecked and a failed probe is never cached",async()=>{
  const f=setup(n=>n<3?{hlsManifestUrl:host+"x.m3u8?expire=1900000031"}:{formats:[audio]},
    {probe:(u,c,n)=>{if(n===1)throw Error("timeout")}});
  await f.run("standard");
  f.tick(1200);
  assert.equal((await f.run("high")).url,audio.url);
  assert.deepEqual(f.counts(),[3,3]);
});
test("honor Retry-After across qualities until the advertised deadline",async()=>{
  const f=setup(n=>{
    if(n===1)throw Object.assign(Error(),{response:{status:429,headers:{"retry-after":"123"}}});
    return {formats:[audio]};
  });
  await assert.rejects(f.run("low"),/429/);
  f.tick(122999);
  await assert.rejects(f.run("super"),/429/);
  assert.deepEqual(f.counts(),[1,0]);
  f.tick(2);
  assert.equal((await f.run("high")).url,audio.url);
});
test("consent, verification and an explicit player login are distinct",async()=>{
  for(const [text,code] of [
    ['<form id="captcha-form">',"VERIFICATION_REQUIRED"],
    ['<form action="https://consent.youtube.com/save">',"CONSENT_REQUIRED"],
    ['var ytInitialPlayerResponse = {"playabilityStatus":{"status":"LOGIN_REQUIRED","reason":"Sign in to confirm you’re not a bot"}};',"VERIFICATION_REQUIRED"]
  ]){
    const f=setup(()=>text);
    await assert.rejects(f.run("standard"),e=>e.code===code && !e.url && e.watchUrl.endsWith(id));
    assert.deepEqual(f.counts(),[1,0]);
  }
});
