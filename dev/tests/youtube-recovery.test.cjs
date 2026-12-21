"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path");
const code=fs.readFileSync(process.env.YOUTUBE_TEST_FILE||path.join(__dirname,"../../plugins/Youtube.js"),"utf8");
const id="testVid430a", url="https://cdn.googlevideo.com/song";
function setup(o={}){
 const calls=[],mod={exports:{}};
 const details={videoId:id,author:"Sample Band - Topic",lengthSeconds:"195",title:"Example Song"};
 const player=(direct=false)=>({videoDetails:details,playabilityStatus:{status:"OK"},streamingData:{
    adaptiveFormats:[{mimeType:"audio/mp4",bitrate:128000,...(direct?{url}:{})}]
 }});
 const html=r=>'ytcfg.set('+JSON.stringify({INNERTUBE_CONTEXT:{client:{hl:"zh-Hans",gl:"SG",unsafe:"private"}},INNERTUBE_CLIENT_VERSION:"1.2",STS:20400})+');var ytInitialPlayerResponse = '+JSON.stringify(r)+';';
 const http={
  async get(u,c) {
   calls.push(new URL(u).hostname);
   if(u.startsWith("https://www.youtube.com/"))return {data:html(player(o.first))};
   if(u.startsWith("https://music.youtube.com/")){
     assert.equal(new URL(u).searchParams.get("v"),id);
     const r=player(true);
     if(o.other)r.videoDetails={...details,videoId:"badVid430zz"};
     if(o.gate)r.playabilityStatus={status:"LOGIN_REQUIRED"};
     return {data:html(r)};
   }
   assert.equal(u,url);
   return {data:Buffer.alloc(512),status:206,headers:{"content-type":"audio/mp4","content-range":"bytes 0-511/9000"}};
  },
  async post(u,b,c){
   calls.push("WEB");
   const eligible=b.context.client.gl==="SG" && b.context.client.hl==="zh-Hans" && !b.context.client.unsafe &&
      b.playbackContext?.contentPlaybackContext?.signatureTimestamp===20400 && c.headers.referer.endsWith("watch?v="+id);
   if(!eligible)return {data:{playabilityStatus:{status:"ERROR"}}};
   return {data:player(true)};
  },
  async head(){
   if(o.head)throw Object.assign(Error(),{response:{status:o.head}});
   return {status:200,headers:{"content-length":"9000"}};
  }
 };
 Function("require","module","env",code)(()=>http,mod,{getUserVariables:()=>({biliFallback:"off"})});
 return {calls,run:()=>mod.exports.getMediaSource({id},"standard")};
}
test("a missing URL can use only the same recording from the public music page",async()=>{
 const f=setup();assert.equal((await f.run()).url,url);
 assert.deepEqual(f.calls,["www.youtube.com","music.youtube.com","cdn.googlevideo.com"]);
});
test("a mismatched music page cannot replace the original; WEB uses this page's locale and timing",async()=>{
 const f=setup({other:true});assert.equal((await f.run()).url,url);
 assert.deepEqual(f.calls,["www.youtube.com","music.youtube.com","WEB","cdn.googlevideo.com"]);
});
test("a music login prompt stops the lookup across retries",async()=>{
 const f=setup({gate:true});await assert.rejects(f.run(),/LOGIN_REQUIRED/);await assert.rejects(f.run());
 assert.equal(f.calls.length,2);
});
test("a temporary HEAD 503 retains verified streaming without claiming a full file",async()=>{
 const f=setup({head:503,first:true});const s=await f.run();
 assert.equal(s.headers.Range,"bytes=0-");assert.equal(s.fullLengthChecked,false);
 assert.deepEqual(f.calls,["www.youtube.com","cdn.googlevideo.com"]);
});
