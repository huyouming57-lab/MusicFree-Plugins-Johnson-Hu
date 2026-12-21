"use strict";
const fs=require("node:fs"),path=require("node:path"),test=require("node:test");
const assert=require("node:assert/strict");
const source=fs.readFileSync(path.join(__dirname,"../../plugins/MusicFreeDoctor.js"),"utf8");
const video="aqz-KE-bpKQ",bv="BV1Jy1UziEvn";
const title="Big Buck Bunny 60fps 4K Official Blender Foundation Short Film";
const secret="PRIVATE_VALUE";
function fixture(o={}){
 const calls=[];
 async function mock(method,url,config={}){
   const u=new URL(url),p=u.pathname;
   calls.push({p,url,method,config});
   const ok=data=>({status:200,data,headers:{}});
   const wrap=data=>ok({code:0,data});
   if(o.refuse)throw Object.assign(Error(secret),{response:{status:o.refuse,headers:{"retry-after":"30"},data:secret}});
   if(o.gate)await o.gate;
   if(u.hostname==="lrclib.net")return ok([{id:77,trackName:"Hello",artistName:"Adele",duration:295,
     syncedLyrics:Array.from({length:15},(_,i)=>"[00:"+(10+i)+".00]A").join("\n")}]);
   if(p.endsWith("/spi"))return wrap({b_3:"one",b_4:"two"});
   if(p.endsWith("/search/type"))return wrap({numPages:1,result:[{title,author:"Joseph活水",duration:"10:35",bvid:bv}]});
   if(p.endsWith("/pagelist"))return wrap([{cid:22,page:1,duration:635}]);
   if(p.endsWith("/playurl"))return wrap({cid:22,dash:{audio:[{baseUrl:"https://cdn.bilivideo.com/song",bandwidth:128000}]}});
   if(p==="/results")return ok("var ytInitialData = "+JSON.stringify({contents:[{videoRenderer:{
     videoId:video,title:{simpleText:"Song"},ownerText:"Band",lengthText:"10:35"}}]})+";");
   if(p==="/watch")return ok("var ytInitialPlayerResponse = "+JSON.stringify({
     playabilityStatus:o.status||{status:"OK"},videoDetails:{videoId:u.searchParams.get("v"),title:secret,author:"Band",lengthSeconds:"635"},
     streamingData:{formats:[{mimeType:"audio/mp4",...(o.missing?{}:{url:"https://cdn.googlevideo.com/song?id="+secret,contentLength:"9000"})}]}
   })+";");
   if(p!=="/song")throw Error("unexpected route");
   const headers={"content-type":"audio/mp4","content-length":"9000"};
   if(method==="head")return {status:o.partial?405:200,headers,data:null};
   return {status:206,headers:{...headers,"content-length":"512","content-range":"bytes 0-511/9000"},data:Buffer.alloc(512)};
 }
 const mod={exports:{}},http={get:(u,c)=>mock("get",u,c),head:(u,c)=>mock("head",u,c),post:(u,b,c)=>mock("post",u,c)};
 const libs={axios:http,he:{decode:s=>s},"crypto-js":{}};
 Function("module","require",source)(mod,n=>libs[n]);
 const plugin=mod.exports;
 const search=(q,page=1,type="music")=>plugin.search(q,page,type);
 const report=async q=>(await search(q)).data[0].album;
 return {mock,calls,plugin,search,report};
}
function valid(album){
 const doctor=require("../../subscriptions/plugins-5.json").plugins.find(p=>p.name==="Doctor");
 assert.ok(album.startsWith("MusicFree Doctor "+doctor.version+" "));
 const versions=require("../../subscriptions/plugins.json").plugins.map(p=>p.version);
 for(const [i,prefix] of ["B","Y","L"].entries())assert.ok(album.includes(prefix+"@"+versions[i]+" "));
 assert.match(album,/B@[\d.]+ find=OK\/\d+ probe=AUDIO/);
 assert.match(album,/Y@[\d.]+ find=OK\/\d+ probe=AUDIO/);
 assert.match(album,/L@[\d.]+ find=OK\/\d+ sync=OK/);
 assert.doesNotMatch(album,/PRIVATE_VALUE|https?:|aqz-KE|BV1Jy|Adele|Hello|Bunny|cookie|authorization/i);
}
test("Doctor only runs explicit single-track commands",async()=>{
 const {calls,plugin,search}=fixture();
 assert.equal(plugin.platform,"Doctor");
 assert.equal(plugin.getMediaSource,undefined);
 assert.ok((await search("check help")).data.length>1);
 for(const args of [["Bunny"],["check",2],["check",1,"lyric"]])assert.deepEqual((await search(...args)).data,[]);
 for(const q of ["check https://evil.test/"+video,"check https://youtu.be.evil.test/"+video,
   "check yt "+video+" p2","check https://youtube.com/watch?v="+video+"&v="+video,
   "check bili "+bv+" p0","check yt "+video+" bad"])assert.match((await search(q)).data[0].title,/命令有误/);
 assert.equal(calls.length,0);
});
test("Doctor full report uses genuine release plugins and strips metadata",async()=>{
 const {report,calls}=fixture();
 valid(await report("check"));
 assert.ok(calls.every(c=>c.config.withCredentials===false&&c.config.timeout>0&&c.config.timeout<=14500));
 assert.ok(calls.filter(c=>c.p==="/song"&&c.method==="get").every(c=>c.config.headers.Range==="bytes=0-511"));
});
test("Doctor speed includes warm searches and repeat media checks",async()=>{
 const {report}=fixture();
 const r=await report("check speed");
 assert.equal(r.match(/again=OK/g)?.length,2,r);
 assert.equal(r.match(/replay=AUDIO/g)?.length,2,r);
});
test("Doctor checks a public ID without relaying link parameters",async()=>{
 const {calls,report}=fixture();
 const r=await report("check https://youtu.be/"+video+"?si="+secret+" high");
 assert.match(r,/指定ID · high/);
 assert.match(r,/probe=AUDIO\/\d+ <0\.1MB M4A/);
 assert.doesNotMatch(r,/PRIVATE_VALUE|aqz-KE|https:/);
 assert.equal(calls[0].p,"/watch");
 assert.ok(!calls[0].url.includes(secret));
});
test("Doctor preserves Bilibili part selection and reports absent parts",async()=>{
 const r=await fixture().report("check https://www.bilibili.com/video/"+bv+"?p=2 low");
 assert.match(r,/指定ID p2 · low/);
 assert.match(r,/BAD_PART/);
});
test("Doctor labels simulated missing address and checks real matching code",async()=>{
 const {calls,report}=fixture();
 const r=await report("check match");
 assert.match(r,/模拟缺地址/);
 assert.match(r,/probe=AUDIO/);
 assert.ok(calls.every(c=>!c.url.includes("youtube")));
});
test("Doctor separates human verification from missing addresses and stops",async()=>{
 for(const [status,code] of [[{status:"LOGIN_REQUIRED",reason:"not a bot"},"VERIFICATION_REQUIRED"],
 [{status:"LOGIN_REQUIRED"},"LOGIN_REQUIRED"],[null,"NO_MEDIA_URL"]]){
   const {report,calls}=fixture({status,missing:true});
   const r=await report("check yt "+video);
   assert.match(r,new RegExp("probe="+code));
   assert.deepEqual(calls.map(x=>x.p),["/watch"]);
 }
});
test("Doctor distinguishes partial media from complete length checks",async()=>{
 assert.match(await fixture({partial:true}).report("check yt "+video),/probe=PARTIAL/);
});
test("Doctor stops on access blocks, observes cooldown and hides raw errors",async()=>{
 for(const refuse of [403,429]){
   const {report,calls}=fixture({refuse});
   const r=await report("check yt");
   assert.match(r,new RegExp("find=HTTP"+refuse+".+probe=SKIP"));
   assert.doesNotMatch(r,/PRIVATE_VALUE/);
   assert.match(await report("check "+video),/probe=COOLDOWN/);
   assert.equal(calls.length,1);
 }
});
test("Doctor suppresses concurrent checks without mixing reports",async()=>{
 let finish;
 const {search,report}=fixture({gate:new Promise(r=>{finish=r})});
 const first=report("check lrc");
 assert.match((await search("check")).data[0].title,/正在检查/);
 finish();
 assert.match(await first,/sync=OK/);
});
if(process.env.MUSICFREE_PARSER){
 const root=path.resolve(path.dirname(process.env.MUSICFREE_PARSER),"../..");
 if(fs.existsSync(path.join(root,"core/plugin/sandbox.ts")))test("MusicFree v1 sandbox preserves Doctor report in album",async()=>{
   const axios=require("axios"),previous=axios.defaults.adapter;
   const {mock}=fixture();
   try{
     axios.defaults.adapter=async c=>({...await mock(c.method,c.url,c),config:c});
     const app=require("../tools/verification/host.cjs").upstream(root);
     const plugin=app.compile(source,app.createSandboxEnv(()=>({})));
     assert.deepEqual(plugin.supportedMethods,["search"]);
     const raw=await plugin.definition.search("check",1,"music");
     const r=app.methodNormalizers.search.normalizeResult(raw,"Doctor");
     assert.equal(r.data[0].platform,"Doctor");
     valid(r.data[0].album);
   }finally{axios.defaults.adapter=previous;}
 });
}
