// Offline regression checks. No account, playlist or live network required.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const {plugins} = require("../../subscriptions/plugins.json");
const read = name => fs.readFileSync(path.join(__dirname,"../../plugins",name+".js"),"utf8");
// Exercise the audio-only switch and streaming headers separately from stock downloads.
const env = {mp4Quality:"off"};
const http = {};
// Render the player fixture through the public page, as MusicFree sees it.
const transport = new Proxy(http,{get(target,key) {
  if(key!=="get")return target[key];
  return async (url,c)=>{
    if(url.startsWith("https://www.youtube.com/watch?v=")) {
      const videoId=new URL(url).searchParams.get("v");
      const response=await target.post("fixture",{videoId});
      return {data:"var ytInitialPlayerResponse = "+JSON.stringify(response.data)+";"};
    }
    return target.get(url,c);
  };
}});
const libs = {axios:transport,he:{decode:x=>x},"crypto-js":{MD5:x=>crypto.createHash('md5').update(x).digest('hex')},dayjs:{}};
const [b,y,l] = plugins.map(row=>{
  const mod={exports:{}};
  Function("require","module","env",read(row.name))(name=>libs[name],mod,{getUserVariables:()=>env});
  assert.equal(mod.exports.version,row.version);
  assert.equal(mod.exports.srcUrl,row.url);
  assert.equal(mod.exports.platform,row.name);
  assert.equal(mod.exports.author,"Johnson Hu");
  return mod.exports;
});
const media = {status:206,headers:{"content-type":"audio/mp4"},data:Buffer.from("media")};
const video="abc12345678";
const mock = (id,title)=>({videoRenderer:{videoId:id,title:{simpleText:title},ownerText:"Band",lengthText:"3:15"}});
const lrc="[00:02.30]second\n[00:01.00][00:04.25]first";
const record={trackName:"Song",artistName:"Band",duration:195,syncedLyrics:lrc,id:7};
async function latencyTests(){
  const original = http.get;
  let count=0;
  http.get=async(url,c)=>{count++;return original(url,c);};
  const rows=await Promise.all([1,2,3].map(()=>y.search("same query",1,"music")));
  assert.equal(count,1,"identical YouTube lookups must share requests");
  rows[0].data[0].title="modified";
  assert.notEqual(rows[1].data[0].title,"modified");
  let denied=0;
  http.post=async()=>{denied++;return {data:{playabilityStatus:{status:"LOGIN_REQUIRED"}}}};
  for (const q of ["standard","high","low"]) {
    await assert.rejects(y.getMediaSource({id:"needLogin01"},q),/LOGIN_REQUIRED/);
  }
  assert.equal(denied,1,"changing quality cannot clear a login requirement");
  const calls=[];
  http.get=async(url,c)=>{
    calls.push(url);
    if(url.includes("/spi"))return {data:{code:0,data:{b_3:"one",b_4:"two"}}};
    if(url.includes("/search/type")){
      assert(c.headers.cookie);
      return {data:{code:0,data:{numPages:1,result:[{title:"Song",author:"Band",bvid:"BV1234567890",duration:"3:15"}]}}};
    }
    return original(url,c);
  };
  const b1=await Promise.all([1,2,3].map(()=>b.search("Song",1,"music")));
  assert.equal(b1[0].data[0].id,"BV1234567890");
  assert.equal(calls.length,2);
  await b.search("Song",1,"music");
  assert.equal(calls.length,2,"warm search must reuse results");
  calls.length=0;
  await Promise.all([1,2].map(()=>b.getMediaSource(b1[0].data[0],"standard")));
  assert.equal(calls.filter(x=>x.includes("/pagelist")||x.includes("/playurl")).length,0);
  assert.equal(calls.length,2,"reuse metadata but check media again");
  const sample="sample12345";
  http.post=async()=>({data:{playabilityStatus:{status:"OK"},videoDetails:{videoId:sample},streamingData:{adaptiveFormats:["primary","backup"].map((n,i)=>({url:"https://cdn.googlevideo.com/"+n,mimeType:"audio/mp4",bitrate:128000-i*32000}))}}});
  let cancel;
  http.CancelToken={source:()=>({token:{},cancel:()=>{if(cancel)cancel()}})};
  http.get=async url=>{
    if(url.endsWith("primary"))return new Promise((resolve,reject)=>{cancel=()=>reject(Error("cancelled"))});
    return media;
  };
  const timer=setTimeout(()=>{throw Error("slow primary blocked backup")},3000);
  try{
    const good=await y.getMediaSource({id:sample},"standard");
    assert(good.url.endsWith("/backup"));
  }finally{clearTimeout(timer)}
}

async function test(){
  http.get=async(url,c)=>{
    if(url.includes("lrclib.net")) return {data:[{...record,id:8,duration:245},record]};
    if(url.includes("/results?")) return {data:'var ytInitialData = '+JSON.stringify({contents:[mock('123456789ab','Song cover'),mock(video,'Song (Official Audio)'),mock(video,'Song')]})+';'};
    if(url.includes("/pagelist")) {assert.equal(c.params.bvid,"BV1234567890");return {data:{code:0,data:[{cid:42}]}};}
    if(url.includes("/playurl")) {assert.equal(c.params.cid,42);return {data:{code:0,data:{dash:{audio:[{bandwidth:128000,baseUrl:"https://bad.bilivideo.com/x",backupUrl:["https://backup.bilivideo.com/file.m4s"]}]}}}};}
    if(url.includes("/view")) return {data:{code:0,data:{bvid:"BV1234567890",pages:[{cid:42},{cid:51,part:"P2",duration:65}]}}};
    assert.equal(c.headers.Range,"bytes=0-511");
    if(url.includes("bad.bilivideo.com")) throw Error("offline");
    return media;
  };
  http.post=async(url,body)=>({data:{playabilityStatus:{status:"OK"},videoDetails:{videoId:body.videoId},streamingData:{adaptiveFormats:[64000,128000].map(bitrate=>({bitrate,mimeType:"audio/mp4",url:"https://example.googlevideo.com/videoplayback?b="+bitrate}))}}});
  const search=await y.search("Song",1,"music");
  assert.equal(search.data.length,2);
  assert.equal(search.data[0].id,video);
  assert.equal((await y.search("Song cover",1,"music")).data[0].id,"123456789ab");
  for(const [quality,rate] of [["standard",128000],["low",64000]]){
    const src=await y.getMediaSource({id:video},quality);
    assert(src.url.endsWith(String(rate)));
    assert.equal(src.headers.Range,"bytes=0-");
  }
  http.post=async()=>({data:{playabilityStatus:{status:"LOGIN_REQUIRED"}}});
  await assert.rejects(y.getMediaSource({id:"unavailable"}));
  http.post=async(url,body)=>({data:{playabilityStatus:{status:"OK"},videoDetails:{videoId:body.videoId},streamingData:{hlsManifestUrl:"https://cdn.googlevideo.com/live/index.m3u8"}}});
  const get=http.get;
  http.get=async(url,c)=>{ assert(!c.headers.Range); return {status:200,headers:{},data:"#EXTM3U"}; };
  const playlist=await y.getMediaSource({id:"abcdefghijk"});
  assert(!playlist.headers.Range);
  http.get=get;
  const source=await b.getMediaSource(Object.freeze({id:"BV1234567890"}));
  assert.equal(source.url,"https://backup.bilivideo.com/file.m4s");
  assert.equal(source.headers.Range,"bytes=0-");
  assert.equal((await b.importMusicItem("https://www.bilibili.com/video/BV1234567890?p=2")).cid,51);
  const rec=(await l.search("Band - Song | 3:15",1,"lyric")).data[0];
  assert.equal(rec.id,"lrclib2:7");
  env.offsetMs=500;
  for(const p of [b,y,l]) {
    const lyric=await p.getLyric(p===l ? rec : {title:"Band - Song",artist:"Band",duration:195});
    assert.equal(lyric.rawLrc,"[00:01.50]first\n[00:02.80]second\n[00:04.75]first");
  }
  assert.equal(await b.getLyric({title:"Song",artist:"Band",duration:100}),null);
  env.autoLyric="false";
  assert.equal(await y.getLyric({title:"Song",artist:"Band",duration:195}),null);
  await latencyTests();
  console.log("OK");
}
test().catch(e=>{ console.error(e); process.exitCode=1; });
