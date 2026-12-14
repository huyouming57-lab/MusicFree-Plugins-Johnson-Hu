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
