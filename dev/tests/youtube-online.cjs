// One public, openly licensed sample: Big Buck Bunny, Blender Foundation.
// Never print response bodies, signed URLs, cookies, or any account data.
"use strict";
const http = require("axios");
const {spawnSync} = require("node:child_process");
// This job measures the original recording only. An alternate success must
// never be counted as a YouTube download.
const mod={exports:{}};
const code=require("node:fs").readFileSync(require.resolve("../../plugins/Youtube.js"),"utf8");
Function("module","require","env",code)(mod,require,{getUserVariables:()=>({biliFallback:"off"})});
const plugin=mod.exports;
const {fullFile}=require("./full-file.cjs");
const id="aqz-KE-bpKQ";
const started=Date.now();
let failed=false,blocked=false;
function log(phase,status,ms) {
  console.log(phase, status, ms+"ms");
}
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
http.interceptors.request.use(c=>{ c.started=Date.now(); return c; });
function observe(config,response) {
  const url = new URL(config.url);
  const phase = url.pathname.includes("/player") ? "player" :
    url.pathname === "/results" ? "search" : url.pathname === "/watch" ? "watch" : "media";
  log(phase,response ? "HTTP_"+response.status : "NETWORK_ERROR",Date.now()-config.started);
  const status=response?.data?.playabilityStatus?.status;
  if (status) log("permission",["OK","LOGIN_REQUIRED","UNPLAYABLE","ERROR","AGE_CHECK_REQUIRED"].includes(status)?status:"RESTRICTED",Date.now()-config.started);
}
http.interceptors.response.use(r=>{observe(r.config,r);return r;},e=>{if(e.config)observe(e.config,e.response);throw e;});
async function stage(phase,task) {
  const t=Date.now();
  try { const r=await task();log(phase,"PASS",Date.now()-t);return r; }
  catch(e) {
    failed=true;
    const label=classify(e);
    if(e.cooldown || /^(?:HTTP_)?(?:401|403|429)$|REQUIRED|RESTRICTED|SIGN_IN_PAGE/.test(label)) blocked=true;
    log(phase,label,Date.now()-t);
  }
}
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
  await stage("search-results",async()=>{
    const r=await plugin.search("Big Buck Bunny 60fps 4K Blender",1,"music");
    check(r.data.length>0,"EMPTY_SEARCH");
    const found=r.data.some(x=>x.id===id);
    log("target-in-search",found?"FOUND":"NOT_IN_PAGE",Date.now()-started);
    check(found,"TARGET_NOT_FOUND");
  });
  for(const q of ["standard","high","super","low"]) {
    if(blocked) {
      log(q,"BLOCKED",Date.now()-started);
      continue;
    }
    const src=await stage("resolve-"+q,()=>plugin.getMediaSource({id},q));
    if(!src) {
      failed=true;
      log("audio-decode-"+q,"BLOCKED_NO_SOURCE",Date.now()-started);
      log("download-"+q,"BLOCKED_NO_SOURCE",Date.now()-started);
      continue;
    }
    await stage("audio-decode-"+q,()=>readMedia(src));
    if(src.streamOnly || /\.(?:m3u8|mpd)(?:[?#]|$)/i.test(src.url)) {
      failed=true;
      log("download-"+q,"STREAM_ONLY",Date.now()-started);
    } else if(!blocked) {
      await stage("download-resume-decode-"+q,()=>fullFile(http,src,635));
    }
  }
  process.exitCode=failed?1:0;
})().catch(()=>{log("test","UNEXPECTED_FAILURE",Date.now()-started);process.exitCode=1;});
