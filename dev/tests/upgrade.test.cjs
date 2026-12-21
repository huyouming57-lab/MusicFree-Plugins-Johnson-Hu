"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

function plugin(name,get,values={}) {
  const mod={exports:{}};
  const source=fs.readFileSync(path.join(__dirname,"../../plugins",name+".js"),"utf8");
  const libs={axios:{get},he:{decode:s=>s}};
  Function("module","require","env",source)(mod,n=>libs[n],{getUserVariables:()=>values});
  return mod.exports;
}
const response=data=>({data:{code:0,data}});
const media={status:206,headers:{"content-type":"audio/mp4"},data:Buffer.alloc(512)};
const id="BV1234567890";
const track={title:"Song",artist:"Band",duration:182};
const record={trackName:"Song",artistName:"Band",duration:182,id:77,
  syncedLyrics:"[00:04.25]B\n[00:01.123][00:05.001]A"};
const audio=url=>response({dash:{audio:[{baseUrl:"https://cdn.bilivideo.com/"+url,bandwidth:128000}]}});
test("legacy BV + numeric part, AV and page fields preserve exact identity",async()=>{
  const parts=[];
  const b=plugin("bilibili",async(u,c)=>{
    if(u.endsWith("/pagelist"))return response([{cid:21},{cid:22}]);
    if(u.endsWith("/playurl")){parts.push(c.params.cid);return audio("track");}
    return media;
  },{mp4Quality:"off"});
  const old=Object.freeze({id:"22",bvid:id});
  await b.getMediaSource(old);
  await b.getMediaSource({id:"av43",p:2});
  await b.getMediaSource({id:"43",aid:43});
  assert.deepEqual(parts,[22,22,21]);
  await assert.rejects(b.getMediaSource({id:"23",bvid:id}),/失效/);
  await assert.rejects(b.getMediaSource({id:"23"}),/缺少/);
  await assert.rejects(b.getMediaSource({id,bvid:"BV0987654321"}),/冲突/);
});
test("expired Bilibili metadata refreshes once and returns a fresh full range",async()=>{
  let n=0;
  const b=plugin("bilibili",async u=>u.endsWith("/playurl")?audio(++n===1?"stale?deadline=1":"fresh"):media,{mp4Quality:"off"});
  const src=await b.getMediaSource({id,cid:1});
  assert(src.url.endsWith("fresh"));assert.equal(n,2);assert.equal(src.headers.Range,"bytes=0-");
});
test("Bilibili rate limits survive quality changes",async()=>{
  let n=0;
  const b=plugin("bilibili",async()=>{n++;throw Object.assign(Error(),{response:{status:429,headers:{"retry-after":"90"}}});});
  for(const q of ["high","standard","low"])await assert.rejects(b.getMediaSource({id},q),/429/);
  assert.equal(n,1);
});
test("Youtube accepts legacy videoId, rejects mismatches before fetching",async()=>{
  let n=0;
  const videoId="abc12345678";
  const y=plugin("Youtube",async u=>{
    n++;
    if(u.includes("/watch?"))return {data:"var ytInitialPlayerResponse = "+JSON.stringify({
      videoDetails:{videoId},playabilityStatus:{status:"OK"},
      streamingData:{formats:[{url:"https://cdn.googlevideo.com/audio",mimeType:"audio/mp4"}]}
    })+";"};
    return media;
  });
  assert((await y.getMediaSource(Object.freeze({videoId}))).url.endsWith("/audio"));
  await assert.rejects(y.getMediaSource({id:"abcdefghijk",videoId}),/冲突/);
  assert.equal(n,2);
});
for (const name of ["bilibili","Youtube"]) {
  test(name+" automatic lyrics reject wrong artist, honor manual disable and preserve milliseconds",async()=>{
    let n=0;
    const values={offsetMs:120};
    const p=plugin(name,async()=>{n++;return {data:[record]};},values);
    const [a,b]=await Promise.all([p.getLyric(track),p.getLyric(track)]);
    assert.deepEqual(a,b);assert.equal(n,1);
    assert.equal(a.rawLrc,"[00:01.243]A\n[00:04.37]B\n[00:05.121]A");
    assert.equal(await p.getLyric({...track,artist:"Someone else"}),null);
    values.autoLyric="false";assert.equal(await p.getLyric(track),null);assert.equal(n,2);
  });
  test(name+" preserves plain text without fabricating a clock",async()=>{
    const p=plugin(name,async()=>({data:[{...record,syncedLyrics:null,plainLyrics:"A\nB"}]}));
    assert.deepEqual(await p.getLyric(track),{rawLrc:"A\nB"});
  });
}
test("LRCLIB preserves old bindings and applies offset exactly once",async()=>{
  const l=plugin("LRCLIB",()=>assert.fail("unexpected fetch"),{offsetMs:500});
  for(const id of ["lrclib:77","lrclib2:77"]){
    const row=Object.freeze({id,rawLrc:record.syncedLyrics});
    const result=await l.getLyric(row);
    assert.equal(result.rawLrc,"[00:01.623]A\n[00:04.75]B\n[00:05.501]A");
    assert.deepEqual(await l.getLyric(row),result);
  }
});
test("LRCLIB shares concurrent lookups, returns separate objects and prefers synced text",async()=>{
  let n=0;
  const l=plugin("LRCLIB",async()=>{n++;return {data:[{...record,id:78,syncedLyrics:null,plainLyrics:"X"},record]};});
  const [a,b]=await Promise.all([l.search("Band - Song"),l.search("Band - Song")]);
  assert.equal(n,1);assert.equal(a.data[0].id,"lrclib2:77");
  assert.notEqual(a.data[0],b.data[0]);
});
test("LRCLIB does not bind a different ID after a cache miss",async()=>{
  const l=plugin("LRCLIB",async()=>({data:record}));
  await assert.rejects(l.getLyric({id:"lrclib2:78"}),/编号不匹配/);
});
test("MusicFree v1.0.0 official parser seeks in both directions",{skip:!process.env.MUSICFREE_PARSER},async()=>{
  const {parseLyric,findActiveLine}=require(process.env.MUSICFREE_PARSER);
  const l=plugin("LRCLIB",()=>assert.fail(),{offsetMs:120});
  const result=await l.getLyric({id:"lrclib:77",rawLrc:"[offset:300]\n"+record.syncedLyrics});
  const {lines,meta}=parseLyric(result.rawLrc);
  assert.equal(meta.offset,0.3);
  assert.equal(lines[0].time,1.243);
  let index=-1;
  for(const [t,i] of [[0,-1],[1.55,0],[5.5,2],[4.8,1],[4.8,1],[1.6,0]]){
    index=findActiveLine(lines,t-meta.offset,index).index;
    assert.equal(index,i);
  }
});
test("LRCLIB understands the host's automatic title artist search",async()=>{
  const l=plugin("LRCLIB",async()=>({data:[record]}));
  for (const q of ["Song Band","Band Song"]) assert.equal((await l.search(q)).data[0].id,"lrclib2:77");
});
test("Bilibili ignores foreign media, prefers a direct-capable sibling and checks response bytes",async()=>{
  const requests=[];
  const http={
    head:async u=>({status:u.endsWith("full")?200:567,headers:{"content-type":"audio/mp4"}}),
    get:async u=>{
      if(u.endsWith("/playurl"))return response({dash:{audio:[{
        baseUrl:"https://cdn.bilivideo.com.invalid/track",backupUrl:["https://a.bilivideo.com/partial","https://b.bilivideo.com/full"]
      }]}});
      requests.push(u);return media;
    }
  };
  const mod={exports:{}};
  Function("module","require","env",fs.readFileSync(path.join(__dirname,"../../plugins/bilibili.js"),"utf8"))(mod,()=>http,{getUserVariables:()=>({mp4Quality:"off"})});
  const src=await mod.exports.getMediaSource({id,cid:1});
  assert.equal(src.url,"https://b.bilivideo.com/full");
  assert.deepEqual(requests,[src.url]);
});
