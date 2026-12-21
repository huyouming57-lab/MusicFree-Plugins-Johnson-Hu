"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),test=require("node:test");
const id="testVid431a", bvid="BV1Jy1UziEvn";
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
const turn=()=>new Promise(r=>setImmediate(r));
function plugin(name,http,settings={}){
  const filename=process.env[name==="Youtube"?"YOUTUBE_TEST_FILE":"BILI_TEST_FILE"]||path.join(__dirname,"../../plugins",name+".js");
  const mod={exports:{}};
  const lib={axios:http,he:{decode:s=>s},"crypto-js":{}};
  let now=1900000000000;
  class Clock extends Date {static now(){return now}}
  Function("require","module","env","Date",fs.readFileSync(filename,"utf8"))(
    n=>lib[n],mod,{getUserVariables:()=>settings},Clock);
  return {...mod.exports,advance:t=>{now+=t}};
}
const ytPage=()=>({data:"var ytInitialPlayerResponse = "+JSON.stringify({
  videoDetails:{videoId:id,author:"Band",lengthSeconds:"100",title:"Song"},
  playabilityStatus:{status:"OK"},streamingData:{formats:[{url:"https://cdn.googlevideo.com/track",mimeType:"audio/mp4"}]}
})+";"});
const head={status:200,headers:{"content-length":"9000"}};
const bytes={status:206,headers:{"content-type":"audio/mp4","content-range":"bytes 0-511/9000"},data:Buffer.alloc(512)};
test("Youtube starts independent probes together but checks both before returning",async()=>{
  const seen=[],gate=deferred();
  const y=plugin("Youtube",{
    async get(u){if(u.includes("/watch?"))return ytPage();seen.push("range");await gate.promise;return bytes},
    async head(){seen.push("head");return head}
  });
  const result=y.getMediaSource({id},"standard");
  await turn();
  const count=seen.length;
  gate.resolve();
  const s=await result;
  assert.equal(count,2);assert.equal(s.fullLengthChecked,true);assert.equal(s.size,9000);
});
test("a concurrent HTTP refusal takes priority over an ordinary failed GET",async()=>{
  let reads=0;
  const y=plugin("Youtube",{
    async get(u){if(u.includes("/watch?")){reads++;return ytPage()}throw Error("timeout")},
    async head(){await turn();throw Object.assign(Error(),{response:{status:429}})}
  });
  for(const q of ["standard","low"])await assert.rejects(y.getMediaSource({id},q),/429/);
  assert.equal(reads,1);
});
test("a direct import hands off one player response and expires in 10 s",async()=>{
  let watches=0,probes=0;
  const y=plugin("Youtube",{
    async get(u){if(u.includes("/watch?")){watches++;return ytPage()}probes++;return bytes},
    async head(){return head}
  });
  const song=await y.importMusicItem(id);
  await y.getMediaSource(song,"standard");
  assert.deepEqual([watches,probes],[1,1]);
  await y.getMediaSource(song,"standard");
  assert.deepEqual([watches,probes],[2,2]);
  await y.importMusicItem(id);y.advance(10001);
  await y.getMediaSource(song,"standard");
  assert.deepEqual([watches,probes],[4,3]);
});
for(const name of ["bilibili","Youtube"])test(name+" normalizes repeated keyword searches without extra requests",async()=>{
  let searches=0;
  const p=plugin(name,{async get(u){
    if(u.endsWith("/spi"))return {data:{code:0,data:{b_3:"a",b_4:"b"}}};
    searches++;
    if(name==="Youtube")return {data:'var ytInitialData = {"contents":[{"videoRenderer":{"videoId":"'+id+'","title":{"simpleText":"Song"},"ownerText":"Band","lengthText":"3:15"}}]};'};
    return {data:{code:0,data:{numPages:1,result:[{title:"Song",author:"Band",bvid,duration:"3:15"}]}}};
  }});
  const read=q=>p.search(q,1,"music");
  (await read("Sample   Song")).data[0].title="changed";
  assert.equal((await read("sample song")).data[0].title,"Song");
  assert.equal(searches,1);
  p.advance(121000);await read("sample song");assert.equal(searches,2);
});
function box(kind,...data){
  const body=Buffer.concat(data),h=Buffer.alloc(8);h.writeUInt32BE(body.length+8);h.write(kind,4);return Buffer.concat([h,body]);
}
function movie(){
  return Buffer.concat([box("ftyp",Buffer.from("isom")),box("moov",box("trak",box("mdia",
    box("hdlr",Buffer.alloc(8),Buffer.from("soun"))))),box("mdat",Buffer.alloc(1000))]);
}
function fixture(){
  const file=movie(),calls=[],options={};
  const wrap=data=>({data:{code:0,data}});
  const headers={"content-type":"video/mp4","content-length":file.length};
  const b=plugin("bilibili",{
    async get(url,c){
      if(url.endsWith("/playurl")){
        calls.push(c.params.fnval);
        if(c.params.fnval===16){
          if(options.dash)await options.dash.promise;
          return wrap({dash:{audio:[{baseUrl:"https://cdn.bilivideo.com/source",bandwidth:128000}]}});
        }
        return wrap({cid:22,quality:c.params.qn,format:"mp4",timelength:60000,durl:[
          {url:"https://cdn.bilivideo.com/full",size:file.length,length:60000}]});
      }
      calls.push("range");
      if(options.broken)throw Error("bad range");
      return {data:file,status:206,headers:{...headers,"content-range":"bytes 0-"+(file.length-1)+"/"+file.length}};
    },
    async head(u){
      if(u.endsWith("/source")){calls.push("audio");throw Object.assign(Error(),{response:{status:567}})}
      calls.push("head");
      if(options.head)await options.head.promise;
      if(options.denied)throw Object.assign(Error(),{response:{status:403}});
      return {status:200,headers};
    }
  });
  return {calls,options,advance:b.advance,run:(q="standard")=>b.getMediaSource({id:bvid,cid:22},q)};
}
test("a slow audio lookup may overlap one MP4 description without fetching media early",async()=>{
  const f=fixture();f.options.dash=deferred();
  const out=f.run();
  await new Promise(r=>setTimeout(r,280));
  const pending=f.calls.slice();f.options.dash.resolve();await out;
  assert.deepEqual(pending,[16,1]);assert.equal(f.calls.filter(x=>x===1).length,1);
});
test("a replay revalidates the file in parallel and forgets the successful selection",async()=>{
  const f=fixture();f.options.head=deferred();
  const result=f.run();await turn();const started=f.calls.includes("range");
  f.options.head.resolve();await result;
  assert(started);
  f.calls.length=0;
  await f.run();assert.deepEqual(f.calls,["head","range"]);
  f.calls.length=0;f.advance(16000);await f.run();
  assert.deepEqual(f.calls,[16,"audio",1,"head","range"]);
});
test("a cached file cannot suppress a later access refusal",async()=>{
  const f=fixture();await f.run();
  f.options.broken=true;f.options.denied=true;
  await assert.rejects(f.run(),/403/);
  const count=f.calls.length;
  await assert.rejects(f.run("low"),/403/);
  assert.equal(f.calls.length,count);
});
