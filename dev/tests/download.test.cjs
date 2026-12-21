"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const source=fs.readFileSync(process.env.BILI_TEST_FILE || path.join(__dirname,"../../plugins/bilibili.js"),"utf8");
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
  assert.equal((await f.run("standard")).url,mp4);
});
test("reject truncated, multi-segment and silent MP4",async()=>{
  for(const opts of [{partial:true},{split:true},{silent:true}]){
    const f=fixture(opts);
    await assert.rejects(f.run("low"));
    assert.deepEqual(f.calls.filter(x=>typeof x==="number"),[16,1]);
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
  const soundtrack=box("trak",box("mdia",mdhd,box("hdlr",Buffer.alloc(8),Buffer.from("soun")),
    box("minf",box("stbl",box("stsd",num(0),num(1),entry)))));
  const makeFile=(...tracks)=>Buffer.concat([box("ftyp",Buffer.from("isom")),box("moov",...tracks),box("mdat",Buffer.alloc(1000))]);
  const file=makeFile(track("vide"),soundtrack);
  const pure=opts.mislabel?file:makeFile(soundtrack);
  const calls=[], variables=opts.settings||{};
  const http={
    async head(url,c) {
      assert(!c.headers.Range);
      calls.push(url===audio?"audio":"movie");
      return {status:url===audio && !opts.direct?567:200,headers:{
        "content-type":url===audio&&!opts.generic?"audio/mp4":"video/mp4","content-length":url===audio?pure.length:file.length}};
    },
    async get(url,c){
      if(url.endsWith("/playurl")){
        assert.equal(c.params.cid,22);
        if(c.params.fnval===16) return wrap({dash:{audio:[{baseUrl:audio,bandwidth:185000}]}});
        calls.push(c.params.qn);
        if(opts.refuse) throw Object.assign(Error(),{response:{status:429}});
        if(opts.noSmall && c.params.qn===16)return wrap({format:"flv",durl:[]});
        if(opts.onlyLow && c.params.qn!==16)return wrap({format:"flv",durl:[]});
        return wrap({cid:opts.cid||22,quality:opts.qn||64,format:opts.format||"mp4720",timelength:630000,
          durl:[{url:mp4,size:file.length,length:630000}]});
      }
      const [,start,end]=c.headers.Range.match(/bytes=(\d+)-(\d+)/).map(Number);
      assert(end-start<8192);
      const selected=url===audio?pure:file;
      const data=selected.subarray(start,end+1);
      return {status:206,headers:{"content-type":url===audio&&!opts.generic?"audio/mp4":"video/mp4",
        "content-range":'bytes '+start+'-'+(start+data.length-1)+'/'+selected.length},data};
    }
  };
  const mod={exports:{}};
  Function("require","module","env",source)(()=>http,mod,{getUserVariables:()=>variables});
  return {calls,run:q=>mod.exports.getMediaSource({id,cid:22},q)};
}
test("legacy slot values for high and super read the AAC average rate, not total size or video qn",async()=>{
  for(const [quality,qn] of [["high",64],["super",80],["standard",64]]){
    const movie=indexMovie({settings:{mp4Quality:quality,saveSpace:"false"}});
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
  const f=indexMovie({direct:true,settings:{saveSpace:"false"}});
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
test("the original quality-first order remains selectable even with legacy slot values",async()=>{
  for(const settings of [{},{mp4Quality:""},{mp4Quality:"low"},{mp4Quality:"high"}]){
    const f=indexMovie({settings:{...settings,saveSpace:"false"}});
    for(const q of ["low","standard","high","super"]){
      const s=await f.run(q);
      assert.equal(s.url,mp4);
      assert.equal(s.audioInfo.requestedQuality,q);
      assert.equal(s.audioInfo.requestedQn,{low:16,standard:64,high:64,super:80}[q]);
      assert(!s.headers.Range);
    }
  }
});
test("unsupported high containers fall back to the exact same part at low without inflating the rate",async()=>{
  const f=indexMovie({settings:{saveSpace:"false"},onlyLow:true,rate:64000,format:"mp4",qn:16});
  const s=await f.run("super");
  assert.deepEqual(f.calls,["audio",80,64,16,"movie"]);
  assert.equal(s.quality,"low");
  assert.equal(s.audioInfo.requestedQuality,"super");
  assert.equal(s.audioInfo.returnedQn,16);
});
test("refusal prevents all compatibility downshifts, while users can turn video off at every quality",async()=>{
  const f=indexMovie({refuse:true});
  await assert.rejects(f.run("super"),/429/);
  await assert.rejects(f.run("low"),/429/);
  assert.deepEqual(f.calls,["audio",16]);
  const pure=indexMovie({settings:{mp4Quality:"off"}});
  for(const q of ["standard","high","super","low"])assert.equal((await pure.run(q)).url,audio);
  assert.deepEqual(pure.calls,[]);
});

test("all four defaults try complete audio first and use small MP4 only if needed",async()=>{
  for(const q of ["low","standard","high","super"]){
    const direct=indexMovie({direct:true});
    const src=await direct.run(q);
    assert.deepEqual(direct.calls,["audio"]);
    assert.equal(src.url,audio);
    assert.equal(src.audioInfo.includesVideo,false);
    assert(!src.headers.Range);
    const compact=indexMovie({qn:16,rate:64000});
    const fallback=await compact.run(q);
    assert.deepEqual(compact.calls,["audio",16,"movie"]);
    assert.equal(fallback.audioInfo.requestedQuality,q);
    assert.equal(fallback.audioInfo.requestedQn,16);
    assert.equal(fallback.quality,"low");
    assert(fallback.audioInfo.includesVideo);
  }
});
test("small video unavailable permits larger same-part fallback, and cache respects changing the setting",async()=>{
  const f=indexMovie({noSmall:true});
  assert.equal((await f.run("super")).audioInfo.requestedQn,64);
  assert.deepEqual(f.calls,["audio",16,64,"movie"]);
  const settings={};
  const item=indexMovie({settings});
  assert.equal((await item.run("high")).audioInfo.requestedQn,16);
  settings.saveSpace="false";
  assert.equal((await item.run("high")).audioInfo.requestedQn,64);
  settings.saveSpace="";
  assert.equal((await item.run("high")).audioInfo.requestedQn,16);
});
test("a second pure track can avoid video, but never retry a refused request",async()=>{
  for(const firstStatus of [567,403,429]){
    const mod={exports:{}},calls=[];
    const http={
      async head(url,c){
        calls.push(url);assert(!c.headers.Range);
        return {status:url===audio?firstStatus:200,headers:{"content-length":"9000","content-type":"audio/mp4"}};
      },
      async get(url,c){
        if(url.endsWith("/playurl")){
          assert.equal(c.params.fnval,16);
          return wrap({dash:{audio:[{baseUrl:audio,bandwidth:192000},
            {baseUrl:audio+"?small",bandwidth:64000}]}});
        }
        assert.equal(c.headers.Range,"bytes=0-511");
        return {status:206,headers:{"content-type":"audio/mp4","content-range":"bytes 0-511/9000"},data:Buffer.alloc(512)};
      }
    };
    Function("require","module","env",source)(()=>http,mod,{getUserVariables:()=>({})});
    const job=mod.exports.getMediaSource({id,cid:22},"high");
    if(firstStatus===567){
      const out=await job;
      assert.equal(out.url,audio+"?small");
      assert.equal(out.quality,"low");assert(!out.headers.Range);
      assert.deepEqual(calls,[audio,audio+"?small"]);
    }else{
      await assert.rejects(job,new RegExp(String(firstStatus)));
      assert.deepEqual(calls,[audio]);
    }
  }
});

test("inspect sound/video handlers on generic MP4 and mislabeled audio",async()=>{
  assert.equal((await indexMovie({direct:true,generic:true}).run("high")).url,audio);
  const mislabel=await indexMovie({direct:true,mislabel:true}).run("high");
  assert.equal(mislabel.url,mp4);
  assert(mislabel.audioInfo.includesVideo);
});
