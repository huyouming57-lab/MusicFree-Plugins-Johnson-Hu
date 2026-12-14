// Diagnostic only. Do not log bodies, links, headers or error objects.
"use strict";
const http=require("axios");
const {spawnSync}=require("node:child_process");
const plugin=require("./Youtube.js");
const samples=["UnIhRpIT7nc","6SGQnDvQNUA","6Q0Pd53mojY","GtIKqSIIa_Y","bz4Wkyo-q4o","tofxHl0UArM"];
let limited=false, n=0;
function log(phase,state) { console.log("sample",n,phase,state); }
function classify(err) {
  const status=Number(err.response?.status);
  if (status) return "HTTP_"+status;
  const msg=String(err.message || "");
  if (["LOGIN_REQUIRED","VERIFICATION_REQUIRED","CONSENT_REQUIRED","SIGN_IN_PAGE"].includes(err.code)) return err.code;
  if (/已过期/.test(msg)) return "EXPIRED_OR_INVALID";
  if (/探测失败/.test(msg)) return "PROBE_FAILED";
  if (/需要授权或播放器签名/.test(msg)) return "PROTECTED_OR_SIGNED";
  if (/UNPLAYABLE|AGE_CHECK_REQUIRED|CONTENT_CHECK_REQUIRED/.test(msg)) return "PLAYBACK_RESTRICTED";
  if (/没有直接音源/.test(msg)) return "NO_DIRECT_SOURCE";
  if (/超时|timeout/i.test(msg)) return "TIMEOUT_OR_NETWORK";
  if (/没有读取到搜索结果/.test(msg)) return "NO_SEARCH_DATA";
  if (/^CHECK_[A-Z_]+$/.test(msg)) return msg;
  return (msg.match(/HTTP (\d{3})/)||[])[1] || "FAILED";
}
function check(value,why) { if(!value) throw Error("CHECK_"+why); }

http.interceptors.request.use(c=>{ c.sample=n; return c; });
function observe(c,r) {
  const path=new URL(c.url).pathname;
  const phase=path==="/watch"?"watch":path.endsWith("/player")?"player":c.method==="head"?"HEAD":"media";
  if(r?.status===429)limited=true;
  console.log("sample",c.sample,phase,r?"HTTP_"+r.status:"NETWORK_OR_CANCEL");
}
http.interceptors.response.use(r=>{observe(r.config,r);return r;},e=>{if(e.config)observe(e.config,e.response);throw e;});
async function readMedia(src) {
  let url=src.url;
  let init=null;
  function checked(link) {
    const u=new URL(link,url);
    check(u.protocol==="https:" && /(^|\.)googlevideo\.com$/.test(u.hostname) && !u.username && !u.password && !u.port, "HOST");
    return u.href;
  }
  url=checked(url);
  const hls=/\.m3u8(?:[?#]|$)/.test(url);
  if(hls) {
    for(let i=0;i<3;i++) {
      const {data}=await http.get(url,{headers:src.headers,timeout:6000,maxContentLength:500000,responseType:"text"});
      check(/^\s*#EXTM3U/.test(data) && !/#EXT-X-KEY:METHOD=(?!NONE)/.test(data),"HLS");
      const audio=data.match(/#EXT-X-MEDIA:TYPE=AUDIO[^\n]*URI="([^"]+)"/);
      const child=audio?.[1]||data.split(/\r?\n/).find(x=>x && !x.startsWith("#"));
      check(child,"HLS_CHILD");
      const map=data.match(/#EXT-X-MAP:URI="([^"]+)"/);
      if(map) init=checked(map[1]);
      url=checked(child);
      if(data.includes("#EXTINF:"))break;
    }
  }
  async function bytes(link,headers){
    const res=await http.get(link,{headers,timeout:9500,maxContentLength:2097152,responseType:"arraybuffer"});
    check([200,206].includes(res.status) && !/text\/html|application\/json/i.test(res.headers["content-type"]||"") && res.data.length>64,"MEDIA_BYTES");
    return res.data;
  }
  let body=await bytes(url,{...src.headers,Range:"bytes=0-524287"});
  if(init) body=Buffer.concat([await bytes(init,src.headers),body]);
  const decode=spawnSync("ffmpeg",["-nostdin","-v","error","-protocol_whitelist","pipe","-i","pipe:0","-map","0:a:0","-t","1","-ac","1","-ar","16000","-f","s16le","pipe:1"],{input:body,timeout:8000});
  check(decode.status===0 && decode.stdout?.length>=30000,"AUDIO_DECODE");
}

(async()=>{
  for(n of [1,4,2,5,3,6]){
    if(limited){log("resolve","SKIP_RATE_LIMIT");continue;}
    const id=samples[n-1];
    let stage="resolve";
    try{
      const src=await plugin.getMediaSource({url:"https://www.youtube.com/watch?v="+id+"&list=RD"+id+"&start_radio=1"},"standard");
      log(stage,src.streamOnly?"MANIFEST":src.audioInfo?.includesVideo?"VIDEO_WITH_AUDIO":"AUDIO");
      stage="decode";
      await readMedia(src);
      log(stage,"ONE_SECOND_OK");
    }catch(e){const reason=classify(e);log(stage,reason);if(/429/.test(reason))limited=true;}
    await new Promise(r=>setTimeout(r,1600));
  }
})().catch(()=>{console.log("CHECK_ERROR");process.exitCode=1;});
