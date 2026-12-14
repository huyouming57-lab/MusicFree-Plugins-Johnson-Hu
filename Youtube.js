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
const searches = new Map();
const restrictions = new Map();

function fail(message) {
  return new Error("YouTube：" + message);
}

function idOf(value) {
  value = String(value || "").trim();
  if (/^[\w-]{11}$/.test(value)) return value;
  try {
    const u = new URL(value), host = u.hostname.toLowerCase();
    if (!/^(?:(?:www\.|m\.|music\.)?youtube\.com|youtu\.be)$/.test(host)) return;
    const id = host === "youtu.be"
      ? u.pathname.slice(1).split("/")[0]
      : u.searchParams.get("v") ||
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
      throw stopped("HTTP "+code,code===429?60000:10000);
    throw fail(code ? "HTTP "+code : "网络请求失败或超时");
  }
}

function json(html, name) {
  const m = new RegExp("(?:var\\s+)?" + name + "\\s*=\\s*").exec(html);
  if (!m) return;
  const start = m.index + m[0].length;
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
  const client = {clientName:"WEB",clientVersion,hl:"en",gl:"US"};
  if (visitorData) client.visitorData = visitorData;
  return {client,key:field("INNERTUBE_API_KEY")};
}

function webRequest(method,config,body,timeout) {
  const client = config.client;
  const headers = Object.assign({},HEADERS,{
    "content-type":"application/json",
    "x-youtube-client-name":"1",
    "x-youtube-client-version":client.clientVersion
  });
  if (client.visitorData) headers["x-goog-visitor-id"] = client.visitorData;
  const key = config.key ? "&key="+encodeURIComponent(config.key) : "";
  return request(ROOT+"/youtubei/v1/"+method+"?prettyPrint=false"+key,
    Object.assign({},body,{context:{client}}),{headers,timeout});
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
    const rate=Number(f.bitrate)||0;
    const row={url:u.href,kind:audio?"audio":"video",mp4:/^audio\/mp4/i.test(mime),
      score:audio?Math.abs(rate-target):rate};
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
  const other=groups.audio.find(x=>x.mp4!==groups.audio[0].mp4 && !formats.includes(x));
  if (other) formats.push(other);
  return [formats,groups.video.slice(0,2),groups.manifest].filter(group=>group.length);
}

function stopped(message,ms) {
  const e=fail(message);
  e.cooldown=ms||10000;
  return e;
}

function checkPlayer(r,id) {
  if (!r || typeof r!=="object") throw fail("播放器响应为空");
  const status=r.playabilityStatus || {};
  const reason=String(status.reason||"");
  if (r.error && [401,403,429].includes(Number(r.error.code)))
    throw stopped("HTTP "+r.error.code,Number(r.error.code)===429?60000:10000);
  if (status.status && status.status!=="OK") {
    if (status.status==="ERROR" && /page needs to be reloaded|try again later/i.test(reason))
      throw fail("视频页面暂时未加载完成");
    throw stopped(status.status+" "+(reason||"当前视频无法播放"));
  }
  if (r.videoDetails && r.videoDetails.videoId!==id) throw stopped("视频 ID 不匹配");
  if (!status.status && !r.videoDetails) throw fail("未收到播放器状态");
  return r;
}

function timeLeft(end,limit) {
  const left=end-Date.now();
  if (left<150) throw fail("音源解析超时");
  return Math.min(left,limit);
}

async function readPlayer(id,end,muxed) {
  const watch=ROOT+"/watch?v="+encodeURIComponent(id);
  const html=await request(watch,null,{
    timeout:timeLeft(end,3100),
    headers:Object.assign({},HEADERS,{"cache-control":"no-cache",pragma:"no-cache"})
  });
  if (typeof html!=="string") throw fail("视频页返回格式异常");
  const page=json(html,"ytInitialPlayerResponse");
  if (page) {
    checkPlayer(page,id);
    if (candidates(page,"standard",muxed).length) return page;
  } else if (/accounts\.google\.com\/ServiceLogin|consent\.youtube\.com\/save|id="captcha-form"/i.test(html)) {
    throw stopped("LOGIN_REQUIRED 需要在 YouTube 完成登录或确认");
  }
  const config=webConfig(html);
  if (!config) {
    if (page) return page;
    throw fail("未读到视频页播放器信息");
  }
  return checkPlayer(await webRequest("player",config,{videoId:id},timeLeft(end,2100)),id);
}

// Only share in-flight page loads. A transient empty result must never
// become the source for the next attempt. This also keeps stale links out
// of native playback recovery when the server invalidates a media URL.
function player(id,end,muxed) {
  const block=restrictions.get(id);
  if (block && block.until>Date.now()) throw block.error;
  restrictions.delete(id);
  return shared("player:"+id+":"+muxed,0,()=>readPlayer(id,end,muxed));
}

function mediaHeaders(id) {
  return {"user-agent":UA,referer:ROOT+"/watch?v="+id};
}

async function probe(f,token,id,end) {
  const manifest=f.kind==="hls" || f.kind==="dash";
  const headers=mediaHeaders(id);
  const check=await http.get(f.url,{
    headers:manifest?headers:Object.assign({},headers,{Range:"bytes=0-511","Accept-Encoding":"identity"}),
    timeout:timeLeft(end,1900),responseType:manifest?"text":"arraybuffer",
    cancelToken:token && token.token,maxContentLength:manifest?524288:65536,
    onDownloadProgress:e=>{if(token && e.loaded>(manifest?524288:65536)) token.cancel("probe-limit");}
  }).catch(err=>{
    const code=Number(err.response && err.response.status);
    if ([401,403,429].includes(code))
      throw stopped("音源 HTTP "+code,code===429?60000:10000);
    throw err;
  });
  if (![200,206].includes(check.status)) throw fail("音源 HTTP "+check.status);
  if (manifest) {
    const body=String(check.data || "");
    const pattern=f.kind==="hls"?/^\s*#EXTM3U/:/^\s*(?:<\?xml[^>]+>\s*)?<MPD[\s>]/i;
    if (!pattern.test(body)) throw fail("播放清单格式无效");
  } else {
    const mime=String(check.headers && check.headers["content-type"]||"");
    const cr=check.headers && check.headers["content-range"];
    if (!check.data || !check.data.byteLength ||
        !/^(audio\/|video\/|application\/(?:octet-stream|mp4))/i.test(mime) ||
        (cr && !/^bytes 0-/i.test(cr))) throw fail("媒体内容或分段错误");
    headers.Range="bytes=0-";
  }
  return {url:f.url,headers,maxAge:0};
}

async function resolveOnce(id,quality,end,muxed) {
  const record=await player(id,end,muxed);
  const groups=candidates(record,quality,muxed);
  if (!groups.length) {
    const s=record.streamingData || {};
    const formats=[].concat(s.adaptiveFormats||[],s.formats||[]);
    if (formats.some(f=>f && (f.drmFamilies || f.drmTrackType ||
        /(?:^|&)s=/.test(f.signatureCipher || f.cipher || ""))))
      throw stopped("当前格式需要授权或播放器签名");
    if (!muxed && candidates(record,quality,true).length)
      throw stopped("仅有带音轨视频，已按设置关闭视频回退");
    throw fail("没有直接音源");
  }
  for (const group of groups) {
    for(let i=0;i<group.length;i+=2) {
      timeLeft(end,1900);
      const ok=await firstUsable(group.slice(i,i+2),(f,t)=>probe(f,t,id,end),http);
      if (ok) return ok;
    }
  }
  throw fail("音源暂时不可用");
}

async function getMediaSource(item,quality) {
  const id = idOf(item && item.id) || idOf(item && item.videoId) || idOf(item && item.url);
  if (!id) throw fail("歌曲 ID 无效");
  const muxed=allowMuxed();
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


async function importMusicItem(value) {
  const id = idOf(value);
  if (!id) throw fail("请输入 YouTube 视频链接或 ID");
  const r = await player(id,Date.now()+9000,allowMuxed()), v = r.videoDetails;
  if (!v) throw fail("没有取得视频信息");
  const t = v.thumbnail && v.thumbnail.thumbnails || [];
  return {
    id: id,
    title: v.title,
    artist: v.author,
    duration: Number(v.lengthSeconds) || undefined,
    artwork: t.length ? t[t.length - 1].url : undefined
  };
}

function parseSearch(root) {
  const data = [], seen = new Set();
  let next;

  function add(id, title, artist, artwork, time) {
    const duration = String(time || "").split(":").reduce(function(n, s) {
      return n * 60 + Number(s);
    }, 0);
    if (!/^[\w-]{11}$/.test(id || "") || seen.has(id) || !duration) return;
    seen.add(id);
    data.push({
      id: id,
      title: text(title),
      artist: text(artist),
      artwork: artwork,
      duration: duration
    });
  }

  function visit(n) {
    if (!n || typeof n !== "object" || n.adSlotRenderer ||
        n.promotedVideoRenderer || n.promotedSparklesWebRenderer) return;

    const v = n.videoRenderer || n.compactVideoRenderer;
    const l = n.lockupViewModel;

    if (v) {
      const t = v.thumbnail && v.thumbnail.thumbnails || [];
      add(
        v.videoId, v.title, v.ownerText || v.longBylineText,
        t.length ? t[t.length - 1].url : undefined, text(v.lengthText)
      );
      return;
    }

    if (l && l.contentType === "LOCKUP_CONTENT_TYPE_VIDEO") {
      const m = l.metadata && l.metadata.lockupMetadataViewModel || {};
      const rows = m.metadata && m.metadata.contentMetadataViewModel &&
        m.metadata.contentMetadataViewModel.metadataRows || [];
      const t = l.contentImage && l.contentImage.thumbnailViewModel;
      const pics = t && t.image && t.image.sources || [];
      const parts = rows[0] && rows[0].metadataParts || [];
      const time = (
        JSON.stringify(t || {}).match(/"text":"((?:\d+:){1,2}\d{2})"/) || []
      )[1];
      add(
        l.contentId, m.title, parts[0] && parts[0].text,
        pics.length ? pics[pics.length - 1].url : undefined, time
      );
      return;
    }

    const c = n.continuationItemRenderer;
    if (c && c.continuationEndpoint &&
        c.continuationEndpoint.continuationCommand) {
      next = c.continuationEndpoint.continuationCommand.token;
    }
    Object.keys(n).forEach(function(k) {
      visit(n[k]);
    });
  }

  const primary = root.contents && root.contents.twoColumnSearchResultsRenderer;
  visit(primary && primary.primaryContents || root);
  return { data: data, next: next };
}

async function search(query, page, type) {
  if (type && type !== "music") return { isEnd: true, data: [] };
  query = String(query || "").trim();
  page = Math.max(1, Math.floor(Number(page) || 1));
  if (!query || page > 10) return { isEnd: true, data: [] };

  if (idOf(query) && (/^https?:\/\//i.test(query) || /[0-9_-]/.test(query))) {
    return { isEnd: true, data: [await importMusicItem(query)] };
  }

  let s = searches.get(query);
  if (!s || s.until < Date.now()) {
    if (searches.size >= 5) searches.delete(searches.keys().next().value);
    s = { pages: [], until: Date.now() + 120000 };
    searches.set(query, s);
  }

  for (let p = 1; p <= page; p++) {
    if (s.pages[p]) continue;
    const previous = p>1 && s.pages[p-1];
    if (p>1 && (!previous || !previous.next)) return { isEnd:true,data:[] };
    s.pages[p] = await shared("page:"+JSON.stringify([query,p]),0,async () => {
      let result;

      if (p === 1) {
        const html = await request(
          ROOT + "/results?search_query=" + encodeURIComponent(query)
        );
        if (typeof html !== "string") throw fail("搜索页面异常");

        s.config = webConfig(html);
        result = json(html, "ytInitialData");
        if (!result) throw fail("没有读取到搜索结果，可能需要网站访问验证");
      } else {
        const token = previous.next;
        if (!s.config) throw fail("未取得搜索分页参数，请重新搜索");
        result = await webRequest("search",s.config,{continuation:token},6500);
      }
      const parsed = parseSearch(result);
      parsed.data = ordered(query,parsed.data);
      return parsed;
    });
  }

  return {
    isEnd: page>=10 || !s.pages[page].next,
    data: s.pages[page].data.map(x=>Object.assign({},x))
  };
}

// Keep upstream order for ties. Never substitute one video for another on playback.
function fold(s) {
  s = String(s || "");
  return (s.normalize ? s.normalize("NFKC") : s).toLowerCase()
    .replace(/[\s\-‐–—_.:·・"'!?,，。！？、【】「」『』《》()（）[\]\/|]+/g, "");
}
function variants(s) {
  return [/\blive\b|现场|現場|ライブ/i, /\bcover\b|翻唱|カバー/i,
    /remix|混音/i, /karaoke|instrumental|伴奏|off vocal/i,
    /slowed|降速/i, /sped up|加速/i, /reaction|解说|教程|解析|教学/i,
    /合集|playlist|完整版专辑|串烧|full album/i].map(r => r.test(s));
}
function ordered(query, items) {
  const tokens = query.split(/[\s/|]+/).map(fold).filter(Boolean);
  const target = fold(query), requested = variants(query);
  function score(x) {
    const title = fold(x.title), artist = fold(x.artist);
    const all = title + artist;
    const versions = variants(x.title);
    let s = tokens.filter(t => all.includes(t)).length * 90 / Math.max(1,tokens.length);
    if ([title, fold(x.alias), artist + title, all].includes(target)) s += 42;
    else if (title.includes(target)) s += 20;
    if (/官方|official| - topic$|公式|正版/i.test(x.artist + " " + x.title)) s += 12;
    if (x.duration > 60 && x.duration < 540) s += 6;
    if (x.duration > 1200 && !requested[7]) s -= 22;
    requested.forEach((v,i) => { if (v !== versions[i]) s -= v ? 60 : 46; });
    return s;
  }
  const seen = new Set();
  return items.filter(x => x.id && x.title && !seen.has(x.id) && seen.add(x.id))
    .map((x,i) => ({x,i,s:score(x)})).sort((a,b) => b.s-a.s || a.i-b.i).map(r=>r.x);
}

const autoLyric = (function(){
"use strict";

const ax = require("axios");
const axios = ax.default || ax;
const ROOT = "https://lrclib.net";

const headers = {
  "user-agent":
    "JohnsonHu-MusicFree-LRCLIB/2.1.0 " +
    "(https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu)",
  accept: "application/json",
  "Lrclib-Client":
    "JohnsonHu-MusicFree-LRCLIB/2.1.0 " +
    "(https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu)",
};

function parseLrc(value, offset) {
  if (typeof value !== "string" || value.length > 250000) {
    return {
      valid: false,
      text: "",
      lines: 0,
      last: 0,
    };
  }

  const metadata = [];
  const entries = [];
  let index = 0;

  value
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .forEach(function (line) {
      const pattern =
        /\[(\d{1,3}):([0-5]\d)(?:[.:](\d{1,3}))?\]/g;

      const times = [];
      let match;

      while ((match = pattern.exec(line))) {
        times.push(
          Number(match[1]) * 60000 +
          Number(match[2]) * 1000 +
          Number((match[3] || "").padEnd(3, "0"))
        );
      }

      if (times.length) {
        const text = line.replace(pattern, "").trim();

        times.forEach(function (time) {
          entries.push({
            time: Math.max(0, time + (offset || 0)),
            text: text,
            index: index++,
          });
        });
      } else if (
        /^\[(?:ar|ti|al|by|offset|length|re|ve):[^\]]*\]\s*$/i.test(
          line.trim()
        )
      ) {
        metadata.push(line.trim());
      }
    });

  entries.sort(function (a, b) {
    return a.time - b.time || a.index - b.index;
  });

  const meaningful = entries.filter(function (entry) {
    return entry.text.length > 0;
  });

  const valid =
    meaningful.length >= 2 &&
    new Set(
      meaningful.map(function (entry) {
        return entry.time;
      })
    ).size >= 2;

  const seen = new Set();

  const lines = entries.filter(function (entry) {
    const id = entry.time + "|" + entry.text;

    if (seen.has(id)) return false;

    seen.add(id);
    return true;
  }).map(function (entry) {
    const ticks = Math.round(entry.time / 10);

    return (
      "[" +
      String(Math.floor(ticks / 6000)).padStart(2, "0") +
      ":" +
      String(Math.floor(ticks % 6000 / 100)).padStart(2, "0") +
      "." +
      String(ticks % 100).padStart(2, "0") +
      "]" +
      entry.text
    );
  });

  return {
    valid: valid,
    text: metadata.concat(lines).join("\n"),
    lines: meaningful.length,
    last: meaningful.length
      ? meaningful[meaningful.length - 1].time / 1000
      : 0,
  };
}

// Video uploader names are not reliable artist credits. Use the actual track
// length, reject ambiguous artists and leave conflicting editions to manual search.
async function autoLyric(item) {
  const opts = typeof env !== "undefined" && env.getUserVariables ? env.getUserVariables() || {} : {};
  if (/^(false|0|off)$/i.test(opts.autoLyric || "")) return null;
  const title = String(item.title || ""), length = Number(item.duration);
  if (!title || !(length > 0)) return null;
  const credit = String(item.artist || "").replace(/\s*-\s*Topic$/i, "");
  const cleanTitle = title.replace(/【[^】]*】/g," ")
    .replace(/[(（\[][^)）\]]*(?:official|video|lyrics?|MV|字幕|高清|音质)[^)）\]]*[)）\]]/gi," ")
    .replace(/\b(?:official|music video|lyrics?|audio|MV|HD|4K)\b/gi," ").trim();
  const parts = cleanTitle.split(/\s+[-–—|]\s+/);
  const quote = cleanTitle.match(/[《「『]([^》」』]+)[》」』]/);
  const basic = cleanTitle.replace(/[(（][^()（）]*[)）]/g," ").trim();
  const names = [item.alias, quote && quote[1], parts[1], basic, parts[0], cleanTitle]
    .filter((x,i,a)=>x && x.length <= 110 && a.indexOf(x)===i);
  const tags = Array.isArray(item.tags) ? item.tags : [];
  const hint = tags.find(t => fold(t).length >= 3 && fold(basic).includes(fold(t)));
  if (hint && !names.includes(hint)) names.splice(1,0,hint);
  const artists = [credit, parts[0], parts[1]].map(fold).filter(Boolean);
  const flags = variants(title);
  for (const name of names.slice(0,3)) {
    const res = await axios.get(ROOT + "/api/search", {
      params:{track_name:name}, headers, timeout:3000
    });
    if (!Array.isArray(res.data)) throw new Error("LRCLIB 响应无效");
    const hits = [];
    for (const rec of res.data) {
      if (!rec || rec.instrumental || fold(rec.trackName)!==fold(name)) continue;
      const diff = Math.abs(Number(rec.duration)-length);
      const artist = fold(rec.artistName);
      const known = !!artist && (artists.includes(artist) || (artist.length > 2 && fold(title).includes(artist)));
      if (!(diff <= (known ? 3 : 1)) || !artist) continue;
      const edition = variants(rec.trackName + " " + (rec.albumName || ""));
      if (flags.some((v,i)=>i<6 && v!==edition[i])) continue;
      const lrc = parseLrc(rec.syncedLyrics, Math.max(-60000,Math.min(60000, Number(opts.offsetMs)||0)));
      if (lrc.valid && lrc.last <= length + 2) hits.push({artist,known,diff,lrc});
    }
    hits.sort((a,b)=>Number(b.known)-Number(a.known)||a.diff-b.diff||b.lrc.lines-a.lrc.lines);
    if (hits.length && (hits[0].known || new Set(hits.map(h=>h.artist)).size===1))
      return {rawLrc:hits[0].lrc.text};
  }
  return null;
}

return autoLyric;
})();

module.exports = {
  userVariables: [
    {key:"allowMuxed",name:"无纯音频时使用带声音的 MP4",hint:"默认开启，可能增加流量或下载视频，填写 false 关闭"},
    {key:"autoLyric",name:"自动向 LRCLIB 查询歌词",hint:"默认开启，填 false 关闭插件查询"},
    {key:"offsetMs",name:"歌词延后毫秒数",hint:"例如 500 或 -500"}
  ],
  getLyric: autoLyric,
  platform: "Youtube",
  author: "Johnson Hu",
  version: "3.1.3",
  srcUrl: "https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/Youtube.js",
  appVersion: ">=1.0.0",
  cacheControl: "no-store",
  primaryKey: ["id"],
  supportedSearchType: ["music"],
  search: search,
  getMediaSource: getMediaSource,
  importMusicItem: importMusicItem
};
