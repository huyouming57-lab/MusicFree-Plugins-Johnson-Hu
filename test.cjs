// Offline regression checks. No account, playlist or live network required.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const {plugins} = require("./plugins.json");
const read = name => fs.readFileSync(path.join(__dirname,name+".js"),"utf8");
const env = {};
const http = {};
const libs = {axios:http,he:{decode:x=>x},"crypto-js":{MD5:x=>crypto.createHash('md5').update(x).digest('hex')},dayjs:{}};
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
async function test(){
  http.get=async(url,c)=>{
    if(url.includes("lrclib.net")) return {data:[{...record,id:8,duration:245},record]};
    if(url.includes("/results?")) return {data:'var ytInitialData = '+JSON.stringify({contents:[mock('123456789ab','Song cover'),mock(video,'Song (Official Audio)'),mock(video,'Song')]})+';'};
    if(url.includes("/pagelist")) {assert.equal(c.params.bvid,"BV1234567890");return {data:{code:0,data:[{cid:42}]}};}
    if(url.includes("/playurl")) {assert.equal(c.params.cid,42);return {data:{code:0,data:{dash:{audio:[{bandwidth:128000,baseUrl:"https://bad.example/x",backupUrl:["https://backup.example/file.m4s"]}]}}}};}
    if(url.includes("/view")) return {data:{code:0,data:{bvid:"BV1234567890",pages:[{cid:42},{cid:51,part:"P2",duration:65}]}}};
    assert.equal(c.headers.Range,"bytes=0-511");
    if(url.includes("bad.example")) throw Error("offline");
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
  assert.equal(source.url,"https://backup.example/file.m4s");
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
  console.log("OK");
}
test().catch(e=>{ console.error(e); process.exitCode=1; });
