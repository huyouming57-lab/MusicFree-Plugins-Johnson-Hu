"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const code = fs.readFileSync(process.env.YOUTUBE_TEST_FILE || path.join(__dirname,"../../plugins","Youtube.js"),"utf8");
const id="testVid312a";
const url="https://cdn.googlevideo.com/videoplayback?itag=18";
const audio={url:url+"&audio=1",mimeType:"audio/mp4",bitrate:128000};
const muxed={url,mimeType:'video/mp4; codecs="avc1.42001E, mp4a.40.2"',height:360};
const result=(formats=[])=>({playabilityStatus:{status:"OK"},videoDetails:{videoId:id,title:"Track"},streamingData:{formats}});
const page=r=>'var ytInitialPlayerResponse = '+JSON.stringify(r)+';';
function fixture(options={}) {
  const calls=[];
  const data = (body)=>({data:body,status:200});
  const http={
    async get(u,c) {
      if(u.includes("/watch?")){
        calls.push("watch");
        return data(await options.watch());
      }
      if(u==="https://www.youtube.com/") {
        calls.push("home");
        return data('"INNERTUBE_CLIENT_VERSION":"test"');
      }
      calls.push("media");
      if(options.media)return options.media(u,c);
      assert.equal(new URL(u).hostname,"cdn.googlevideo.com");
      return {data:Buffer.alloc(512),status:206,headers:{"content-type":u===audio.url?"audio/mp4":"video/mp4","content-range":"bytes 0-511/20000"}};
    },
    async post(u,body,c){
      calls.push("api");
      return data(await options.api(body,c));
    }
  };
  const mod={exports:{}};
  Function("require","module","env",code)(()=>http,mod,{getUserVariables:()=>options.settings||{}});
  return {calls,run:()=>mod.exports.getMediaSource({id},"standard")};
}
test("a playable watch page needs no separate player call",async()=>{
  const f=fixture({watch:()=>page(result([audio])),api:()=>({playabilityStatus:{status:"LOGIN_REQUIRED"}})});
  assert.equal((await f.run()).url,audio.url);
  assert.deepEqual(f.calls,["watch","media"]);
});
test("an enabled muxed MP4 with sound survives source selection",async()=>{
  const r=result([muxed]);
  const f=fixture({watch:()=>page(r),api:()=>r,settings:{allowMuxed:"true"}});
  assert.equal((await f.run()).url,url);
});
test("never select silent video, unrelated video, unsigned cipher, DRM or foreign host",async()=>{
  for(const x of [
    result([{url,mimeType:"video/mp4"}]),
    {...result([audio]),videoDetails:{videoId:"wrongVideo1"}},
    result([{mimeType:"audio/mp4",signatureCipher:"s=x&url="+encodeURIComponent(url)}]),
    result([{...audio,drmFamilies:["Widevine"]}]),
    result([{...audio,url:"https://cdn.googlevideo.com.example.org/test"}])
  ]){
    const f=fixture({watch:()=>page(x),api:()=>x});
    await assert.rejects(f.run());
    assert(!f.calls.includes("media"));
  }
});
test("audio is preferred and muxed fallback can be disabled",async()=>{
  const a=fixture({watch:()=>page(result([muxed,audio])),api:()=>result([muxed,audio])});
  assert.equal((await a.run()).url,audio.url);
  const f=fixture({watch:()=>page(result([muxed])),api:()=>result([muxed]),settings:{allowMuxed:"false"}});
  await assert.rejects(f.run());
  assert(!f.calls.includes("media"));
});
test("fallback uses current WEB configuration from this public page",async()=>{
  const f=fixture({watch:()=>'"INNERTUBE_CLIENT_VERSION":"test.42","VISITOR_DATA":"sample"'+page(result()),api:body=>{
    assert.equal(body.videoId,id);
    assert.equal(body.context.client.clientVersion,"test.42");
    assert.equal(body.context.client.clientName,"WEB");
    return result([audio]);
  }});
  assert.equal((await f.run()).url,audio.url);
  assert.deepEqual(f.calls,["watch","api","media"]);
});
