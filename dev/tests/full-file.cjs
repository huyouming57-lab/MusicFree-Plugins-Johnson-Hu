// Test the same GET without Range as the stock downloader. Never log the URL.
// Streaming checks and a successful HEAD alone are insufficient.
"use strict";
const assert=require("node:assert/strict");
const {spawnSync}=require("node:child_process");
function probeBytes(buf,expected) {
  const cmd=(name,args)=>spawnSync(name,["-v","error","-protocol_whitelist","pipe",...args],
    {input:buf,timeout:60000,maxBuffer:1024*1024});
  const probe=cmd("ffprobe",["-select_streams","a:0","-show_entries","stream=codec_name,channels,bit_rate,duration","-of","json","pipe:0"]);
  assert.equal(probe.status,0);
  const a=JSON.parse(probe.stdout).streams[0];
  assert(a?.codec_name && a.channels>0);
  const full=cmd("ffmpeg",["-xerror","-i","pipe:0","-map","0:a:0","-progress","pipe:1","-nostats","-f","null","-"]);
  assert.equal(full.status,0);
  const seconds=Number([...String(full.stdout).matchAll(/out_time_us=(\d+)/g)].at(-1)?.[1])/1e6;
  assert(seconds>0 && Math.abs(seconds-Number(a.duration))<3);
  if(expected)assert(Math.abs(seconds-expected)<3);
  return {codec:a.codec_name,channels:a.channels,bps:Number(a.bit_rate),seconds,bytes:buf.length};
}
async function fullFile(http,src,expected) {
  assert(!/\.(?:mpd|m3u8)(?:[?#]|$)/i.test(src.url));
  const headers={...src.headers,"Accept-Encoding":"identity"};
  for(const name in headers)if(name.toLowerCase()==="range")delete headers[name];
  const options={headers,timeout:85000,maxContentLength:128000000,responseType:"arraybuffer"};
  const start=Date.now();
  const r=await http.get(src.url,options), body=r.data;
  const ms=Date.now()-start;
  assert.equal(r.status,200);
  assert(/^(?:audio\/|video\/|application\/(?:octet-stream|mp4))/i.test(r.headers["content-type"]));
  assert(body.length>512 && Number(r.headers["content-length"])===body.length);
  if(src.size)assert.equal(src.size,body.length);
  const at=Math.max(1,body.length-1048576);
  const tail=await http.get(src.url,{...options,headers:{...headers,Range:"bytes="+at+"-"},
    maxContentLength:1048576});
  assert.equal(tail.status,206);
  assert.equal(tail.headers["content-range"],"bytes "+at+"-"+(body.length-1)+"/"+body.length);
  assert(tail.data.equals(body.subarray(at)));
  const info=probeBytes(body,expected);
  if(src.audioInfo?.channels)assert.equal(info.channels,src.audioInfo.channels);
  if(src.audioInfo?.bitrate && !src.audioInfo.estimated)assert(Math.abs(info.bps/src.audioInfo.bitrate-1)<0.05);
  return {...info,ms};
}
module.exports={fullFile,probeBytes};
