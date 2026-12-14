"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const code=fs.readFileSync(process.env.YOUTUBE_TEST_FILE||path.join(__dirname,"../Youtube.js"),"utf8");
const id="aqz-KE-bpKQ",prefix="https://cdn.googlevideo.com/";
const qualities=["low","standard","high","super"];
function fixture(accepted,opts={}) {
  const calls=[],mod={exports:{}};
  const media=[64,128,192,256].map(n=>({bitrate:n*1000,url:prefix+n,mimeType:"audio/mp4",contentLength:"9000"}));
  if(opts.withVideo)media.push({url:prefix+"video",mimeType:'video/mp4; codecs="avc1, mp4a.40.2"',bitrate:2500000,audioBitrate:96});
  const http={
    async get(url,c){
      if(url.includes("/watch?")){
        calls.push("watch");
        return {data:"var ytInitialPlayerResponse = "+JSON.stringify({
          playabilityStatus:{status:"OK"},videoDetails:{videoId:id},streamingData:{formats:media}})+";"};
      }
      assert.equal(c.headers.Range,"bytes=0-511");
      return {data:Buffer.alloc(512),status:206,headers:{"content-type":url.endsWith("video")?"video/mp4":"audio/mp4","content-range":"bytes 0-511/9000"}};
    },
    async head(url,c){
      assert(!c.headers.Range);
      const n=url.slice(prefix.length);
      calls.push(n);
      if(opts.refuse) throw Object.assign(Error(),{response:{status:opts.refuse}});
      if(!accepted.includes(n)){
        if(opts.invalid==="html")return {status:200,headers:{"content-type":"text/html","content-length":9000}};
        if(opts.invalid==="short")return {status:200,headers:{"content-type":"audio/mp4","content-length":512}};
        throw Object.assign(Error(),{response:{status:opts.invalid||567}});
      }
      return {status:200,headers:{"content-type":n==="video"?"video/mp4":"audio/mp4","content-length":9000}};
    }
  };
  Function("require","module","env",code)(()=>http,mod,{getUserVariables:()=>opts.variables||{}});
  return {calls,run:q=>mod.exports.getMediaSource({id},q)};
}
test("when each rate is downloadable prefer the selected audio quality",async()=>{
  const rates=["64","128","192","256"];
  const f=fixture(rates);
  for(const [i,q] of qualities.entries()){
    const s=await f.run(q);
    assert.equal(s.url,prefix+rates[i]);
    assert.equal(s.quality,q);
    assert.equal(s.size,9000);
    assert(!s.headers.Range);
  }
});
test("keep the working low MP4 audio even when several advertised higher rates pass the small probe",async()=>{
  for(const invalid of ["short","html",567,405]){
    const f=fixture(["64"],{invalid});
    for(const q of qualities) {
      const s=await f.run(q);
      assert.equal(s.url,prefix+"64");
      assert.equal(s.quality,"low");
      assert.equal(s.fullLengthChecked,true);
      assert(!s.headers.Range);
    }
    assert.equal(f.calls.filter(x=>x==="watch").length,4);
  }
});
test("a full length video is optional and its overall bandwidth cannot set the audio quality",async()=>{
  const f=fixture(["video"],{withVideo:true});
  const s=await f.run("super");
  assert.equal(s.url,prefix+"video");
  assert.equal(s.quality,"standard");
  const no=fixture(["video"],{withVideo:true,variables:{allowMuxed:"false"}});
  await assert.rejects(no.run("high"));
  assert(!no.calls.includes("video"));
});
test("explicit media refusal stops requests across every quality",async()=>{
  for(const refuse of [401,403,429]){
    const f=fixture(["64"],{refuse});
    for(const q of ["high","standard","low","super"])await assert.rejects(f.run(q));
    assert.deepEqual(f.calls,["watch","192"]);
  }
});
test("local low preference keeps the user's working audio without changing global quality",async()=>{
  const variables={preferLow:"true"};
  const f=fixture(["64","128","192","256"],{variables});
  for(const q of qualities)assert.equal((await f.run(q)).quality,"low");
  assert.deepEqual(f.calls,qualities.flatMap(()=>["watch","64"]));
  variables.preferLow="false";
  assert.equal((await f.run("high")).quality,"high");
});
