// Local fixtures only. No requests, phone data or media downloads.
"use strict";
const fs=require("node:fs"), assert=require("node:assert/strict");
const source=fs.readFileSync(__dirname+"/YTcheck.js","utf8");
const urls=["https://cdn.googlevideo.com/audio-one","https://cdn.googlevideo.com/audio-four"];
function setup(opts={}){
 const mod={http:{}};
 const holder={exports:{}};
 Function("module","require","env",source+"\nmodule.exports.testIds=samples;")(holder,()=>mod.http,{getUserVariables:()=>({})});
 Object.assign(mod,holder.exports);
 const ids=[mod.testIds[0],mod.testIds[3]];
 const calls=[], bodies=[];
 mod.http.get=async(url,c)=>{
  if(url.includes("/watch?")){
   const id=new URL(url).searchParams.get("v"), i=ids.indexOf(id);
   assert(i>=0);
   calls.push("watch");
   const formats=Array.from({length:i?26:22},(_,j)=>j>2?{mimeType:"video/mp4"}:
    opts.direct?{mimeType:"audio/mp4",url:urls[i]}:
    i?{mimeType:"audio/webm"}:{mimeType:"audio/mp4",signatureCipher:"s=private&url=redacted"});
   const p={videoDetails:{videoId:id},playabilityStatus:{status:opts.page||"OK"},streamingData:{adaptiveFormats:formats}};
   const config={INNERTUBE_CONTEXT:{client:{hl:"zh-Hans",gl:"SG",unsafe:"test-private",clientVersion:"1.2",clientName:"WEB"}},INNERTUBE_CLIENT_VERSION:"1.2",STS:20400};
   return {data:'ytcfg.set('+JSON.stringify(config)+');var ytInitialPlayerResponse = '+JSON.stringify(p)+';'};
  }
  calls.push("media");
  assert(urls.includes(url));
  return {status:206,headers:{"content-type":"audio/mp4","content-range":"bytes 0-511/9000"},data:Buffer.alloc(512)};
 };
 mod.http.head=async()=>{calls.push("head");return {status:200,headers:{"content-length":"9000"}}};
 mod.http.post=async(u,b,c)=>{
  calls.push("player");bodies.push(b);
  const i=ids.indexOf(b.videoId);
  const ok=opts.context && b.context.client.gl==="SG" && b.context.client.hl==="zh-Hans" && b.playbackContext?.contentPlaybackContext?.signatureTimestamp===20400;
  return {data:{playabilityStatus:{status:ok?"OK":opts.api||"UNPLAYABLE",reason:opts.reason||"sensitive-reason"},videoDetails:{videoId:opts.mismatch?ids[1-i]:b.videoId},streamingData:{formats:[{mimeType:"audio/mp4",url:urls[i]}]}}};
 };
 return {mod,calls,bodies};
}
async function inspect(opts={}){
 const {mod,calls,bodies}=setup(opts);
 const {data}=await mod.search("yt14",1,"music");
 assert.equal(data.length,2);
 assert(!/private|sensitive|googlevideo|redacted/.test(JSON.stringify([data,bodies])));

 return {data,calls,bodies,mod};
}
(async()=>{
 const rejected=await inspect();
 assert.deepEqual(rejected.calls,["watch","player","watch","player"]);
 assert.match(rejected.data[0].artist,/签名/);assert.match(rejected.data[1].artist,/缺地址/);
 assert.match(rejected.data[0].title,/接口不可播/);
 await assert.rejects(rejected.mod.getMediaSource({id:rejected.mod.testIds[3]},"low"));
 assert.equal(rejected.calls.length,4);
 const err=await inspect({api:"ERROR"});
 assert.match(err.data[0].title,/接口错误/);
 const regional=await inspect({reason:"This video is not available in your country."});
 assert.match(regional.data[0].title,/接口地区受限/);
 const login=await inspect({api:"LOGIN_REQUIRED"});
 assert.match(login.data[0].title,/需登录/);
 const ctx=await inspect({context:true});
 assert(ctx.data.every(d=>/预检通过/.test(d.title)));
 assert.deepEqual(ctx.calls,["watch","player","media","head","watch","player","media","head"]);
 const mismatch=await inspect({context:true,mismatch:true});
 assert(!mismatch.calls.includes('media'));
 const denied=await inspect({page:"UNPLAYABLE"});
 assert.deepEqual(denied.calls,["watch","watch"]);
 const page=await inspect({direct:true});
 assert(!page.calls.includes("player"));assert(page.calls.includes("media"));
 console.log("YTcheck local fixtures passed");
})().catch(e=>{console.error(e);process.exitCode=1;});
