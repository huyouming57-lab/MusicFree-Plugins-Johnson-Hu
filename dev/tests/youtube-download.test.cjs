"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const code=fs.readFileSync(process.env.YOUTUBE_TEST_FILE||path.join(__dirname,"../../plugins/Youtube.js"),"utf8");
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

function selection(formats,settings={},invalid=""){
  const calls=[],mod={exports:{}};
  const media=formats.map(({name,...row})=>({...row,url:prefix+name+"?expire=2200000000"}));
  const http={
    async get(url,c){
      if(url.includes("/watch?"))return {data:"var ytInitialPlayerResponse = "+JSON.stringify({
        playabilityStatus:{status:"OK"},videoDetails:{videoId:id,lengthSeconds:"120"},streamingData:{formats:media}})+";"};
      const f=media.find(f=>f.url===url);
      const n=f.contentLength||8000;
      assert.equal(c.headers.Range,"bytes=0-511");
      return {data:f.mimeType==="audio/mpeg"?Buffer.alloc(512).fill(Buffer.from([255,251,144,0])):Buffer.alloc(512),status:206,headers:{"content-type":f.mimeType,"content-range":"bytes 0-511/"+n}};
    },
    async head(url,c){
      assert(!c.headers.Range);
      const name=new URL(url).pathname.slice(1);
      const f=media.find(f=>f.url===url);
      calls.push(name);
      return {status:name===invalid?567:200,headers:{"content-type":f.mimeType,"content-length":f.contentLength||8000}};
    }
  };
  Function("require","module","env",code)(()=>http,mod,{getUserVariables:()=>settings});
  return {calls,run:()=>mod.exports.getMediaSource({id},"standard")};
}
const movie={mimeType:"video/mp4",audioBitrate:96,audioQuality:"AUDIO_QUALITY_MEDIUM"};
test("compact video fallback ranks byte counts, never lets an unknown or silent video win",async()=>{
  const formats=[{...movie,name:"unknown"},{...movie,name:"big",contentLength:"9000000",bitrate:250000},
    {...movie,name:"small",contentLength:"4000000",bitrate:400000},
    {name:"silent",mimeType:"video/mp4",contentLength:"9000"}];
  const f=selection(formats);
  const a=await f.run();
  assert.equal(a.size,4000000);
  assert.equal(a.quality,"standard");
  assert(a.audioInfo.includesVideo);
  assert.deepEqual(f.calls,["small"]);
  const retry=selection(formats,{},"small");
  assert.equal((await retry.run()).size,9000000);
  assert.deepEqual(retry.calls,["small","big"]);
  const old=selection(formats.slice(1),{saveSpace:"false"});
  assert.equal((await old.run()).size,9000000);
  assert.deepEqual(old.calls,["big"]);
});
test("native MP3 wins regardless of relative size, and a settings change invalidates replay",async()=>{
  const settings={};
  const aac={name:"aac",mimeType:"audio/mp4",contentLength:"1900000",bitrate:128000};
  const mp3={name:"real-mp3",mimeType:"audio/mpeg",contentLength:"1800000",bitrate:120000};
  const f=selection([aac,mp3],settings);
  const first=await f.run();
  assert.equal(first.url,prefix+"real-mp3?expire=2200000000");
  assert(!first.audioInfo.includesVideo);
  settings.saveSpace="false";
  assert.equal((await f.run()).url,prefix+"aac?expire=2200000000");
  assert.deepEqual(f.calls,["real-mp3","aac"]);
  const larger=selection([aac,{...mp3,contentLength:"2500000"}]);
  assert.equal((await larger.run()).url,prefix+"real-mp3?expire=2200000000");
});
