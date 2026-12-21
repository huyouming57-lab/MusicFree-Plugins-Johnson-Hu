// Mixed test: synthetic public metadata with missing URLs, real Bilibili
// transport. Only the fixed CC-licensed Blender test video may be downloaded.
"use strict";
const http=require("axios");
const fs=require("node:fs");
const path=require("node:path");
const {fullFile}=require("../tests/full-file.cjs");
// This film has multiple same-length uploads with identical display titles.
// Supply the credit separately. A title dash denotes artist - song to MusicFree.
const id="testVid430a";
const code=fs.readFileSync(path.join(__dirname,"../../plugins/Youtube.js"),"utf8");
const mod={exports:{}};
const client=http.create();
client.get=async (u,c)=>{
  if(u==="https://www.youtube.com/watch?v="+id)return {data:"var ytInitialPlayerResponse = "+JSON.stringify({
    playabilityStatus:{status:"OK"},videoDetails:{videoId:id,author:"Joseph活水",
      title:"Big Buck Bunny 60fps 4K Official Blender Foundation Short Film",lengthSeconds:"635"},
    streamingData:{adaptiveFormats:[{mimeType:"audio/mp4"}]}
  })+";"};
  return http.get(u,c);
};
Function("module","require","env",code)(mod,name=>name==="axios"?client:require(name),{getUserVariables:()=>({})});
(async()=>{
  const t=Date.now();
  const src=await mod.exports.getMediaSource({id},"standard");
  if(src.sourcePlatform!=="bilibili" || src.sourceId!=="BV1Jy1UziEvn")throw Error("unexpected sample");
  console.log("simulated-missing-url real-bilibili matched",Date.now()-t,"ms");
  const file=await fullFile(http,src,635);
  console.log("full-file PASS",file.bytes+"B",Math.round(file.seconds)+"s");
})().catch(e=>{console.log("mixed-check failed",e.response?.status||"unavailable");process.exitCode=1;});
