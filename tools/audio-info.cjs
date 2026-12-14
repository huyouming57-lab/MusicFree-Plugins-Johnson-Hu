// Local preflight: print only size and quality, never the ID or media URL.
"use strict";
const path=require("node:path"),fs=require("node:fs");
const code=fs.readFileSync(path.join(__dirname,"../bilibili.js"),"utf8");
const mod={exports:{}},variables={};
Function("module","require","env",code)(mod,require,{getUserVariables:()=>variables});
const b=mod.exports;
(async()=>{
  const [value,quality="high"]=process.argv.slice(2);
  if(!value || !["low","standard","high","super"].includes(quality)){
    console.error("node tools/audio-info.cjs <BV/AV/URL> [low|standard|high|super]");
    process.exitCode=2;return;
  }
  const item=/^(?:BV[A-Za-z0-9]{10}|av[1-9]\d*)$/.test(value) ? {id:value} : await b.importMusicItem(value);
  variables.mp4Quality=quality;
  const src=await b.getMediaSource(item,quality);
  const a=src.audioInfo;
  console.log(JSON.stringify({requested:quality,reported:src.quality,video:a.includesVideo,
    bytes:src.size,codec:a.codec,channels:a.channels||null,seconds:a.seconds||null,
    kbps:a.bitrate?Math.round(a.bitrate/1000):null,estimated:!!a.estimated,
    requestedQn:a.requestedQn,returnedQn:a.returnedQn},null,2));
})().catch(e=>{
  console.error("Preflight failed", e.response?.status || (e.cooldown?"ACCESS_RESTRICTED":"NO_CONFIRMED_FILE"));
  process.exitCode=1;
});
