"use strict";
const fs=require("node:fs"),path=require("node:path"),test=require("node:test");
const assert=require("node:assert/strict");
const code=fs.readFileSync(process.env.YOUTUBE_TEST_FILE||path.join(__dirname,"../../plugins/Youtube.js"),"utf8");
const id="testVid430a",bv="BV1234567890",url="https://cdn.bilivideo.com/one.m4s";
const song={bvid:bv,title:"Sample Band - Example Song",author:"Uploader",duration:"3:15"};
function fixture(o={}){
 const calls=[],mod={exports:{}},variables={...o.settings};
 const wrap=data=>({data:{code:0,data}});
 const http={
  async head(u,c){calls.push("head");assert.equal(u,url);return {status:200,headers:{"content-length":"9000","content-type":"audio/mp4"}};},
  async get(u,c){
   const path=new URL(u).pathname; calls.push(path);
   if(path==="/watch")return {data:'"INNERTUBE_CLIENT_VERSION":"1.0";var ytInitialPlayerResponse = '+JSON.stringify({
    playabilityStatus:{status:o.status||"OK"},videoDetails:{videoId:id,author:"Sample Band",title:"Example Song (Official Audio)",lengthSeconds:"195",...o.details},
    streamingData:{adaptiveFormats:Array.from({length:22},(_,i)=>i<3?{mimeType:"audio/mp4",...o.media}:{mimeType:"video/mp4"})}
   })+";"};
   assert(!JSON.stringify(c).includes(id));
   assert(c.timeout<=9000);
   if(path.endsWith("spi") && o.spi)throw Object.assign(Error(),{response:{status:429}});
   if(path.endsWith("spi"))return wrap({b_3:"one",b_4:"two"});
   if(path.endsWith("/search/type")){
     if(o.rate)throw Object.assign(Error(),{response:{status:429}});
     assert.equal(c.params.keyword,"Sample Band Example Song");
     return wrap({result:o.rows||[song]});
   }
   if(path.endsWith("/pagelist")){
     assert.equal(c.params.bvid,bv);
     return wrap(o.parts||[{cid:22,duration:195}]);
   }
   if(path.endsWith("/playurl")){
     assert.equal(c.params.bvid,bv);assert.equal(c.params.cid,22);
     assert.equal(c.params.fnval,16);
     return wrap({cid:22,dash:{audio:[{baseUrl:url,bandwidth:128000}]}});
   }
   assert.equal(u,url);
   return {status:206,headers:{"content-type":"audio/mp4","content-range":"bytes 0-511/9000"},data:Buffer.alloc(512)};
  },
  async post(){calls.push("WEB");return {data:{playabilityStatus:{status:o.api||"UNPLAYABLE"}}};}
 };
 const libs={axios:http,he:{decode:s=>s},"crypto-js":{}};
 Function("module","require","env",code)(mod,key=>libs[key],{getUserVariables:()=>variables});
 const item=Object.freeze({videoId:id,title:"Stale title",platform:"Youtube"});
 return {calls,variables,run:(q="standard")=>mod.exports.getMediaSource(item,q),plugin:mod.exports};
}
test("a missing URL resolves one credited track and keeps the original song ID",async()=>{
 const f=fixture({rows:[{...song,bvid:"BV0987654321"},{...song,author:"Sample Band"}]});
 const [s,t]=await Promise.all([f.run(),f.run()]);
 assert.equal(s.url,url);assert.equal(t.url,url);
 assert.equal(s.sourcePlatform,"bilibili");assert.equal(s.sourceId,bv);assert.equal(s.matchedRecording,true);
 assert.equal(s.quality,"standard");assert(!s.headers.Range);
 assert.equal(f.calls.filter(x=>x.endsWith("/search/type")).length,1);
 assert.equal((await f.plugin.importMusicItem(id)).id,id);
});
test("no recording is chosen for ambiguity, version, artist, time or part conflicts",async()=>{
 const mismatches=[
  {rows:[song,{...song,bvid:"BV0987654321"}]},
  {rows:[{...song,title:"Other Band - Example Song"}]},
  {rows:[{...song,title:"Sample Band - Another Song"}]},
  {rows:[{...song,title:"Example Song",author:"Wrong Artist"}]},
  ...["Cover","Live","Remix","翻唱","伴奏","加速","现场","演唱会"].map(v=>({rows:[{...song,title:song.title+" "+v}]})),
  {rows:[{...song,duration:"3:18"}]},{parts:[{cid:1,duration:170}]},{parts:[{cid:1,duration:195},{cid:2,duration:195}]}
 ];
 for(const opts of mismatches){
  const f=fixture(opts);
  await assert.rejects(f.run(),/NO_MATCHING_SOURCE/);
  assert(!f.calls.some(c=>c.endsWith("/playurl")));
 }
});
test("disable, authentication, DRM, private pages and incomplete details do not query another platform",async()=>{
 for(const opts of [{settings:{biliFallback:"off"}},{status:"LOGIN_REQUIRED"},{api:"LOGIN_REQUIRED"},
   {details:{isPrivate:true}},{details:{isUnlisted:true}},{details:{lengthSeconds:""}},{details:{author:""}},
   {media:{drmFamilies:["Widevine"]}},{media:{signatureCipher:"s=protected"}}]){
  const f=fixture(opts);
  await assert.rejects(f.run());
  assert(!f.calls.some(c=>c.startsWith("/x/")));
 }
});
test("a search rate limit stops all app quality retries",async()=>{
 const stop=fixture({spi:true});
 await assert.rejects(stop.run());
 assert(!stop.calls.some(x=>x.endsWith("/search/type")));
 const f=fixture({rate:true});
 for(const q of ["low","standard","high","super"])await assert.rejects(f.run(q));
 assert.equal(f.calls.filter(x=>x.endsWith("/search/type")).length,1);
});
test("audio-only fallback never asks for MP4 and a disabled switch applies without reload",async()=>{
 const f=fixture({settings:{allowMuxed:"false"}});
 assert.equal((await f.run("low")).headers.Range,"bytes=0-");
 f.variables.biliFallback="false";
 await assert.rejects(f.run(),/NO_MEDIA_URL/);
});
