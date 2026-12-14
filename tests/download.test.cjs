"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const source=fs.readFileSync(process.env.BILI_TEST_FILE || path.join(__dirname,"../bilibili.js"),"utf8");
const id="BV1Jy1UziEvn";
const audio="https://a.bilivideo.com/audio.m4s";
const mp4="https://a.bilivideo.com/full.mp4";
const wrap=data=>({data:{code:0,data}});
function box(type,...parts){
  const payload=Buffer.concat(parts),header=Buffer.alloc(8);
  header.writeUInt32BE(payload.length+8);
  header.write(type,4);
  return Buffer.concat([header,payload]);
}
function track(type){
  return box("trak",box("mdia",box("hdlr",Buffer.alloc(8),Buffer.from(type))),box("free",Buffer.alloc(9000)));
}
function fixture(opts={}){
  const file=Buffer.concat([box("ftyp",Buffer.from("isom")),box("moov",track("vide"),track(opts.silent?"vide":"soun"))]);
  const part={url:mp4,size:file.length,length:630000};
  const calls=[];
  const http={
    async head(url,c){
      calls.push("HEAD");
      assert(!c.headers.Range);
      return {status:200,headers:{"content-type":"video/mp4","content-length":String(opts.partial?42:file.length)}};
    },
    async get(url,c){
      if(url.endsWith("/playurl")){
        calls.push(c.params.fnval);
        assert.equal(c.params.cid,22);
        if(c.params.fnval===1)return wrap({format:"mp4",timelength:630000,durl:opts.split?[part,part]:[part]});
        return wrap({dash:{audio:[{baseUrl:audio,bandwidth:64000}]}});
      }
      if(url===audio)return {status:206,headers:{"content-type":"audio/mp4"},data:Buffer.alloc(512)};
      assert.equal(url,mp4);
      const [,start,end]=c.headers.Range.match(/bytes=(\d+)-(\d+)/).map(Number);
      assert(end-start<8192);
      const data=file.subarray(start,end+1);
      return {status:206,headers:{"content-type":"video/mp4","content-range":'bytes '+start+'-'+(start+data.length-1)+'/'+file.length},data};
    }
  };
  const mod={exports:{}};
  Function("require","module","env",source)(()=>http,mod,{getUserVariables:()=>opts.variables||{}});
  return {calls,run:q=>mod.exports.getMediaSource({id,cid:22},q)};
}
test("download compatibility uses a complete MP4 with sound, without an injected Range",async()=>{
  const f=fixture();
  const s=await f.run("low");
  assert.equal(s.url,mp4);
  assert(!s.headers.Range);
  assert(f.calls.includes("HEAD"));
  assert.equal((await f.run("standard")).url,audio);
});
test("reject truncated, multi-segment and silent MP4",async()=>{
  for(const opts of [{partial:true},{split:true},{silent:true}]){
    const f=fixture(opts);
    await assert.rejects(f.run("low"));
    assert.deepEqual(f.calls.filter(x=>typeof x==="number"),[1]);
  }
});
test("audio-only option preserves low bitrate streaming",async()=>{
  const f=fixture({variables:{mp4Quality:"off"}});
  assert.equal((await f.run("low")).url,audio);
  assert.deepEqual(f.calls,[16]);
});

function indexMovie(opts={}) {
  const num=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b;};
  const btrt=box("btrt",num(0),num(300000),num(opts.rate??185042));
  const entry=box("mp4a",Buffer.alloc(28),btrt);
  const mdhd=box("mdhd",Buffer.alloc(12),num(1000),num(opts.duration||630000),num(0));
  const file=Buffer.concat([box("ftyp",Buffer.from("isom")),box("moov",track("vide"),box("trak",
    box("mdia",mdhd,box("hdlr",Buffer.alloc(8),Buffer.from("soun")),
      box("minf",box("stbl",box("stsd",num(0),num(1),entry)))))),box("mdat",Buffer.alloc(1000))]);
  const calls=[], variables={mp4Quality:"high",...opts.settings};
  const http={
    async head(url,c) {
      assert(!c.headers.Range);
      calls.push(url===audio?"audio":"movie");
      return {status:url===audio && !opts.direct?567:200,headers:{
        "content-type":url===audio?"audio/mp4":"video/mp4","content-length":file.length}};
    },
    async get(url,c){
      if(url.endsWith("/playurl")){
        assert.equal(c.params.cid,22);
        if(c.params.fnval===16) return wrap({dash:{audio:[{baseUrl:audio,bandwidth:185000}]}});
        calls.push(c.params.qn);
        return wrap({cid:opts.cid||22,quality:opts.qn||64,format:opts.format||"mp4720",timelength:630000,
          durl:[{url:mp4,size:file.length,length:630000}]});
      }
      const [,start,end]=c.headers.Range.match(/bytes=(\d+)-(\d+)/).map(Number);
      assert(end-start<8192);
      const data=file.subarray(start,end+1);
      return {status:206,headers:{"content-type":url===audio?"audio/mp4":"video/mp4",
        "content-range":'bytes '+start+'-'+(start+data.length-1)+'/'+file.length},data};
    }
  };
  const mod={exports:{}};
  Function("require","module","env",source)(()=>http,mod,{getUserVariables:()=>variables});
  return {calls,run:q=>mod.exports.getMediaSource({id,cid:22},q)};
}
test("optional high and super read the AAC average rate, not total size or video qn",async()=>{
  for(const [quality,qn] of [["high",64],["super",80],["standard",64]]){
    const movie=indexMovie({settings:{mp4Quality:quality}});
    const file=await movie.run(quality);
    assert.deepEqual(movie.calls,["audio",qn,"movie"]);
    assert.equal(file.url,mp4);
    assert.equal(file.quality,"high");
    assert.equal(file.audioInfo.bitrate,185042);
    assert.equal(file.audioInfo.returnedQn,64);
    assert(!file.headers.Range);
  }
});
test("prefer verified direct audio over extra video, keep low available",async()=>{
  const f=indexMovie({direct:true});
  assert.equal((await f.run("high")).url,audio);
  assert.deepEqual(f.calls,["audio"]);
  assert.equal((await f.run("low")).url,mp4);
});
test("downshift and unknown bitrate do not claim a high quality recording",async()=>{
  for(const rate of [64000,0]){
    const f=indexMovie({rate,format:"mp4",qn:16});
    const s=await f.run("high");
    assert.equal(s.quality,"low");
    assert.equal(s.audioInfo.bitrate,rate||null);
  }
});
test("respect cap before fetching video, reject mismatched part, duration and unknown packaging",async()=>{
  const f=indexMovie({settings:{maxMp4MB:"0.001"}});
  await assert.rejects(f.run("high"),/maxMp4MB/);
  assert(!f.calls.includes("movie"));
  for (const opts of [{duration:320000},{cid:23},{format:"flv"}]) {
    await assert.rejects(indexMovie(opts).run("high"));
  }
});
