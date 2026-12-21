"use strict";
const fs=require("node:fs"),path=require("node:path"),test=require("node:test");
const assert=require("node:assert/strict");
const video="testVid450a",bv="BV1234567890";
const variants=[
  ["web","audio/webm",48000,6000],
  ["aac","audio/mp4",128000,18000],
  ["tiny","audio/x-m4a",64000,9000],
  ["mpeg","audio/mpeg",192000,26000],
  ["alt","audio/mp3",128000,22000]
];
function fixture(name,opts={}) {
  const calls=[],vars=opts.settings||{};
  const host=name==="Youtube"?"https://cdn.googlevideo.com/":"https://cdn.bilivideo.com/";
  const formats=(opts.rows||variants).map(([id,mimeType,bitrate,size])=>({
    baseUrl:host+id,url:host+id,mimeType,bandwidth:bitrate,bitrate,contentLength:String(size),
    backupUrl:opts.mirrors?[host+id+"-mirror"]:[]
  }));
  function response(u,head){
    const row=formats.find(f=>f.url===u || f.backupUrl.includes(u));
    assert.ok(row);
    const id=u.slice(host.length);
    calls.push([id,head?"head":"range"]);
    if(opts.refuse===id)throw Object.assign(Error("blocked"),{response:{status:429}});
    if(opts.bad?.includes(id))throw Object.assign(Error("removed"),{response:{status:404}});
    const headers={"content-type":opts.mime?.[id]||row.mimeType,"content-length":row.contentLength};
    if(head)return {status:200,headers};
    return {status:206,headers:{...headers,"content-range":"bytes 0-511/"+row.contentLength},data:row.mimeType==="audio/mpeg"||row.mimeType==="audio/mp3"?Buffer.alloc(512).fill(Buffer.from([255,251,144,0])):Buffer.alloc(512)};
  }
  const http={
    async get(u,c){
      if(u.includes("/watch?"))return {data:"var ytInitialPlayerResponse = "+JSON.stringify({
        playabilityStatus:{status:"OK"},videoDetails:{videoId:video,lengthSeconds:"60"},
        streamingData:{adaptiveFormats:formats}
      })+";"};
      if(u.endsWith("/playurl")){
        if(c.params.fnval!==16)throw Error("unexpected video");
        return {data:{code:0,data:{cid:22,dash:{audio:formats}}}};
      }
      assert.equal(c.headers.Range,"bytes=0-511");
      return response(u,false);
    },
    async head(u,c){
      assert(!c.headers.Range);
      if(u===host+opts.slow)await new Promise(r=>setTimeout(r,450));
      return response(u,true);
    }
  };
  const mod={exports:{}};
  Function("require","module","env",fs.readFileSync(path.join(__dirname,"../../plugins",name+".js"),"utf8"))(
    ()=>http,mod,{getUserVariables:()=>vars});
  return {calls,run:q=>mod.exports.getMediaSource(name==="Youtube"?{id:video}:{id:bv,cid:22},q)};
}
test("Youtube waits for the selected bitrate despite a faster second choice",async()=>{
  const f=fixture("Youtube",{slow:"mpeg"});
  assert((await f.run("high")).url.endsWith("/mpeg"));
});
test("bilibili leaves room for M4A after multiple failed MP3 mirrors",async()=>{
  const rows=[...variants,["mid","audio/mpeg",96000,21000]];
  const bad=["alt","mid","mpeg"].flatMap(id=>[id,id+"-mirror"]);
  const f=fixture("bilibili",{mirrors:true,rows,bad});
  assert((await f.run("standard")).url.endsWith("/aac"));
  assert(f.calls.filter(([,mode])=>mode==="head").length<=6);
});
for(const name of ["bilibili","Youtube"]){
  test(name+" prefers native MP3 even over smaller AAC, with no format race",async()=>{
    const f=fixture(name);
    const src=await f.run("standard");
    assert(src.url.endsWith("/alt"));
    assert.deepEqual([...new Set(f.calls.map(x=>x[0]))],["alt"]);
    assert.equal(src.size,22000);
    assert.equal(src.audioInfo.includesVideo,false);
    assert(!src.headers.Range);
  });
  test(name+" unserved MP3 falls back to M4A before WebM",async()=>{
    const f=fixture(name,{bad:["alt","mpeg"]});
    const src=await f.run("standard");
    assert(src.url.endsWith("/aac"));
    assert.deepEqual([...new Set(f.calls.map(x=>x[0]))],["alt","mpeg","aac"]);
    assert.equal(src.size,18000);
    assert(!src.headers.Range);
  });
  test(name+" rejects a video response advertised as MP3",async()=>{
    const f=fixture(name,{mime:{alt:"video/mp4",mpeg:"video/mp4"}});
    assert((await f.run("standard")).url.endsWith("/aac"));
  });
  test(name+" no fallback after MP3 refusal",async()=>{
    const f=fixture(name,{refuse:"alt"});
    for(const q of ["standard","high"])await assert.rejects(f.run(q),/429/);
    assert.deepEqual([...new Set(f.calls.map(x=>x[0]))],["alt"]);
  });
}
for(const name of ["bilibili","Youtube"]){
  test(name+" follows the app bitrate within the selected format",async()=>{
    for(const [quality,expected,second] of [
      ["low","alt","tiny"],["standard","alt","aac"],["high","mpeg","aac"],["super","mpeg","aac"]]){
      assert((await fixture(name).run(quality)).url.endsWith("/"+expected));
      assert((await fixture(name,{rows:variants.slice(0,3)}).run(quality)).url.endsWith("/"+second));
    }
  });
}

// Exercise both branches through the app's own source resolver. Only
// generated sine waves enter this test. Never read a user's media.
if(process.env.MUSICFREE_PARSER){
  const root=path.resolve(path.dirname(process.env.MUSICFREE_PARSER),"../..");
  if(fs.existsSync(path.join(root,"core/plugin/sandbox.ts")))test("MusicFree v1 resolves a real MP3 first, then an audio-only MP4, on both sources",async t=>{
    const {execFileSync}=require("node:child_process");
    const dir=fs.mkdtempSync(path.join(require("node:os").tmpdir(),"musicfree-audio-"));
    const axios=require("axios"),previous=axios.defaults.adapter;
    t.after(()=>{axios.defaults.adapter=previous;fs.rmSync(dir,{recursive:true,force:true});});
    const app=require("../tools/verification/host.cjs").upstream(root);
    const media={};
    for(const [ext,codec,rate] of [["mp3","libmp3lame","192k"],["m4a","aac","64k"]]){
      const target=path.join(dir,"sample."+ext);
      execFileSync("ffmpeg",["-nostdin","-v","error","-f","lavfi","-i","sine=frequency=440:duration=2",
        "-c:a",codec,"-b:a",rate,...(ext==="m4a"?["-movflags","+faststart"]:[]),target]);
      media[ext]=fs.readFileSync(target);
    }
    assert(media.mp3.length>media.m4a.length);
    for(const name of ["bilibili","Youtube"])for(const expected of ["mp3","m4a"]){
      const host=name==="Youtube"?"https://cdn.googlevideo.com/":"https://cdn.bilivideo.com/";
      // Deliberately omit file extensions from the source URLs.
      const rows=["m4a","mp3"].map(ext=>({
        url:host+(ext==="mp3"?"first":"second"),mimeType:ext==="mp3"?"audio/mpeg":"audio/mp4",
        bitrate:ext==="mp3"?192000:64000,contentLength:String(media[ext].length)
      }));
      const seen=[];
      axios.defaults.adapter=async c=>{
        const reply=(data,headers={},status=200)=>({config:c,data,headers,status});
        if(c.url.includes("/watch?"))return reply("var ytInitialPlayerResponse = "+JSON.stringify({
          playabilityStatus:{status:"OK"},videoDetails:{videoId:video,lengthSeconds:"2"},streamingData:{adaptiveFormats:rows}
        })+";");
        if(c.url.endsWith("/playurl"))return reply({code:0,data:{cid:22,dash:{audio:rows.map(f=>({...f,baseUrl:f.url,bandwidth:f.bitrate}))}}});
        const row=rows.find(f=>f.url===c.url);
        assert(row,"unknown request");
        const ext=row===rows[0]?"m4a":"mp3";
        seen.push(ext);
        if(expected==="m4a" && ext==="mp3")return reply(null,{},404);
        const headers={"content-length":row.contentLength,"content-type":row.mimeType};
        if(c.method==="head")return reply(null,headers);
        if(!c.headers.get("Range"))return reply(media[ext],headers);
        assert.equal(c.headers.get("Range"),"bytes=0-511");
        return reply(media[ext].subarray(0,512),{...headers,"content-length":"512","content-range":"bytes 0-511/"+row.contentLength},206);
      };
      const plugin=app.compile(fs.readFileSync(path.join(__dirname,"../../plugins",name+".js"),"utf8"),app.createSandboxEnv(()=>({}))).definition;
      const item=name==="Youtube"?{id:video}:{id:bv,cid:22};
      const src=await app.resolveDownloadSource({methods:plugin},item,"standard","asc");
      assert(src,"no file");
      assert.equal(seen[0],"mp3");
      assert(!src.headers.Range);
      const file=await axios.get(src.url,{headers:src.headers,responseType:"arraybuffer"});
      assert(file.data.equals(media[expected]));
      const disk=path.join(dir,"received");
      fs.writeFileSync(disk,file.data);
      const {streams}=JSON.parse(execFileSync("ffprobe",["-v","error","-show_entries","stream=codec_name,codec_type","-of","json",disk]));
      assert.deepEqual(streams.map(s=>[s.codec_type,s.codec_name]),[["audio",expected==="mp3"?"mp3":"aac"]]);
      execFileSync("ffmpeg",["-nostdin","-v","error","-xerror","-i",disk,"-f","null","-"]);
    }
  });
}
