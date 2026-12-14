"use strict";

const pkg = require("axios"), http = pkg.default || pkg;
const ROOT = "https://www.youtube.com";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) " +
  "AppleWebKit/537.36 (KHTML, like Gecko) " +
  "Chrome/142.0.0.0 Safari/537.36";

const HEADERS = {
  "user-agent": UA,
  referer: ROOT + "/",
  origin: ROOT,
  accept: "*/*",
};
// Six-source diagnostic based on Youtube 4.2.1. No logging or reporting.
const samples=["UnIhRpIT7nc","6SGQnDvQNUA","6Q0Pd53mojY","GtIKqSIIa_Y","bz4Wkyo-q4o","tofxHl0UArM"];
const entries=new Map();
let blockedUntil=0;
function mark(id,key,status) {
  const d=entries.get(id);
  if(d) d[key]=status;
}
function statusOf(e) {
  return Number(e && e.response && e.response.status) || "网络";
}
function rateLimit(e) {
  if(e && /HTTP 429/.test(e.message)) blockedUntil=Date.now()+(e.cooldown||60000);
}
const restrictions = new Map();
const manifests = new Map();

function fail(message) {
  return new Error("YouTube：" + message);
}

function idOf(value) {
  value = String(value || "").trim();
  if (/^[\w-]{11}$/.test(value)) return value;
  try {
    const u = new URL(value), host = u.hostname.toLowerCase();
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port) return;
    if (!/^(?:(?:www\.|m\.|music\.)?youtube\.com|youtu\.be)$/.test(host)) return;
    const id = host === "youtu.be"
      ? u.pathname.slice(1).split("/")[0]
      : u.pathname==="/watch" && u.searchParams.getAll("v").length===1 ? u.searchParams.get("v") :
        (u.pathname.match(/^\/(?:shorts|live|embed)\/([\w-]{11})(?:\/|$)/) || [])[1];
    return /^[\w-]{11}$/.test(id || "") ? id : undefined;
  } catch (_) {}
}

function text(v) {
  return typeof v === "string" ? v :
    v && (v.simpleText || v.content ||
      (v.runs || []).map(function(r) {
        return r.text || "";
      }).join("")) || "";
}

async function request(url, data, config) {
  const opts = Object.assign({
    headers: HEADERS,
    timeout: 6500
  }, config);
  try {
    return (data
      ? await http.post(url, data, opts)
      : await http.get(url, opts)).data;
  } catch (e) {
    const code=Number(e.response && e.response.status);
    if (code>=400 && code<500 && code!==408)
      throw httpStop(code,e.response);
    throw fail(code ? "HTTP "+code : "网络请求失败或超时");
  }
}

function json(html, name) {
  const m = new RegExp("(?:var\\s+)?" + name + "\\s*=\\s*").exec(html);
  if (!m) return;
  return objectAt(html,m.index+m[0].length);
}
function objectAt(html,start) {
  if(html[start]!=="{")return;
  let depth = 0, quoted = false, escaped = false;
  for (let i = start; i < html.length; i++) {
    const c = html[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) {
      try {
        return JSON.parse(html.slice(start, i + 1));
      } catch (_) {
        return;
      }
    }
  }
}

// Share requests during lookups. Keep only a bounded set of short-lived results
// in memory. An invalidated or rejected request must not poison future attempts.
const recent = new Map();
function shared(key, ttlMs, run) {
  const prior = recent.get(key);
  if (prior && (prior.pending || Date.now() < prior.until)) return prior.task;
  const row = { pending: true, until: 0 };
  row.task = Promise.resolve().then(run).then(value => {
    row.pending = false;
    row.until = Date.now() + ttlMs;
    if (!ttlMs && recent.get(key) === row) recent.delete(key);
    return value;
  }, error => {
    if (recent.get(key) === row) recent.delete(key);
    throw error;
  });
  recent.set(key, row);
  while (recent.size > 40) recent.delete(recent.keys().next().value);
  return row.task;
}

// Prefer the first candidate. Start the backup only on failure or a slow
// response. Never wait for a slow sibling once a checked source is available.
function firstUsable(pair, probe, client) {
  return new Promise((resolve,reject) => {
    let done = false, started = 0, pending = 0, timer;
    const tokens = [];
    function start() {
      if (done || started >= pair.length) return;
      const item = pair[started++];
      const token = client.CancelToken && client.CancelToken.source();
      if (token) tokens.push(token);
      pending++;
      Promise.resolve().then(() => probe(item,token)).catch(err => {
        if (!done && err.cooldown) {
          done=true;
          clearTimeout(timer);
          tokens.forEach(t=>{if(t!==token)t.cancel("access-refused");});
          reject(err);
        }
        return null;
      }).then(result => {
        pending--;
        if (done) return;
        if (result) {
          done = true;
          clearTimeout(timer);
          tokens.forEach(t => { if (t !== token) t.cancel("alternate-ready"); });
          resolve(result);
        } else if (started < pair.length) {
          clearTimeout(timer);
          start();
        } else if (!pending) {
          done = true;
          resolve(null);
        }
      });
    }
    if (pair.length > 1) timer = setTimeout(start, 350);
    start();
  });
}

// MusicFree may retry each quality after an access refusal. A brief per-video
// cooldown prevents repeating the same request for every quality.
function rememberBlock(id, error) {
  const prior=restrictions.get(id);
  if (prior && prior.error===error && prior.until>Date.now()) return error;
  if (!error.cooldown) error.cooldown=3000;
  if (restrictions.size >= 24) restrictions.delete(restrictions.keys().next().value);
  restrictions.set(id, { error, until: Date.now() + (error.cooldown || 3000) });
  return error;
}

// The watch page is the canonical source of both the player response and
// current WEB configuration. Never reuse visitor data from a different video.
function webConfig(html) {
  function field(key) {
    const m = new RegExp('"' + key + '"\\s*:\\s*"([^"\\n]+)"').exec(html);
    return m && m[1];
  }
  const clientVersion = field("INNERTUBE_CLIENT_VERSION");
  if (!clientVersion) return null;
  const visitorData = field("VISITOR_DATA");
  // Keep the locale negotiated on this same page. Never assume a country.
  // Read only ordinary playback metadata, never execute page scripts.
  const keyMatch=/"INNERTUBE_CONTEXT"\s*:\s*/.exec(html);
  const context=keyMatch && objectAt(html,keyMatch.index+keyMatch[0].length);
  const current=context && context.client || {};
  const client = {clientName:"WEB",clientVersion};
  const hl=current.hl||field("HL"), gl=current.gl||field("GL");
  if(typeof hl==="string" && /^[a-z]{2,3}(-[a-z0-9]{2,8}){0,3}$/i.test(hl))client.hl=hl;
  if(typeof gl==="string" && /^[A-Z]{2}$/.test(gl))client.gl=gl;
  const stamp=/"STS"\s*:\s*"?(\d{4,6})"?(?=\s*[,}])/.exec(html);
  if (visitorData) client.visitorData = visitorData;
  return {client,key:field("INNERTUBE_API_KEY"),stamp:stamp?Number(stamp[1]):0};
}

function webRequest(method,config,body,timeout) {
  const client = config.client;
  const headers = Object.assign({},HEADERS,{
    "content-type":"application/json",
    "x-youtube-client-name":"1",
    "x-youtube-client-version":client.clientVersion
  });
  if(method==="player") {
    headers.referer=ROOT+"/watch?v="+encodeURIComponent(body.videoId);
    if(config.stamp)body=Object.assign({},body,{
      playbackContext:{contentPlaybackContext:{signatureTimestamp:config.stamp}}
    });
  }
  if (client.visitorData) headers["x-goog-visitor-id"] = client.visitorData;
  const key = config.key ? "&key="+encodeURIComponent(config.key) : "";
  return request(ROOT+"/youtubei/v1/"+method+"?prettyPrint=false"+key,
    Object.assign({},body,{context:{client}}),{headers,timeout});
}

// Downloads and playback share the app-wide quality setting. A local
// preference keeps an already working low option without changing Bilibili.
function preferLowAudio() {
  const values=typeof env!=="undefined" && env.getUserVariables ? env.getUserVariables() || {} : {};
  return /^(true|1|yes|on)$/i.test(String(values.preferLow||"").trim());
}

function allowMuxed() {
  const values = typeof env !== "undefined" && env.getUserVariables ? env.getUserVariables() || {} : {};
  return !/^(?:off|false|0|no)$/i.test(String(values.allowMuxed || "").trim());
}

function mediaURL(raw) {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol!=="https:" || !/(^|\.)googlevideo\.com$/i.test(u.hostname) ||
        u.port || u.username || u.password || u.searchParams.get("sabr")==="1") return null;
    const expiry = u.searchParams.get("expire") || (u.pathname.match(/\/expire\/(\d+)/)||[])[1];
    if (expiry && !(Number(expiry)*1000 > Date.now()+30000)) return null;
    return u;
  } catch (_) { return null; }
}

function directURL(format) {
  if (format.url) return mediaURL(format.url);
  const fields = new URL("https://invalid.local/?" + (format.signatureCipher || format.cipher || "")).searchParams;
  if (fields.get("s")) return null;
  const url = mediaURL(fields.get("url"));
  const sig = fields.get("sig") || fields.get("signature");
  if (url && sig) url.searchParams.set(fields.get("sp") || "signature",sig);
  return url;
}

// Only the three kinds below are passed to the probe. A manifest is a
// distinct stream type to MusicFree, and must never carry an audio range.
function candidates(record,quality,muxed) {
  const stream=record.streamingData || {};
  const target={low:64000,standard:128000,high:192000,super:256000}[quality] || 128000;
  const groups = {audio:[],video:[],manifest:[]};
  const seen = new Set();
  for (const f of [].concat(stream.adaptiveFormats || [],stream.formats || [])) {
    if (!f || f.drmFamilies || f.drmTrackType || f.licenseInfos) continue;
    const mime=String(f.mimeType || "");
    const audio=/^audio\//i.test(mime);
    if (!audio && !(muxed && /^video\/mp4/i.test(mime) &&
        (f.audioQuality || Number(f.audioSampleRate)>0 || /mp4a/i.test(mime)))) continue;
    const u=directURL(f);
    if (!u || /\.(?:mpd|m3u8)$/i.test(u.pathname) || seen.has(u.href)) continue;
    seen.add(u.href);
    const rate=Number(f.averageBitrate || f.bitrate)||0;
    const audioRate=audio?rate:Number(f.audioBitrate)*1000||0;
    const row={url:u.href,size:Number(f.contentLength)||undefined,kind:audio?"audio":"video",mp4:/^audio\/mp4/i.test(mime),
      audioRate, score:audio?(quality==="super" ? -rate : Math.abs(rate-target)):rate};
    groups[row.kind].push(row);
  }
  groups.audio.sort((a,b)=>Number(b.mp4)-Number(a.mp4) || a.score-b.score);
  groups.video.sort((a,b)=>a.score-b.score);
  for (const kind of ["hls","dash"]) {
    const u=mediaURL(stream[kind+"ManifestUrl"]);
    if (u && u.pathname.toLowerCase().endsWith(kind==="hls"?".m3u8":".mpd"))
      groups.manifest.push({url:u.href,kind});
  }
  // Prefer audio. Never race a much larger video against a working audio URL.
  const formats=groups.audio.slice(0,2);
  // A server can support only the small audio file. Keep the low selection
  // even when higher rates on the same container occupy both preferred slots.
  const low=groups.audio.slice().sort((a,b)=>Number(b.mp4)-Number(a.mp4) ||
    Math.abs(a.audioRate-64000)-Math.abs(b.audioRate-64000))[0];
  const other=groups.audio.find(x=>x.mp4!==groups.audio[0].mp4);
  for(const item of [low,other]) if(item && !formats.includes(item)) formats.push(item);
  return [formats,groups.video.slice(0,2),groups.manifest].filter(group=>group.length);
}

function httpStop(code, response) {
  const retry = response && response.headers && (response.headers["retry-after"]||response.headers["Retry-After"]);
  const wait = /^\d+$/.test(retry) ? Number(retry)*1000 : Date.parse(retry)-Date.now();
  return stopped("HTTP "+code, wait>0 ? wait : code===429 ? 60000 : 10000);
}

function stopped(message,ms) {
  const e=fail(message);
  e.cooldown=ms||10000;
  return e;
}

// Authentication belongs to YouTube. Keep navigation separate from media URLs.
function accessPrompt(id,code) {
  const watchUrl=ROOT+"/watch?v="+id;
  const error=stopped(code+" 请在 YouTube 官方应用或浏览器打开 "+watchUrl);
  error.code=code;
  error.watchUrl=watchUrl;
  return error;
}

// Describe why page formats could not be used, independently of the
// subsequent player response. Keep no media URLs or raw platform messages.
function pageSummary(page,muxed) {
  const s=page.streamingData||{};
  const all=[].concat(s.adaptiveFormats||[],s.formats||[]).filter(Boolean);
  const sound=all.filter(f=>/^audio\//i.test(f.mimeType||"") || (/^video\/mp4/i.test(f.mimeType||"") &&
    (f.audioQuality||Number(f.audioSampleRate)>0||/mp4a/i.test(f.mimeType))));
  const counts={};
  for(const f of sound){
    const cipher=f.signatureCipher||f.cipher||"";
    let key="不兼容";
    if(f.drmFamilies||f.drmTrackType||f.licenseInfos)key="受保护";
    else if(!muxed && /^video\//i.test(f.mimeType||""))key="视频关闭";
    else if(!f.url && /(?:^|&)s=/.test(cipher))key="需签名";
    else if(/[?&]sabr=1(?:&|$)/.test(f.url||""))key="特殊流";
    else if(!f.url && !cipher)key="缺地址";
    else if(directURL(f))key="格式不符";
    counts[key]=(counts[key]||0)+1;
  }
  const flags=Object.keys(counts).sort((a,b)=>counts[b]-counts[a]);
  if(!flags.length)return all.length?"无音轨":"无格式";
  return flags.map(k=>k+counts[k]).join(" ");
}

function reasonHint(reason) {
  if(/not available in your (country|region)|not made .{0,30}available in your country|所在.{0,8}(国家|國家|地区|地區).{0,8}(无法|無法|不可)|不在您所在.{0,6}(国家|地区)/i.test(reason))return "地区受限";
  if(/members.only|available to (channel )?members|仅限会员|會員專屬|会员专享/i.test(reason))return "仅限会员";
  if(/private video|video is private|私人影片|私享视频/i.test(reason))return "私有视频";
  if(/copyright claim|copyright grounds|版权声明|版權聲明/i.test(reason))return "版权提示";
  if(/not a bot|confirm you.re human|不是机器人|並非機器人/i.test(reason))return "需真人验证";
  return "";
}

function checkPlayer(r,id,origin) {
  mark(id,"phase","权限");
  if (!r || typeof r!=="object") throw fail("播放器响应为空");
  const status=r.playabilityStatus || {};
  const reason=String(status.reason||"");
  if (r.error && [401,403,429].includes(Number(r.error.code)))
    throw stopped("HTTP "+r.error.code,Number(r.error.code)===429?60000:10000);
  if (status.status && status.status!=="OK") {
    if (status.status==="LOGIN_REQUIRED")
      throw accessPrompt(id,/not a bot|confirm you.re human|不是机器人/i.test(reason) ?
        "VERIFICATION_REQUIRED" : "LOGIN_REQUIRED");
    if (status.status==="ERROR" && /page needs to be reloaded|try again later/i.test(reason))
      throw fail("视频页面暂时未加载完成");
    const label=["UNPLAYABLE","AGE_CHECK_REQUIRED","CONTENT_CHECK_REQUIRED","ERROR","LIVE_STREAM_OFFLINE"].includes(status.status)
      ? status.status : "PLAYBACK_RESTRICTED";
    const denial=stopped(label+" 当前视频无法播放");
    denial.playerStatus=label;
    denial.playerOrigin=origin;
    denial.hint=reasonHint(reason);
    throw denial;
  }
  if (!r.videoDetails || r.videoDetails.videoId!==id) throw stopped("视频 ID 不匹配");
  if (!status.status && !r.videoDetails) throw fail("未收到播放器状态");
  const stream=r.streamingData||{};
  mark(id,"count",[stream.adaptiveFormats,stream.formats].reduce((n,a)=>n+(Array.isArray(a)?a.length:0),0));
  mark(id,"phase","格式");
  mark(id,"ok",true);
  return r;
}

function timeLeft(end,limit) {
  const left=end-Date.now();
  if (left<150) throw fail("音源解析超时");
  return Math.min(left,limit);
}

async function readPlayer(id,end,muxed) {
  const state=entries.get(id);
  if(state)for(const key of Object.keys(state))delete state[key];
  mark(id,"phase","网页");
  const watch=ROOT+"/watch?v="+encodeURIComponent(id);
  const html=await request(watch,null,{
    timeout:timeLeft(end,3100),
    headers:Object.assign({},HEADERS,{"cache-control":"no-cache",pragma:"no-cache"})
  });
  if (typeof html!=="string") throw fail("视频页返回格式异常");
  const page=json(html,"ytInitialPlayerResponse");
  if (page) {
    checkPlayer(page,id,"网页");
    if (candidates(page,"standard",muxed).length) return page;
    mark(id,"pageSummary",pageSummary(page,muxed));
    mark(id,"pageCount",state && state.count);
  } else {
    if (/id=["']captcha-form["']/i.test(html)) throw accessPrompt(id,"VERIFICATION_REQUIRED");
    if (/consent\.youtube\.com\/save/i.test(html)) throw accessPrompt(id,"CONSENT_REQUIRED");
    if (/accounts\.google\.com\/ServiceLogin/i.test(html) && !webConfig(html))
      throw accessPrompt(id,"SIGN_IN_PAGE");
  }
  const config=webConfig(html);
  if (!config) {
    if (page) return page;
    throw fail("未读到视频页播放器信息");
  }
  mark(id,"phase","接口");
  return checkPlayer(await webRequest("player",config,{videoId:id},timeLeft(end,2100)),id,"接口");
}

// Only share in-flight page loads. A transient empty result must never
// become the source for the next attempt. This also keeps stale links out
// of native playback recovery when the server invalidates a media URL.
function player(id,end,muxed) {
  const block=restrictions.get(id);
  if (block && block.until>Date.now()) throw block.error;
  restrictions.delete(id);
  return shared("player:"+id+":"+muxed,0,async()=>{
    try {
      return await readPlayer(id,end,muxed);
    } catch (e) {
      // Imports and direct-ID searches call player without getMediaSource.
      if (e.cooldown) throw rememberBlock(id,e);
      throw e;
    }
  });
}

function mediaHeaders(id) {
  return {"user-agent":UA,referer:ROOT+"/watch?v="+id};
}

// Android strips Range from the first download request. Confirm that a
// direct candidate also advertises the same full file without that header.
// HEAD unsupported or indeterminate is weaker evidence: prefer a verified
// sibling while retaining the original streaming candidate as a last resort.
async function fullLength(f,headers,token,end,expected,id,verifiedRange) {
  if(typeof http.head!=="function") return null;
  let head;
  try {
    head=await http.head(f.url,{
      headers:Object.assign({},headers,{"Accept-Encoding":"identity"}),
      timeout:timeLeft(end,1100),cancelToken:token && token.token
    });
  } catch(e) {
    if(!e.response) return null;
    head=e.response;
  }
  f.headCode=Number(head.status)||"未知";
  mark(id,"head",f.headCode);
  if([401,403,429].includes(head.status)) {
    const err=httpStop(head.status,head);
    err.phase="HEAD";
    throw err;
  }
  // A transient HEAD failure does not invalidate a checked byte range.
  // Never infer that a complete download passed from the prefix alone.
  if(verifiedRange && [500,502,503,504].includes(head.status)) {
    return null;
  }
  if([405,501].includes(head.status)) return null;
  const h=head.headers || {};
  if(head.status!==200 || h["content-range"] ||
     (h["content-type"] && !/^(?:audio\/|video\/|application\/(?:octet-stream|mp4))/i.test(h["content-type"])))
    throw fail("完整文件不可用");
  const size=Number(h["content-length"]);
  if(!h["content-length"]) return null;
  if(!Number.isSafeInteger(size) || size<=512 || (expected && expected!==size))
    throw fail("完整文件长度不符");
  return size;
}

function audioQuality(rate) {
  return rate>=256000 ? "super" : rate>=160000 ? "high" : rate>=96000 ? "standard" : "low";
}

async function probe(f,token,id,end) {
  const manifest=f.kind==="hls" || f.kind==="dash";
  const headers=mediaHeaders(id);
  mark(id,"probing",true);
  mark(id,"phase",manifest?"清单":"分段");
  const check=await http.get(f.url,{
    headers:manifest?headers:Object.assign({},headers,{Range:"bytes=0-511","Accept-Encoding":"identity"}),
    timeout:timeLeft(end,1900),responseType:manifest?"text":"arraybuffer",
    cancelToken:token && token.token,maxContentLength:manifest?524288:65536,
    onDownloadProgress:e=>{if(token && e.loaded>(manifest?524288:65536)) token.cancel("probe-limit");}
  }).catch(err=>{
    const code=Number(err.response && err.response.status);
    if(!(http.isCancel && http.isCancel(err))) mark(id,"get",statusOf(err));
    if ([401,403,429].includes(code)) {
      const refusal=httpStop(code,err.response);
      refusal.phase=manifest?"清单":"分段";
      throw refusal;
    }
    throw fail("音源探测失败");
  });
  mark(id,"get",check.status);
  if (![200,206].includes(check.status)) throw fail("音源 HTTP "+check.status);
  if (manifest) {
    const body=String(check.data || "");
    const pattern=f.kind==="hls"?/^\s*#EXTM3U/:/^\s*(?:<\?xml[^>]+>\s*)?<MPD[\s>]/i;
    if (!pattern.test(body) || /<ContentProtection\b|#EXT-X-(?:SESSION-)?KEY:METHOD=(?!NONE)/i.test(body)) throw fail("播放清单格式无效");
  } else {
    const mime=String(check.headers && check.headers["content-type"]||"");
    const cr=check.headers && check.headers["content-range"];
    if (!check.data || !check.data.byteLength ||
        !/^(audio\/|video\/|application\/(?:octet-stream|mp4))/i.test(mime) ||
        (cr && !/^bytes 0-/i.test(cr))) throw fail("媒体内容或分段错误");
    const range=cr && /^bytes 0-(\d+)\/(\d+)$/.exec(cr);
    if (cr && (!range || Number(range[1])+1!==check.data.byteLength ||
        Number(range[2])<=Number(range[1]) || (f.size && f.size!==Number(range[2]))))
      throw fail("媒体长度不符");
    const expected=f.size || (range ? Number(range[2]) : undefined);
    mark(id,"phase","HEAD");
    const verifiedRange=check.status===206 && range && check.data.byteLength===512;
    const size=await fullLength(f,headers,token,end,expected,id,verifiedRange);
    if(!mediaURL(f.url)) throw fail("音源已过期或无效");
    if(!size) headers.Range="bytes=0-";
    return {trace:{ok:true,get:check.status,head:f.headCode},url:f.url,headers,maxAge:0,size:size||expected,fullLengthChecked:!!size,
      quality:f.audioRate>0 ? audioQuality(f.audioRate) : "low",
      audioInfo:{bitrate:f.audioRate||null,estimated:true,includesVideo:f.kind==="video"}};
  }
  return {url:f.url,headers,maxAge:0,streamOnly:true};
}

async function resolveOnce(id,quality,end,muxed) {
  const key=id+":"+muxed;
  const cached=manifests.get(key);
  if(cached && cached.until>Date.now() && mediaURL(cached.url))
    return {url:cached.url,headers:mediaHeaders(id),maxAge:0,streamOnly:true,manifestOnly:true};
  manifests.delete(key);
  const record=await player(id,end,muxed);
  const groups=candidates(record,quality,muxed);
  if(!groups.length){
    const streams=record.streamingData||{};
    const rows=[].concat(streams.formats||[],streams.adaptiveFormats||[]).filter(Boolean);
    const kind=rows.some(f=>f.drmFamilies||f.drmTrackType||f.licenseInfos)?"受保护":
      rows.some(f=>/(?:^|&)s=/.test(f.signatureCipher||f.cipher||""))?"需播放器签名":
      rows.some(f=>/[?&]sabr=1/.test(f.url||""))?"特殊流格式":
      rows.length?"无兼容格式":"无直链";
    mark(id,"format",kind);
  }
  if (!groups.length) {
    const s=record.streamingData || {};
    const formats=[].concat(s.adaptiveFormats||[],s.formats||[]);
    if (formats.some(f=>f && (f.drmFamilies || f.drmTrackType ||
        /(?:^|&)s=/.test(f.signatureCipher || f.cipher || ""))))
      throw stopped("当前格式需要授权或播放器签名");
    if (!muxed && candidates(record,quality,true).length)
      throw stopped("仅有带音轨视频，已按设置关闭视频回退");
    if(formats.some(f=>f && f.url && /[?&]expire=|\/expire\//.test(f.url) && !mediaURL(f.url)))
      throw fail("音源已过期或无效");
    throw fail("没有直接音源");
  }
  // MusicFree may ask all four qualities for a download. Reuse a
  // validated manifest only when this response had NO direct candidates.
  // Never reuse a failed probe, or hide an audio URL for another quality.
  async function choose() {
    let unconfirmed;
    for (const group of groups) {
      if(unconfirmed && ["hls","dash"].includes(group[0].kind)) return unconfirmed;
      for(let i=0;i<group.length;i+=2) {
        if(unconfirmed && end-Date.now()<450) return unconfirmed;
        timeLeft(end,1900);
        const ok=await firstUsable(group.slice(i,i+2),async(f,t)=>{
          const src=await probe(f,t,id,end);
          if(src.fullLengthChecked===false && typeof http.head==="function"){
            if(!unconfirmed) unconfirmed=src;
            return null;
          }
          return src;
        },http);
        if (ok) return ok;
      }
    }
    if(unconfirmed) return unconfirmed;
    throw fail("音源探测失败");
  }
  if(groups.some(g=>g.some(f=>f.kind==="audio" || f.kind==="video"))) return choose();
  const url=await shared("manifest:"+key,0,async()=>{
    const result=await choose();
    if(!mediaURL(result.url)) throw fail("音源已过期或无效");
    if(manifests.size>=24) manifests.delete(manifests.keys().next().value);
    manifests.set(key,{url:result.url,until:Date.now()+2000});
    return result.url;
  });
  return {url,headers:mediaHeaders(id),maxAge:0,streamOnly:true,manifestOnly:true};
}

async function getMediaSource(item,quality) {
  const ids = [item && item.id,item && item.videoId,item && item.url].map(idOf).filter(Boolean);
  if (new Set(ids).size > 1) throw fail("视频 ID 冲突，已保留原曲");
  const id = ids[0];
  if (!id) throw fail("歌曲 ID 无效");
  const muxed=allowMuxed();
  if(preferLowAudio()) quality="low";
  const prior=restrictions.get(id);
  if (prior && prior.until>Date.now()) throw prior.error;
  return shared("source:"+id+":"+quality+":"+muxed,0,async()=>{
    // MusicFree stops a single lookup at 10 s. Bound the complete operation,
    // including media probes and retry delays, inside that deadline.
    const end=Date.now()+9000;
    const delays=[0,250,650];
    for (let attempt=0;attempt<delays.length;attempt++) {
      const delay=delays[attempt];
      const remaining=end-Date.now();
      if (remaining<delay+350) break;
      if (delay) await new Promise(resolve=>setTimeout(resolve,delay));
      try {
        return await resolveOnce(id,quality,end,muxed);
      } catch (e) {
        if (e.cooldown) throw rememberBlock(id,e);
        if (attempt===delays.length-1 || end-Date.now()<1100) throw rememberBlock(id,e);
      }
    }
    throw rememberBlock(id,fail("音源解析超时"));
  });
}


function explain(e,d){
  const m=String(e && e.message || "");
  const names={
    LOGIN_REQUIRED:"需登录",VERIFICATION_REQUIRED:"需真人验证",
    CONSENT_REQUIRED:"需同意",SIGN_IN_PAGE:"登录页"
  };
  if(names[e.code])return names[e.code];
  const httpStatus=m.match(/HTTP (\d{3})/);
  if(httpStatus)return (e.phase||d.phase||"请求")+" "+httpStatus[1];
  if(/AGE_CHECK_REQUIRED/.test(m))return "年龄验证";
  if(/CONTENT_CHECK_REQUIRED/.test(m))return "内容确认";
  if(e.playerStatus){
    const status={UNPLAYABLE:"不可播",ERROR:"错误",LIVE_STREAM_OFFLINE:"直播离线",PLAYBACK_RESTRICTED:"状态异常"};
    return (e.playerOrigin||"播放")+(e.hint||status[e.playerStatus]||"受限");
  }
  if(/ID 不匹配/.test(m))return "ID 不匹配";
  if(/超时|网络/.test(m))return (d.phase||"请求")+"超时或断网";
  if(/已过期/.test(m))return "地址失效";
  if(/已按设置关闭/.test(m))return "视频回退已关";
  if(d.phase==="格式" && d.format)return d.format;
  if(/未读到|页面暂时|视频页返回/.test(m))return "网页解析失败";
  return (d.phase||"取源")+"失败";
}
// MusicFree v1.0.0 displays only one line each for title and artist.
// Show the player result and the page evidence separately when both exist.
function detail(d){
  const rows=[];
  if(d.get)rows.push("GET "+d.get);
  if(d.head)rows.push("HEAD "+d.head);
  if(!rows.length && d.probing)return "未取得媒体响应";
  if(!rows.length && d.ok)return (Number.isInteger(d.count)?d.count+" 个格式 · ":"")+"未请求媒体";
  return rows.join(" · ");
}
async function inspect(n,q) {
  const id=samples[n-1];
  function row(status,details) {
    const label=n+" "+status;
    const desc=details||"无媒体记录";
    return {id,title:label,artist:label,album:desc};
  }
  if(Date.now()<blockedUntil)return row("限流，已暂停","稍后重试");
  const prior=restrictions.get(id);
  if(!prior || prior.until<=Date.now())entries.set(id,{});
  const d=entries.get(id)||{};
  try{
    const src=await getMediaSource({id},q);
    const kind=src.streamOnly?"":src.audioInfo.includesVideo?"视频":"音频";
    const hint=src.streamOnly?"仅清单通过":src.fullLengthChecked?"预检通过":"仅分段";
    return row(hint+(kind?" · "+kind:""),detail(src.trace||d)||(src.streamOnly?"清单可用":"未记录媒体状态"));
  }catch(e){
    rateLimit(e);
    const result=row(explain(e,d),detail(d));
    if(d.pageSummary && !d.probing){
      result.artist=n+" 网页 "+d.pageSummary;
      result.album=d.pageCount+" 格式";
    }
    return result;
  }
}
let running=null;
async function search(query,page,type) {
  const empty={isEnd:true,data:[]};
  const term=String(query||"").replace(/\s+/g,"").toLowerCase();
  if(term==="yt0" && !(page>1) && (!type||type==="music")){
    return {isEnd:true,data:[{id:"check-only",title:"YTcheck 1.2.0 已加载",artist:"已加载 1.2.0",album:"搜索 yt14 对照"}]};
  }
  const match=/^yt(all|14|25|36|[1-6])(low)?$/i.exec(term);
  if(!match || page>1 || (type && type!=="music"))return empty;
  const nums=match[1].toLowerCase()==="all"?"142536":match[1];
  const q=match[2]?"low":"standard";
  while(running)await running.catch(()=>{});
  const task=(async()=>{
    const data=[];
    for(const n of nums) {
      if(data.length && Date.now()>=blockedUntil)await new Promise(r=>setTimeout(r,700));
      try {data.push(await inspect(Number(n),q));}
      catch(_){
        data.push({id:samples[Number(n)-1],title:n+" 检查异常",artist:n+" 检查异常",album:"未得到结果"});
      }
    }
    data.sort((a,b)=>samples.indexOf(a.id)-samples.indexOf(b.id));
    return {isEnd:true,data};
  })();
  running=task;
  try{return await task;}finally{if(running===task)running=null;}
}
module.exports={
  platform:"YTcheck",author:"Johnson Hu",version:"1.2.0",appVersion:">=1.0.0",
  description:"搜索 yt14 对照第 1、4 条，ytall 检查六条，yt0 本地自检。结果仅表示预检，点击按应用音质重新取源。",
  cacheControl:"no-store",primaryKey:["id"],supportedSearchType:["music"],
  userVariables:[{key:"allowMuxed",name:"含音轨 MP4 回退",hint:"默认开启，填 false 关闭，视频会增加流量"}],
  search,
  async getMediaSource(item,quality){
    if(!item||!samples.includes(item.id)||Date.now()<blockedUntil)return null;
    try{
      const answer=Object.assign({},await getMediaSource({id:item.id},quality));
      delete answer.trace;
      return answer;
    }
    catch(e){rateLimit(e);throw e;}
  }
};
