// Fixed public sample. Keep the media in memory and never print signed URLs.
const axios=require("axios");
const {spawnSync}=require("node:child_process");
const assert=require("node:assert/strict");
const b=require("../bilibili"), l=require("../LRCLIB");
const id="BV1Jy1UziEvn";
async function check(name,run) {
  try { const result=await run(); console.log(name,"PASS"); return result; }
  catch(e) {
    console.log(name,"FAILED",e.response?.status || e.code || (e.message.match(/HTTP \d+/)||[])[0] || "unavailable");
    process.exitCode=1;
  }
}
function decode(data) {
  const cmd=(name,args)=>spawnSync(name,["-v","error","-protocol_whitelist","pipe",...args],
    {input:data,timeout:30000,maxBuffer:1024*1024});
  const probe=cmd("ffprobe",["-select_streams","a:0","-show_entries","stream=codec_name,duration","-of","json","pipe:0"]);
  const track=JSON.parse(probe.stdout).streams[0];
  assert(track.codec_name && Math.abs(Number(track.duration)-635)<3);
  const audio=cmd("ffmpeg",["-xerror","-i","pipe:0","-map","0:a:0","-progress","pipe:1","-nostats","-f","null","-"]);
  assert.equal(audio.status,0);
  const seconds=Number([...String(audio.stdout).matchAll(/out_time_us=(\d+)/g)].at(-1)?.[1])/1e6;
  assert(Math.abs(seconds-635)<3);
  console.log(track.codec_name,seconds.toFixed(2)+"s",data.length+" bytes");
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
  const file=await check("compatible MP4 source",()=>b.getMediaSource({id},"low"));
  if(file) {
    const bytes=await check("official downloader initial request (no Range)",async()=>{
      assert(!file.headers.Range);
      const full=await get(file);
      assert.equal(full.length,file.size);
      assert.equal(full.toString("ascii",4,8),"ftyp");
      decode(full);
      return full;
    });
    if(bytes) await check("resume and compare suffix",async()=>{
      const offset=bytes.length-1048576;
      const tail=await get(file,"bytes="+offset+"-");
      assert(tail.equals(bytes.subarray(offset)));
    });
  }
  const s=await check("bilibili standard audio",()=>b.getMediaSource({id},"standard"));
  if(!s)return;
  const bytes=await check("full audio with Range",async()=>{
    const data=await get(s,"bytes=0-"); decode(data); return data;
  });
  if(bytes) await check("seek bytes",async()=>{
    const tail=await get(s,"bytes=524288-528383");
    assert(tail.equals(bytes.subarray(524288,528384)));
  });
}
run().catch(()=>{process.exitCode=1;});
