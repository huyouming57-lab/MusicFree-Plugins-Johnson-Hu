// Fixed public sample. Keep the media in memory and never print signed URLs.
const axios=require("axios");
const {probeBytes,fullFile}=require("./full-file.cjs");
const fs=require("node:fs");
const path=require("node:path");
const assert=require("node:assert/strict");
// Resolve dependency modules from dev/node_modules, just as the test host does.
function loadPlugin(name,variables={}) {
  const mod={exports:{}};
  const source=fs.readFileSync(path.join(__dirname,"../../plugins",name+".js"),"utf8");
  Function("module","require","env",source)(mod,require,{getUserVariables:()=>variables});
  return mod.exports;
}
const b=loadPlugin("bilibili"), l=loadPlugin("LRCLIB");
const id="BV1Jy1UziEvn";
async function check(name,run) {
  const start=Date.now();
  try { const result=await run(); console.log(name,"PASS",Date.now()-start+"ms"); return result; }
  catch(e) {
    console.log(name,"FAILED",e.response?.status || e.code || (e.message.match(/HTTP \d+/)||[])[0] || "unavailable");
    process.exitCode=1;
  }
}
async function run(){
  await check("LRCLIB search and synced text",async()=>{
    const r=await l.search("Adele - Hello | 4:55",1,"lyric");
    const song=r.data.find(i=>i.artist==="Adele" && i.title==="Hello" && Math.abs(i.duration-295)<=3);
    const text=(await l.getLyric(song)).rawLrc;
    assert(text.match(/^\[\d+:\d+\.\d+\]/gm)?.length>10);
  });
  await check("bilibili search",async()=>{
    const r=await b.search("Big Buck Bunny",1,"music");
    assert(r.data.some(t=>t.id===id));
  });
  async function get(s,range){
    const headers={...s.headers,"Accept-Encoding":"identity"};
    delete headers.Range;
    if(range)headers.Range=range;
    const r=await axios.get(s.url,{headers,responseType:"arraybuffer",timeout:60000,maxContentLength:64000000});
    assert(/^(audio|video)\//i.test(r.headers["content-type"]));
    if(range)assert.equal(r.status,206);
    return r.data;
  }
  // Full file checks MUST use the unmodified installation defaults.
  const config={mp4Quality:"off"};
  const audioOnly=loadPlugin("bilibili",config);
  for(const quality of ["low","standard","high","super"]) {
    const plugin=b;
    const file=await check(quality+" compatible source",()=>plugin.getMediaSource({id},quality));
    if(file)await check(quality+" stock GET + tail + decode",async()=>{
      assert(!file.headers.Range);
      assert.equal(file.audioInfo.requestedQuality,quality);
      const info=await fullFile(axios,file,635);
      console.log(quality,file.quality,file.audioInfo.requestedQn,file.audioInfo.returnedQn,
        info.codec,info.channels,info.bps,info.seconds,info.bytes,info.ms+"ms");
    });
  }
  const s=await check("audio-only switch, standard playback",()=>audioOnly.getMediaSource({id},"standard"));
  if(!s)return;
  const bytes=await check("full audio with Range",async()=>{
    const data=await get(s,"bytes=0-"); console.log(probeBytes(data,635)); return data;
  });
  if(bytes) await check("seek bytes",async()=>{
    const tail=await get(s,"bytes=524288-528383");
    assert(tail.equals(bytes.subarray(524288,528384)));
  });
}
run().catch(()=>{process.exitCode=1;});
