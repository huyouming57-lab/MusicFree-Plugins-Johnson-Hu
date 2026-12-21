"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const code=fs.readFileSync(process.env.YOUTUBE_TEST_FILE||path.join(__dirname,"../../plugins","Youtube.js"),"utf8");
const id="testVid313b", base="https://cdn.googlevideo.com/videoplayback?attempt=";
const ok=(n)=>({playabilityStatus:{status:"OK"},videoDetails:{videoId:id},streamingData:{adaptiveFormats:n?[{url:base+n,mimeType:"audio/mp4",bitrate:128000}]:[]}});
const reload={playabilityStatus:{status:"ERROR",reason:"The page needs to be reloaded."}};
function status(n){throw Object.assign(new Error("network"),{response:{status:n}})}
function mock(getPlayer,failMedia){
  let requests=0,probes=0;
  const http={
    async get(u,c){
      if(u.includes("/watch?")){
        const r=getPlayer(++requests);
        return {data:"var ytInitialPlayerResponse = "+JSON.stringify(r)+";"};
      }
      if(u==="https://www.youtube.com/")return {data:""};
      probes++;
      if(failMedia)failMedia(probes);
      return {status:206,data:Buffer.alloc(512),headers:{"content-type":"audio/mp4","content-range":"bytes 0-511/20000"}};
    },
    async post(){return {data:getPlayer(++requests)};}
  };
  const mod={exports:{}};
  Function("module","require","env",code)(mod,()=>http,{getUserVariables:()=>({})});
  return {run:(quality="standard")=>mod.exports.getMediaSource({id},quality),counts:()=>[requests,probes]};
}
for(const [kind,bad] of [["empty",()=>ok(0)],["reload",()=>reload],["503",()=>status(503)],["timeout",()=>{throw Error("timeout")}]]) {
  test("one tap recovers after transient "+kind,async()=>{
    const f=mock(n=>n===1?bad():ok(n));
    const [a,b]=await Promise.all([f.run(),f.run()]);
    assert.equal(a.url,base+2);
    assert.equal(a.url,b.url);
    assert.deepEqual(f.counts(),[2,1]);
  });
}
test("temporary media failure refreshes the player before probing again",async()=>{
  const f=mock(ok,n=>{if(n===1)status(502)});
  assert.equal((await f.run()).url,base+2);
  assert.deepEqual(f.counts(),[2,2]);
});
test("retries are bounded even across MusicFree quality fallback",async()=>{
  const f=mock(()=>ok(0));
  const start=Date.now();
  for (const q of ["standard","low","high","super"]) await assert.rejects(f.run(q));
  assert.deepEqual(f.counts(),[3,0]);
  assert(Date.now()-start<2500,"quality retries must not repeat backoff");
});
test("access decisions stop all retries",async()=>{
  for(const refusal of [()=>status(403),()=>status(429),()=>({playabilityStatus:{status:"LOGIN_REQUIRED"}}),()=>({playabilityStatus:{status:"UNPLAYABLE"}})]){
    const f=mock(refusal);
    await assert.rejects(f.run());
    await assert.rejects(f.run("low"));
    assert.deepEqual(f.counts(),[1,0]);
  }
});
