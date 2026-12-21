// Generated with node tools/build-doctor.cjs. Edit tools/doctor-core.js.
"use strict";
function loadB(module,require,env){
"use strict";

const ax = require("axios");
const axios = ax.default || ax;
const CryptoJS = require("crypto-js");
const he = require("he");
const dayjs = require("dayjs");

const API = "https://api.bilibili.com";
const SIZE = 20;

const headers = {
  "user-agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) " +
    "AppleWebKit/537.36 (KHTML, like Gecko) " +
    "Chrome/142.0.0.0 Safari/537.36",
  accept: "application/json, text/plain, */*",
  referer: "https://www.bilibili.com/",
};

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
  return new Promise(resolve => {
    let done = false, started = 0, pending = 0, timer;
    const tokens = [];
    function start() {
      if (done || started >= pair.length) return;
      const item = pair[started++];
      const token = client.CancelToken && client.CancelToken.source();
      if (token) tokens.push(token);
      pending++;
      Promise.resolve().then(() => probe(item,token)).catch(() => null).then(result => {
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

let visitor;
let visitorUntil = 0;
let keys;
let keysUntil = 0;

// Stay inside MusicFree's 10 s getMediaSource deadline, including retries.
function remaining(end, cap) {
  if (!end) return cap;
  const ms = end - Date.now();
  if (ms < 120) throw new Error("Bilibili：获取音源超时");
  return Math.min(ms, cap);
}

async function get(path, params, extra, end) {
  const response = await axios.get(API + path, {
    params: params,
    headers: Object.assign({}, headers, extra || {}),
    timeout: remaining(end, 5500),
  });

  let value = response.data;

  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch (error) {
      throw new Error(
        "Bilibili：接口返回网页或验证页面，请稍后重试"
      );
    }
  }

  if (!value || typeof value !== "object") {
    throw new Error("Bilibili：接口响应异常");
  }

  return value;
}

function data(value, operation) {
  if ([-101,-352,-403,-412, -10403].includes(value.code) || (value.data && value.data.v_voucher)) {
    const err=new Error("Bilibili：" + operation+"受限或要求验证");
    err.cooldown=10000;
    throw err;
  }
  if (value.code !== 0 || value.data == null) {
    throw new Error(
      "Bilibili " + operation + "：" +
      (value.message || "返回异常") +
      " (" + value.code + ")"
    );
  }

  return value.data;
}

async function cookie(end) {
  if (visitor && Date.now() < visitorUntil) {
    return visitor;
  }

  const result = data(
    await get("/x/frontend/finger/spi",undefined,undefined,end),
    "访客信息"
  );

  if (!result.b_3 || !result.b_4) {
    throw new Error("Bilibili：访客信息不完整");
  }

  visitor =
    "buvid3=" + result.b_3 +
    "; buvid4=" + result.b_4;

  visitorUntil = Date.now() + 3600000;

  return visitor;
}

const MIXIN = [
  46,47,18,2,53,8,23,32,15,50,10,31,58,3,45,35,
  27,43,5,49,33,9,42,19,29,28,14,39,12,38,41,13,
  37,48,7,16,24,55,40,61,26,17,0,1,60,51,30,4,
  22,25,54,21,56,59,6,63,57,62,11,36,20,34,44,52,
];

async function sign(params, end) {
  if (!keys || Date.now() >= keysUntil) {
    const nav = await shared("nav",0,()=>get("/x/web-interface/nav",undefined,undefined,end));
    const images = nav.data && nav.data.wbi_img;

    if (!images || !images.img_url || !images.sub_url) {
      throw new Error("Bilibili：无法获取签名信息");
    }

    function extract(url) {
      return url.slice(
        url.lastIndexOf("/") + 1,
        url.lastIndexOf(".")
      );
    }

    const joined =
      extract(images.img_url) +
      extract(images.sub_url);

    keys = MIXIN.map(function (index) {
      return joined.charAt(index);
    }).join("").slice(0, 32);

    keysUntil = Date.now() + 3600000;
  }

  const result = Object.assign({}, params, {
    wts: Math.floor(Date.now() / 1000),
  });

  Object.keys(result).forEach(function (key) {
    if (result[key] == null) {
      delete result[key];
    } else {
      result[key] = String(result[key]).replace(/[!'()*]/g, "");
    }
  });

  const query = Object.keys(result).sort().map(function (key) {
    return (
      encodeURIComponent(key) +
      "=" +
      encodeURIComponent(result[key])
    );
  }).join("&");

  result.w_rid = CryptoJS.MD5(query + keys).toString();

  return result;
}

function searchResult(response) {
  const result = data(response, "搜索");

  if (!Array.isArray(result.result)) {
    throw new Error(
      "Bilibili：搜索未返回列表，不能视为没有结果"
    );
  }

  return result;
}

async function searchBase(keyword, page, type, deadline) {
  const searchHeaders = {
    origin: "https://search.bilibili.com",
    referer: "https://search.bilibili.com/",
  };

  const end = deadline || Date.now()+7500;

  const params = {
    keyword: keyword,
    search_type: type,
    page: page,
    page_size: SIZE,
    order: "totalrank",
    platform: "pc",
    web_location: 1430654,
  };

  // Establish one visitor per session. Some networks refuse the first
  // public search without this cookie. Concurrent lookups share the setup.
  const visitorCookie=await shared("visitor",0,()=>cookie(end)).catch(e=>{
    if(e.cooldown || accessError(e.response && e.response.status))throw e;
    return "";
  });
  if(visitorCookie)searchHeaders.cookie=visitorCookie;
  try {
    return searchResult(await get("/x/web-interface/search/type", params, searchHeaders, end));
  } catch (err) {
    if (err.cooldown || (err.response && [401,403,412,429].includes(err.response.status))) throw err;
    if (/接口要求验证|\(-412\)|\(-352\)/.test(err.message)) throw err;
  }
  const signed = await sign(params,end);
  const response = await get("/x/web-interface/wbi/search/type",signed,searchHeaders,end);
  if (response.code===-403) keysUntil=0;
  return searchResult(response);
}

function https(value) {
  return typeof value === "string" && value.startsWith("//")
    ? "https:" + value
    : typeof value === "string" ? value.replace(/^http:/i,"https:") : value;
}

function duration(value) {
  if (typeof value === "number") return value;

  return typeof value === "string"
    ? value.split(":").reduce(function (total, part) {
        return total * 60 + Number(part);
      }, 0)
    : 0;
}

function media(raw) {
  const title = he.decode(
    String(raw.title || "").replace(/<[^>]*>/g, "")
  );

  return {
    id: raw.cid || raw.bvid || raw.aid,
    aid: raw.aid,
    bvid: raw.bvid,
    cid: raw.cid,
    title: title,
    artist: raw.author || raw.owner && raw.owner.name,
    alias: (title.match(/《(.+?)》/) || [])[1],
    album: raw.bvid || raw.aid,
    artwork: https(raw.pic),
    duration: duration(raw.duration || raw.length),
    tags: typeof raw.tag === "string"
      ? raw.tag.split(",")
      : undefined,
    date: raw.pubdate || raw.created
      ? dayjs.unix(raw.pubdate || raw.created).format("YYYY-MM-DD")
      : undefined,
  };
}

// Keep only recording keys from earlier pages of this short search session.
const searchPages = new Map();
function rankedPage(keyword,type,page,items) {
  const key=JSON.stringify([type || "music",keyword.toLowerCase()]);
  let session=searchPages.get(key);
  if(!session || session.until<Date.now()) {
    if(searchPages.size>=10) searchPages.delete(searchPages.keys().next().value);
    session={until:Date.now()+60000,pages:new Map()};
    searchPages.set(key,session);
  }
  const prior=new Set();
  for(const [n,ids] of session.pages)if(n<page)for(const id of ids)prior.add(id);
  if(page<=20)session.pages.set(page,items.map(x=>String(x.id)));
  // Return fresh objects, including arrays. Earlier pages may have arrived
  // since the initial sort, so apply cross-page deduplication on every read.
  return items.filter(x=>!prior.has(String(x.id))).map(x=>{
    const row=Object.assign({},x);
    if(x.tags)row.tags=x.tags.slice();
    return row;
  });
}

async function search(keyword, page, type) {
  keyword = String(keyword || "").trim();
  page = Math.max(1, Math.floor(Number(page) || 1));

  if (!keyword) {
    return { isEnd: true, data: [] };
  }

  if (type && !["music", "album", "artist"].includes(type)) {
    return { isEnd: true, data: [] };
  }

  if ((!type || type === "music") && /^(?:https?:\/\/(?:www\.|m\.)?bilibili\.com\/video\/)?(?:BV[a-zA-Z0-9]{10}|av\d+)(?:[/?#]|$)/i.test(keyword))
    return {isEnd:true, data:page===1 ? [await importMusicItem(keyword)] : []};
  const artist = type === "artist";

  keyword=searchText(keyword);
  const kind = artist ? "bili_user" : "video";
  const result = await shared(JSON.stringify([kind,keyword.toLowerCase(),page]),60000,
    async ()=>{
      const raw=await searchBase(keyword,page,kind);
      const rows=raw.result.filter(x=>x && typeof x === "object");
      return {numPages:raw.numPages,numResults:raw.numResults,count:rows.length,
        items:artist?rows:ordered(keyword,rows.map(media))};
    });

  const items = result.items;
  const count = Number(result.numPages);
  const total = Number(result.numResults);

  const isEnd = Number.isFinite(count)
    ? page >= count
    : Number.isFinite(total)
      ? page * SIZE >= total
      : result.count < SIZE;

  return {
    isEnd: isEnd,
    data: artist
      ? items.map(function (raw) {
          return {
            id: raw.mid,
            name: raw.uname,
            fans: raw.fans,
            description: raw.usign,
            avatar: https(raw.upic),
            worksNum: raw.videos,
          };
        })
      : rankedPage(keyword,type,page,items),
  };
}

// A numeric id on a historical album track may be a cid, not an aid.
function videoParams(item) {
  const id = String(item.id || "");
  const bv = item.bvid || (/^BV[a-z0-9]{10}$/i.test(id) && id);
  if (bv) {
    if (!/^BV[a-z0-9]{10}$/i.test(bv) || (/^BV/i.test(id) && id !== bv))
      throw new Error("Bilibili：视频编号无效或冲突");
    return { bvid: "BV" + bv.slice(2) };
  }
  if (item.aid && /^av\d+$/i.test(id) && id.slice(2)!==String(item.aid))
    throw new Error("Bilibili：AV 编号冲突");
  const av = item.aid || (/^av\d+$/i.test(id) && id.slice(2));
  if (av && /^[1-9]\d*$/.test(av)) return { aid: av };
  throw new Error("Bilibili：缺少明确的 BV 或 AV 编号，保留原曲等待手动确认");
}

const importedPart=new Map();
async function partId(item, end) {
  const id = String(item.id || "");
  if(item.page!=null && item.p!=null && Number(item.page)!==Number(item.p))
    throw new Error("Bilibili：分 P 页码冲突");
  if (item.cid != null && item.cid !== "") {
    if (!/^[1-9]\d*$/.test(item.cid) ||
        (/^\d+$/.test(id) && id!==String(item.aid) && id!==String(item.cid)))
      throw new Error("Bilibili：分 P 编号无效或冲突");
    if(item.page!=null || item.p!=null) {
      const n=Number(item.page!=null?item.page:item.p);
      const part=(await pages(item,end))[n-1];
      if(!part || String(part.cid)!==String(item.cid)) throw new Error("Bilibili：分 P 编号冲突");
    }
    return item.cid;
  }
  if(item.page==null && item.p==null && id===item.bvid){
    const hint=importedPart.get(id);
    if(hint && hint.until>Date.now())return hint.cid;
    importedPart.delete(id);
  }
  const list = await pages(item, end);
  if (/^\d+$/.test(id) && id !== String(item.aid)) {
    const found = list.find(part => String(part.cid) === id);
    if (!found) throw new Error("Bilibili：历史分 P 已失效");
    return found.cid;
  }
  const page = Number(item.page!=null?item.page:item.p!=null?item.p:1);
  const part = list[page - 1];
  if (!part || !part.cid) throw new Error("Bilibili：没有对应分 P");
  return part.cid;
}

function pages(item, end) {
  const params=videoParams(item);
  return shared("pages:"+JSON.stringify(params),180000,async () => {
    const result = data(
      await get("/x/player/pagelist", params, undefined, end),
      "视频分P"
    );

    if (!Array.isArray(result) || !result.length) {
      throw new Error("Bilibili：视频分P不可用");
    }

    return result;
  });
}

function audioUrls(item) {
  return [item.baseUrl, item.base_url]
    .concat(item.backupUrl || [], item.backup_url || [])
    .filter(u=>typeof u==="string" && u.length>0)
    .map(https)
    .filter(function (url, index, all) {
      return all.indexOf(url) === index;
    });
}

async function importMusicItem(value) {
  const text = String(value).trim();
  const match = text.match(/^(?:https?:\/\/(?:www\.|m\.)?bilibili\.com\/video\/)?(BV[a-zA-Z0-9]{10}|av\d+)(?:[/?#]|$)/i);
  if (!match) throw new Error("请输入 BV 号、av 号或视频链接");
  const code = match[1];
  const params=/^av/i.test(code)?{aid:code.slice(2)}:{bvid:"BV"+code.slice(2)};
  const info = await shared("view:"+JSON.stringify(params),0,async()=>
    data(await get("/x/web-interface/view",params),"视频详情"));
  if (/^av/i.test(code) ? String(info.aid) !== code.slice(2) : info.bvid !== "BV"+code.slice(2))
    throw new Error("Bilibili：视频编号不匹配");
  const item = media(info);
  item.id = info.bvid;
  importedPart.delete(item.id);
  delete item.cid;
  const p = Number((text.match(/[?&]p=([^&#]*)/)||[null,1])[1]);
  if (!Number.isInteger(p) || p<1) throw new Error("分 P 不存在");
  if (info.pages && info.pages.length > 1 || p !== 1) {
    const part = (info.pages || [])[p-1];
    if (!part) throw new Error("分 P 不存在");
    item.cid = item.id = part.cid;
    item.title = part.part || info.title;
    item.duration = part.duration;
    item.alias = (item.title.match(/《(.+?)》/) || [])[1];
  } else if (Array.isArray(info.pages) && info.pages.length===1 && info.pages[0]) {
    const first=info.pages[0];
    if (/^BV[a-z0-9]{10}$/i.test(info.bvid) && /^[1-9]\d*$/.test(first.cid) &&
        (first.page==null || Number(first.page)===1) &&
        (info.cid==null || String(first.cid)===String(info.cid))) {
      // Keep the BV song ID. Only a consistent single part can stand in for
      // pagelist, and only in this plugin instance for the next ten seconds.
      if(importedPart.size>=12)importedPart.delete(importedPart.keys().next().value);
      importedPart.set(info.bvid,{cid:first.cid,until:Date.now()+10000});
    }
  }
  return item;
}

const blocked = new Map();

function accessError(status, headers) {
  if (![401,403,412,429].includes(status)) return null;
  const error = new Error("Bilibili：HTTP " + status + (status === 429 ? " 请求频繁" : " 访问受限"));
  const retry = headers && headers["retry-after"];
  const wait = Number(retry) * 1000 || Date.parse(retry) - Date.now();
  error.cooldown = wait > 0 ? wait : status === 429 ? 60000 : 10000;
  return error;
}

async function getMediaSource(item, quality) {
  const params = videoParams(item);
  const key = JSON.stringify([params,item.cid,item.id,item.page,item.p]);
  const prior = blocked.get(key);
  if (prior && prior.until > Date.now()) throw prior.error;
  const end = Date.now() + 9000;
  quality=quality||"standard";
  const options=downloadOptions();
  return shared("resolve:"+key+":"+quality+":"+options.active+":"+options.limit+":"+options.compact,0,async () => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await resolveAudio(item, quality, end, options);
      } catch (e) {
        const status = e.response && e.response.status;
        const denied = e.cooldown ? e : accessError(status,e.response && e.response.headers);
        if (denied) {
          if (blocked.size >= 32) blocked.delete(blocked.keys().next().value);
          blocked.set(key,{error:denied,until:Date.now()+denied.cooldown});
          throw denied;
        }
        if (attempt || end-Date.now()<1300 || !(e.retry || status>=500 || status===408 ||
            /timeout|network|超时/i.test(e.message))) throw e;
        await new Promise(resolve=>setTimeout(resolve,250));
      }
    }
  });
}

// Route every quality through full-file checks. Old slot names no longer
// silently disable downloads when the user changes quality in MusicFree.
// MusicFree 1.0.0 calls getMediaSource for both playback and downloads.
function downloadOptions() {
  const values = typeof env !== "undefined" && env.getUserVariables ? env.getUserVariables() || {} : {};
  const mode = String(values.mp4Quality || "auto").trim();
  const limit = Number(values.maxMp4MB);
  return {
    active: !/^(?:off|false|0|no)$/i.test(mode),
    compact: !/^(?:off|false|0|no)$/i.test(String(values.saveSpace).trim()),
    limit: limit>0 && Number.isFinite(limit) ? Math.floor(limit*1000000) : Infinity
  };
}

// AUDIO FORMAT POLICY (also copied into Youtube.js by tools/sync.cjs)
// Source metadata determines the attempt order. Only unmodified media URLs
// are returned. The app chooses an extension by inspecting the real file.
function audioFormat(mime,codec) {
  const type=String(mime||"").split(";")[0].trim().toLowerCase();
  if(/^audio\/(?:mpeg|mp3|x-mp3|mpeg3|x-mpeg-3)$/.test(type))return "MP3";
  if(/^(?:audio\/(?:mp4|m4a|x-m4a)|application\/mp4)$/.test(type))return "M4A";
  if(/^(?:mp3|mp4a\.6[9b])$/i.test(codec||""))return "MP3";
  if(/^mp4a(?:\.|$)/i.test(codec||""))return "M4A";
  return "OTHER";
}
function formatRank(kind) {
  return kind==="MP3"?0:kind==="M4A"?1:2;
}
function audioScore(rate,target,quality) {
  return rate>0 && Number.isFinite(rate) ? (quality==="super"?-rate:Math.abs(rate-target)) : Infinity;
}
// A DASH audio representation may be served as video/mp4. For this
// ambiguous MIME, require a sound handler in the inspected MP4 prefix.
function audioPrefix(format,mime,data) {
  if(!data || data.byteLength<4)return false;
  const bytes=ArrayBuffer.isView(data)
    ? new Uint8Array(data.buffer,data.byteOffset,data.byteLength) : new Uint8Array(data);
  const type=String(mime||"").split(";")[0].trim().toLowerCase();
  const actual=audioFormat(type);
  if(actual!=="OTHER" && format!=="OTHER" && actual!==format)return false;
  const id3=bytes[0]===73 && bytes[1]===68 && bytes[2]===51;
  const mp3=bytes[0]===255 && (bytes[1]&0xe6)===0xe2 && (bytes[1]&24)!==8 &&
    (bytes[2]&0xf0)!==0xf0 && (bytes[2]&12)!==12;
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const mp4=bytes.length>=8 && view.getUint32(4)===0x66747970;
  if(format==="MP3" || actual==="MP3")return !/^video\//.test(type) && (mp3 || id3) && !mp4;
  if(format==="M4A" && mp3)return false;
  let sound=false;
  if(mp4){
    // hdlr box type, version/flags, pre_defined, handler_type.
    for(let i=4; i+16<=Math.min(bytes.length,8192); i++){
      if(view.getUint32(i)!==0x68646c72 || view.getUint32(i-4)<20)continue;
      const handler=view.getUint32(i+12);
      if(handler===0x76696465)return false;
      if(handler===0x736f756e)sound=true;
    }
  }
  return !/^video\//.test(type) || (type==="video/mp4" && sound);
}
// END AUDIO FORMAT POLICY

function trustedMedia(url) {
  try {
    const u = new URL(url);
    if (u.protocol!=="https:" || u.username || u.password || u.port ||
        !/(^|\.)(bilivideo\.(com|cn)|biliapi\.net|akamaized\.net|bilibili\.com)$/i.test(u.hostname) ||
        /\.(m3u8|mpd)$/i.test(u.pathname)) return false;
    const expires = u.searchParams.get("deadline");
    return !expires || Number(expires)*1000 > Date.now()+30000;
  } catch (_) { return false; }
}

// The quality key is an approximate audio tier. Video qn and combined file
// bandwidth say nothing about the sound. Unknown rates must not claim high.
function audioTier(rate) {
  return rate>=256000 ? "super" : rate>=160000 ? "high" : rate>=96000 ? "standard" : "low";
}

// Parse only the audio sample entry. The 16-bit mp4a channel count is
// frequently 2 even for AAC 5.1, so prefer the AudioSpecificConfig.
function aacInfo(v, first, last) {
  let bitrate=0, channels=0;
  function descriptor(at,limit,tag) {
    if (at>=limit || v.getUint8(at++)!==tag) return;
    let length=0;
    for (let n=0;n<4 && at<limit;n++) {
      const byte=v.getUint8(at++);
      length=length*128+(byte&127);
      if (!(byte&128)) return at+length<=limit ? {at,end:at+length} : undefined;
    }
  }
  for(let i=first;i+8<=last;) {
    const size=v.getUint32(i), kind=v.getUint32(i+4);
    if(size<8 || i+size>last) break;
    if(kind===0x62747274 && size>=20) bitrate=v.getUint32(i+16) || bitrate; // btrt
    if(kind===0x65736473) { // esds
      const es=descriptor(i+12,i+size,3);
      if(es && es.end>=es.at+3 && !(v.getUint8(es.at+2)&224)) {
        const d=descriptor(es.at+3,es.end,4);
        if(d && d.end>=d.at+13 && v.getUint8(d.at)===64) {
          bitrate=v.getUint32(d.at+9);
          const cfg=descriptor(d.at+13,d.end,5);
          if(cfg && cfg.at+2<=cfg.end) {
            const asc=v.getUint16(cfg.at), n=(asc>>3)&15;
            if(((asc>>7)&15)!==15 && n<=7) channels=n===7?8:n;
          }
        }
      }
    }
    i+=size;
  }
  return {codec:"mp4a",bitrate:bitrate>=8000 && bitrate<=2000000 ? bitrate : null,channels:channels||null};
}

// Skip mdat and large sample tables by walking ISO-BMFF box boundaries.
// Bound remote reads to 5 x 8 KiB regardless of file size.
// Do not let a quick failure on one leg hide a refusal on the other.
// Both operations are bounded. A second index read requires a verified HEAD.
async function checkedPair(first,second) {
  function settle(task){
    return Promise.resolve().then(task).then(value=>({value}),error=>({error}));
  }
  const pair=await Promise.all([settle(first),settle(second)]);
  const failed=pair.find(x=>x.error && (x.error.cooldown ||
    (x.error.response && [401,403,412,429].includes(x.error.response.status)))) ||
    pair.find(x=>"error" in x);
  if(failed)throw failed.error;
  return pair.map(x=>x.value);
}
// Keep the first bounded probe independent of subsequent MP4 index reads.
function firstBlock(url,headers,size,end) {
  const token=axios.CancelToken && axios.CancelToken.source();
  return checkedPair(
    ()=>axios.head(url,{headers:Object.assign({},headers,{"Accept-Encoding":"identity"}),timeout:remaining(end,1800)}),
    ()=>axios.get(url,{
      headers:Object.assign({},headers,{Range:"bytes=0-"+Math.min(8191,size-1),"Accept-Encoding":"identity"}),
      timeout:remaining(end,1700),responseType:"arraybuffer",maxContentLength:8192,
      cancelToken:token && token.token,
      onDownloadProgress:e=>{if(token && e.loaded>8192)token.cancel("probe-limit");}
    }));
}

function strongTag(headers){
  const tag=headers && (headers.etag || headers.ETag);
  return typeof tag==="string" && /^"[\x21\x23-\x7e]{1,256}"$/.test(tag)?tag:null;
}
async function inspectMp4(url, headers, size, end, preview, previous) {
  let start=-1, view, reads=0, boxes=0, tag;
  async function read(at,n) {
    if(at<0 || at+n>size || n>8192) throw new Error("MP4 索引越界");
    if (!view || at<start || at+n>start+view.byteLength) {
      if (++reads>5) throw new Error("MP4 索引超出预检限制");
      const last = Math.min(at+8191,size-1);
      const fetchRange = () => axios.get(url,{
        headers:Object.assign({},headers,{Range:"bytes="+at+"-"+last,"Accept-Encoding":"identity"}),
        timeout:remaining(end,1700),responseType:"arraybuffer",maxContentLength:8192
      });
      let r;
      if(reads===1){
        const [head,first]=await (preview && preview.url===url && preview.size===size
          ? preview.task : firstBlock(url,headers,size,end));
        if (head.status!==200 || Number(head.headers["content-length"])!==size ||
            !/^(?:video\/mp4|audio\/mp4|application\/(?:mp4|octet-stream))\b/i.test(head.headers["content-type"]||""))
          throw new Error("MP4 文件头与预期不符");
        tag=strongTag(head.headers);
        r=first;
      }else r=await fetchRange();
      const currentTag=strongTag(r.headers);
      if(tag && currentTag && tag!==currentTag)throw new Error("MP4 分段版本不一致");
      if(!currentTag)tag=null;
      if (r.status!==206 || r.headers["content-range"]!=="bytes "+at+"-"+last+"/"+size ||
          !r.data || r.data.byteLength!==last-at+1) throw new Error("MP4 分段不完整");
      start=at;
      view=ArrayBuffer.isView(r.data)
        ? new DataView(r.data.buffer,r.data.byteOffset,r.data.byteLength) : new DataView(r.data);
    }
    return at-start;
  }
  async function walk(at,limit,depth) {
    let audio=false, seconds=0;
    while(at+8<=limit && ++boxes<=128) {
      const pos=await read(at,8);
      const len=view.getUint32(pos), kind=view.getUint32(pos+4), next=at+len;
      if(len<8 || next>limit) throw new Error("MP4 索引无效");
      if(depth===3 && kind===0x6d646864 && len>=32) { // mdhd
        const base=await read(at,Math.min(len,44));
        const v=view.getUint8(base+8);
        if(v===0) seconds=view.getUint32(base+24)/view.getUint32(base+20);
        if(v===1 && len>=44 && !view.getUint32(base+32))
          seconds=view.getUint32(base+36)/view.getUint32(base+28);
      } else if(depth===3 && kind===0x68646c72 && len>=20) {
        const p=await read(at+16,4);
        if(view.getUint32(p)!==0x736f756e) return null;
        audio=true;
      } else if(depth===5 && kind===0x73747364 && len>=52) { // stsd
        const p=await read(at,Math.min(len,8192)), entry=view.getUint32(p+16);
        if(view.getUint32(p+12)!==1 || view.getUint32(p+20)!==0x6d703461 ||
           entry<36 || entry+16>Math.min(len,8192)) throw new Error("MP4 音轨不兼容");
        return aacInfo(view,p+52,p+16+entry);
      } else if(kind===[0x6d6f6f76,0x7472616b,0x6d646961,0x6d696e66,0x7374626c][depth] &&
                (depth!==3 || audio)) {
        const info=await walk(at+8,next,depth+1);
        if(info) return depth===3 ? Object.assign(info,{seconds}) : info;
      }
      at=next;
    }
    return audio ? {bitrate:null,channels:null,seconds} : null;
  }
  const pos=await read(0,8);
  if(view.getUint32(pos+4)!==0x66747970)return {};
  // Distant audio indexes can be reused only for the same representation.
  // Both the fresh HEAD and initial range must confirm the same strong ETag.
  if(tag && previous && previous.tag===tag && previous.url===url &&
      previous.size===size && previous.until>Date.now())return {track:previous.track,tag};
  const track=await walk(0,size,0);
  return {track,tag};
}

function source(url,headers,size,track,extra) {
  return {url,headers,size,maxAge:0,quality:audioTier(track.bitrate),
    audioInfo:Object.assign({},track,extra)};
}

// Keep only descriptions of successfully verified MP4s, never media bytes.
// Repeat playback still rechecks the URL, full length, range and audio track.
const verifiedFiles=new Map();
function fileKey(params,cid,qn) {
  return JSON.stringify([params,String(cid),qn]);
}
function fileMeta(params,cid,end,qn){
  const k=fileKey(params,cid,qn);
  const old=verifiedFiles.get(k);
  if(old && old.until>Date.now() && trustedMedia(old.url))return Promise.resolve(old.result);
  verifiedFiles.delete(k);
  return shared("mp4-info:"+k,0,async()=>{
    const args=Object.assign({},params,{cid,fnval:1,qn});
    return data(await get("/x/player/playurl",args,undefined,Math.min(end,Date.now()+2600)),"兼容下载");
  });
}
function fileDetails(result,cid,limit) {
  const parts=result.durl;
  if ((result.cid && String(result.cid)!==String(cid)) || result.is_drm || result.drm_tech_type)
    throw new Error("Bilibili：分 P 不符或内容受保护");
  if (!/^(?:mp4|mp4720)$/.test(result.format) ||
      !Array.isArray(parts) || parts.length!==1 || !parts[0])
    throw incompatible("没有单文件 MP4，不能只保存第一段");
  const part=parts[0], size=Number(part.size), ms=Number(part.length);
  if (!Number.isSafeInteger(size) || size<32 || !(ms>0) || !Number.isFinite(ms) ||
      (result.timelength && !(Math.abs(ms-Number(result.timelength))<=2000)))
    throw incompatible("文件长度不符");
  if(size>limit) throw incompatible("MP4 约 "+Math.ceil(size/1e6)+" MB，超过 maxMp4MB 限制");
  const urls=audioUrls({baseUrl:part.url,backup_url:part.backup_url}).filter(trustedMedia);
  return {urls,size,ms};
}

async function progressive(params,cid,headers,end,qn,limit,early) {
  const key=fileKey(params,cid,qn);
  const previous=verifiedFiles.get(key);
  const result=await (early ? early.meta : fileMeta(params,cid,end,qn));
  const {urls,size,ms}=fileDetails(result,cid,limit);
  for (const url of urls.slice(0,2)) {
    try {
      const proof=previous && previous.result===result ? previous : null;
      const {track,tag}=await inspectMp4(url,headers,size,end,early && early.preview,proof);
      if(!track || (track.seconds && Math.abs(track.seconds*1000-ms)>2200)) continue;
      if(!verifiedFiles.has(key) && verifiedFiles.size>=24)verifiedFiles.delete(verifiedFiles.keys().next().value);
      verifiedFiles.set(key,{result,url,size,tag,track,until:proof?proof.until:Date.now()+12000});
      return source(url,headers,size,track,{requestedQn:qn,returnedQn:result.quality||null,
        container:result.format,includesVideo:true});
    } catch (e) {
      if (e.response && [401,403,412,429].includes(e.response.status)) throw e;
    }
  }
  if(previous && previous.result===result){
    verifiedFiles.delete(key);
    if(end-Date.now()>1300)return progressive(params,cid,headers,end,qn,limit);
  }
  throw incompatible("无法验证完整 MP4 音轨或续传能力");
}

function incompatible(reason) {
  const err=new Error("Bilibili："+reason);
  err.tryLower=true;
  return err;
}

// Keep the original cid and the user's size cap on every candidate. A
// refused request, inconsistent identity or DRM is never a quality fallback.
function fileOrder(quality,compact) {
  const order=quality==="low"?[16]:quality==="super"?[80,64,16]:[64,16];
  return compact ? order.reverse() : order;
}

async function compatibleFile(params,cid,headers,end,quality,limit,early,compact) {
  const order=fileOrder(quality,compact);
  let last;
  for(const qn of order) {
    if(last && end-Date.now()<450) break;
    try {
      const key="mp4:"+JSON.stringify([params,String(cid),qn,String(limit)]);
      const result=await shared(key,0,()=>progressive(params,cid,headers,end,qn,limit,qn===order[0]?early:null));
      return Object.assign({},result,{
        headers:Object.assign({},result.headers),
        audioInfo:Object.assign({},result.audioInfo,{requestedQuality:quality})
      });
    } catch(e) {
      const code=e.response && e.response.status;
      if(e.cooldown || (!e.tryLower && code!==404 && code!==410 && !/\(-400\)/.test(e.message))) throw e;
      last=e;
    }
  }
  throw last;
}

async function resolveAudio(item, quality, end, options) {
  const params = videoParams(item);
  const cid = await partId(item,end);
  if (!cid) throw new Error("Bilibili：没有分 P 编号");
  const playbackHeaders = {"User-Agent":headers["user-agent"],
    Referer:"https://www.bilibili.com/video/"+(params.bvid || "av"+params.aid)+"/"};
  let timer,early;
  // A slow DASH lookup may already have started one MP4 description.
  // Only after checking the DASH response and giving its audio HEAD a
  // head start, overlap one HEAD + at most 8 KiB on the same part.
  function warmFile(){
    if(!early)return;
    let active=true;
    const wait=setTimeout(()=>{
      early.meta.then(result=>{
        if(!active || end-Date.now()<2000)return;
        const {urls,size}=fileDetails(result,cid,options.limit);
        if(!urls.length)return;
        const url=urls[0],task=firstBlock(url,playbackHeaders,size,end);
        early.preview={url,size,task};
        task.catch(()=>{}); // consumed if needed, never retry speculatively
      }).catch(()=>{});
    },60);
    return ()=>{active=false;clearTimeout(wait);};
  }
  const singleFile=()=>{
    clearTimeout(timer);
    return compatibleFile(params,cid,playbackHeaders,end,quality,options.limit,early,options.compact);
  };
  if(options.active && !options.compact && quality==="low") return singleFile();
  // Give pure audio a head start. For a slow lookup, overlap exactly one
  // file description. warmFile requires a validated DASH response first.
  if(options.active && end-Date.now()>1200){
    timer=setTimeout(()=>{
      if(end-Date.now()<450)return;
      early={meta:fileMeta(params,cid,end,fileOrder(quality,options.compact)[0])};
      early.meta.catch(()=>{}); // joined only if the alternate is needed
    },180);
  }
  try{
    return await preferredAudio(params,cid,playbackHeaders,quality,end,options,singleFile,warmFile);
  }finally{clearTimeout(timer);}
}
const completeChoice=new Map();
async function preferredAudio(params,cid,playbackHeaders,quality,end,options,singleFile,warmFile) {
  const args = Object.assign({}, params, {cid,fnval:16,fnver:0,fourk:1});
  const metaKey = "play:"+JSON.stringify(args);
  let result;
  try {
    result = await shared(metaKey,15000,async () => {
      try {
        const deadline=options.active?Math.min(end,Date.now()+2200):end;
        return data(await get("/x/player/playurl",args,undefined,deadline),"播放");
      } catch (e) {
        if (e.response || !/\(-400\)|接口响应异常/.test(e.message)) throw e;
        return data(await get("/x/player/wbi/playurl",await sign(args,end),undefined,end),"播放");
      }
    });
  } catch(e) {
    const code=e.response && e.response.status;
    if(options.active && !e.cooldown && (code>=500 || code===408 || /timeout|超时|network/i.test(e.message)))
      return singleFile();
    throw e;
  }
  if (result.is_drm || (result.cid && String(result.cid)!==String(cid))) {
    recent.delete(metaKey);
    throw new Error("Bilibili：分 P 返回不匹配");
  }
  const target = {low:64000, standard:128000, high:192000, super:320000}[quality] || 128000;
  const tracks = result.dash && result.dash.audio;
  const kind=t=>audioFormat(t.mimeType||t.mime_type,t.codecs);
  const score=t=>audioScore(Number(t.bandwidth),target,quality);
  const audio = (Array.isArray(tracks) ? tracks : []).filter(a=>a && !a.drm && !a.drm_tech_type &&
    !a.drmFamilies && !a.licenseInfos && !/^video\//i.test(a.mimeType||a.mime_type||"") && audioUrls(a).length)
    .sort((a,b)=>(options.compact && formatRank(kind(a))-formatRank(kind(b))) || score(a)-score(b));
  if (options.active) {
    // Budget a separate attempt for each format, so a failed MP3 cannot
    // push all M4A candidates out of the probe list.
    const probes=options.compact
      ? ["MP3","M4A","OTHER"].flatMap(k=>audio.filter(t=>kind(t)===k).slice(0,3))
      : audio.slice(0,1);
    let direct, rangeOnly;
    const choiceKey=JSON.stringify([metaKey,quality,options.limit,options.compact]);
    const choice=completeChoice.get(choiceKey);
    if(choice && choice.until>Date.now() && choice.dash===result && trustedMedia(choice.url)){
      return singleFile();
    }
    completeChoice.delete(choiceKey);
    const tried=new Set();
    const remainingFormats=new Set(probes.map(kind));
    for(const best of probes) {
      if(direct || !axios.head)break;
      remainingFormats.delete(kind(best));
      const trusted=audioUrls(best).filter(trustedMedia);
      const native=trusted.filter(u=>/(^|\.)bilivideo\.(com|cn)$/i.test(new URL(u).hostname));
      for(const url of native.slice(0,options.compact?2:1)) {
        if(end-Date.now()<3000 || tried.size>=6-remainingFormats.size) break;
        if(tried.has(url))continue;
        tried.add(url);
        try {
          const stop=tried.size===1 ? warmFile() : null;
          let head;
          try {
            head=await axios.head(url,{headers:playbackHeaders,timeout:remaining(end,850)});
          } finally { if(stop)stop(); }
          const deniedHead=accessError(head.status,head.headers);
          if(deniedHead)throw deniedHead;
          if(head.status===567)rangeOnly=true;
          const size=Number(head.headers["content-length"]);
          const mime=head.headers["content-type"]||"";
          if(head.status!==200 || head.headers["content-range"] || !Number.isSafeInteger(size) || size<=512 ||
              !/^(?:audio\/|video\/mp4|application\/(?:octet-stream|mp4))/i.test(mime))continue;
          if(kind(best)==="MP3" && /^video\//i.test(mime))continue;
          const last=/^video\/mp4/i.test(mime)?Math.min(8191,size-1):511;
          const part=await axios.get(url,{headers:Object.assign({},playbackHeaders,{Range:"bytes=0-"+last,"Accept-Encoding":"identity"}),
            timeout:remaining(end,1100),responseType:"arraybuffer",maxContentLength:8192});
          const deniedPart=accessError(part.status,part.headers);
          if(deniedPart)throw deniedPart;
          const type=part.headers["content-type"]||"";
          if(part.status!==206 || part.headers["content-range"]!=="bytes 0-"+last+"/"+size ||
              !part.data || part.data.byteLength!==last+1 || !/^(?:audio\/|video\/mp4|application\/(?:octet-stream|mp4))/i.test(type) ||
              !audioPrefix(kind(best),type,part.data) || (type!==mime && !audioPrefix(kind(best),mime,part.data)))continue;
          const format=kind(best)==="OTHER"?audioFormat(type):kind(best);
          direct=source(url,playbackHeaders,size,{bitrate:Number(best.bandwidth)||null,estimated:true,codec:best.codecs||null},
            {includesVideo:false,format,requestedQuality:quality});
          break;
        } catch(e) {
          if(e.cooldown || (e.response && [401,403,412,429].includes(e.response.status))) throw e;
          if(e.response && e.response.status===567)rangeOnly=true;
          // A slow HEAD should not hold up the very next replay of an
          // independently verified file. Retry audio after three seconds.
          else if(!e.response && /timeout|超时|ECONNABORTED|ETIMEDOUT/i.test(e.code||e.message))rangeOnly="timeout";
        }
      }
    }
    if(direct && (options.compact || (quality!=="super" && direct.audioInfo.bitrate>=target*0.83))) return direct;
    try {
      const file=await singleFile();
      if(rangeOnly && !direct){
        if(completeChoice.size>=24)completeChoice.delete(completeChoice.keys().next().value);
        completeChoice.set(choiceKey,{dash:result,url:file.url,until:Date.now()+(rangeOnly==="timeout"?3000:10000)});
      }
      return direct && (!file.audioInfo.bitrate || direct.audioInfo.bitrate>=file.audioInfo.bitrate*0.95) ? direct : file;
    } catch(e) {
      if(!direct || e.cooldown || (e.response && [401,403,412,429].includes(e.response.status))) throw e;
      return direct;
    }
  }
  let denied;
  async function probe(url,token,track) {
    try {
      const check = await axios.get(url, {
        headers:Object.assign({},playbackHeaders,{Range:"bytes=0-511","Accept-Encoding":"identity"}),
        timeout:remaining(end,2200),responseType:"arraybuffer",maxContentLength:65536,
        cancelToken:token && token.token,
        onDownloadProgress:e=>{if(e.loaded>65536 && token) token.cancel("probe-limit");}
      });
      const mime = String(check.headers && check.headers["content-type"] || "");
      const cr = check.headers && check.headers["content-range"];
      if (![200,206].includes(check.status) || !check.data || !check.data.byteLength ||
          !/^(audio\/|video\/|application\/(octet-stream|mp4))/i.test(mime) ||
          !audioPrefix(kind(track),mime,check.data) || (check.status===206 && cr && !/^bytes 0-/i.test(cr))) return null;
      return url;
    } catch (e) {
      if (e.response) denied = accessError(e.response.status,e.response.headers) || denied;
      return null;
    }
  }
  for (const track of audio) {
    // Prefer the first-party CDN. Some mirrors accept a 512-byte probe
    // but reject open-ended requests. Do not select solely on mirror latency.
    const urls = audioUrls(track).filter(trustedMedia);
    const native = urls.filter(u=>/^https:\/\/(?:[a-z0-9-]+\.)*bilivideo\.com\//i.test(u));
    const other = urls.filter(u=>!native.includes(u));
    // The app removes Range before its initial download. Prefer a mirror
    // accepting a full request when several native mirrors are available.
    if (native.length>1 && axios.head && Date.now()<end-1900) {
      const checks = await Promise.all(native.slice(0,2).map(async url=>{
        try {
          const r=await axios.head(url,{headers:playbackHeaders,timeout:remaining(end,750)});
          return r.status===200 && /^(audio|video)\//.test(r.headers["content-type"] || "");
        } catch (_) { return false; }
      }));
      if (!checks[0] && checks[1]) native.unshift(native.splice(1,1)[0]);
    }
    for (const group of [native,other]) {
      for (let i=0;i<group.length && Date.now()<end-120;i+=2) {
        const url = await firstUsable(group.slice(i,i+2),(u,t)=>probe(u,t,track),axios);
        if (denied) throw denied;
        if (!url) continue;
        // The player needs the full resource, not the probe window.
        return source(url,Object.assign({},playbackHeaders,{Range:"bytes=0-"}),undefined,
          {bitrate:Number(track.bandwidth)||null,estimated:true,codec:track.codecs||null},{includesVideo:false,format:kind(track),requestedQuality:quality});
      }
    }
  }
  recent.delete(metaKey);
  const error = new Error("Bilibili：没有可用音频直链，请检查地区、权限或网络");
  error.retry = audio.length > 0;
  throw error;
}

async function getAlbumInfo(item) {
  const list = await pages(item);

  return {
    musicList: list.map(function (part) {
      return Object.assign({}, item, {
        id: part.cid,
        cid: part.cid,
        title: list.length === 1
          ? item.title || part.part
          : part.part,
        duration: duration(part.duration),
      });
    }),
  };
}

async function getArtistWorks(item, page, type) {
  if (type && type !== "music" && type !== "album") {
    return { isEnd: true, data: [] };
  }

  const extra = {
    referer: "https://space.bilibili.com/" + item.id + "/video",
  };

  try {
    extra.cookie = await cookie();
  } catch (error) {}

  const result = data(
    await get(
      "/x/space/wbi/arc/search",
      await sign({
        mid: item.id,
        ps: 30,
        pn: Math.max(1, Number(page) || 1),
        tid: 0,
        order: "pubdate",
        keyword: "",
        platform: "web",
        web_location: 1550101,
      }),
      extra
    ),
    "歌手作品"
  );

  if (
    !result.list ||
    !Array.isArray(result.list.vlist) ||
    !result.page
  ) {
    throw new Error("Bilibili：歌手作品响应异常");
  }

  return {
    isEnd:
      result.page.pn * result.page.ps >= result.page.count,
    data: result.list.vlist.map(media),
  };
}

async function importMusicSheet(value) {
  const text = String(value || "").trim();

  const match =
    text.match(/^(\d+)$/) ||
    text.match(/[?&]fid=(\d+)/i) ||
    text.match(/\/playlist\/pl(\d+)/i) ||
    text.match(/\/list\/ml(\d+)/i);

  if (!match) {
    throw new Error("请输入公开收藏夹链接或 ID");
  }

  const result = [];

  for (let page = 1; ; page++) {
    const response = data(
      await get("/x/v3/fav/resource/list", {
        media_id: match[1],
        platform: "web",
        ps: SIZE,
        pn: page,
      }),
      "收藏夹"
    );

    const items = response.medias || [];

    items.forEach(function (raw) {
      result.push({
        id: raw.bvid || raw.id,
        aid: raw.aid || raw.id,
        bvid: raw.bvid,
        title: raw.title,
        artist: raw.upper && raw.upper.name,
        album: raw.bvid || raw.aid || raw.id,
        artwork: https(raw.cover),
        duration: duration(raw.duration),
      });
    });

    if (!response.has_more) break;

    if (!items.length) {
      throw new Error("Bilibili：收藏夹分页异常");
    }
  }

  return result;
}

const RANK_COVER =
  "https://s1.hdslb.com/bfs/static/jinkela/popular/assets/icon_rank.png";

async function getTopLists() {
  const weekly = data(
    await get("/x/web-interface/popular/series/list"),
    "每周必看"
  );

  const categories = [
    [0, "全站"],
    [3, "音乐"],
    [1, "动画"],
    [119, "鬼畜"],
    [168, "国创相关"],
    [129, "舞蹈"],
    [4, "游戏"],
    [36, "知识"],
    [188, "科技"],
    [234, "运动"],
    [223, "汽车"],
    [160, "生活"],
    [211, "美食"],
    [217, "动物圈"],
    [155, "时尚"],
    [5, "娱乐"],
    [181, "影视"],
  ];

  const rankings = categories.map(function (item) {
    return {
      id: "ranking/v2?rid=" + item[0] + "&type=all",
      title: item[1],
      coverImg: RANK_COVER,
    };
  });

  rankings.push(
    {
      id: "ranking/v2?rid=0&type=origin",
      title: "原创",
      coverImg: RANK_COVER,
    },
    {
      id: "ranking/v2?rid=0&type=rookie",
      title: "新人",
      coverImg: RANK_COVER,
    }
  );

  return [
    {
      title: "每周必看",
      data: (weekly.list || []).slice(0, 8).map(function (item) {
        return {
          id: "popular/series/one?number=" + item.number,
          title: item.subject,
          description: item.name,
          coverImg:
            "https://s1.hdslb.com/bfs/static/jinkela/popular/assets/icon_weekly.png",
        };
      }),
    },
    {
      title: "入站必刷",
      data: [{
        id: "popular/precious?page_size=100&page=1",
        title: "入站必刷",
        coverImg:
          "https://s1.hdslb.com/bfs/static/jinkela/popular/assets/icon_history.png",
      }],
    },
    {
      title: "排行榜",
      data: rankings,
    },
  ];
}

async function getTopListDetail(item) {
  if (!/^(popular\/|ranking\/)/.test(String(item.id || ""))) {
    throw new Error("Bilibili：榜单编号无效");
  }

  const result = data(
    await get("/x/web-interface/" + item.id),
    "榜单"
  );

  if (!Array.isArray(result.list)) {
    throw new Error("Bilibili：榜单列表不可用");
  }

  return Object.assign({}, item, {
    musicList: result.list.map(media),
  });
}

function comment(item) {
  const location =
    item.reply_control &&
    item.reply_control.location;

  const result = {
    id: item.rpid,
    nickName: item.member && item.member.uname,
    avatar: item.member && item.member.avatar,
    comment: item.content && item.content.message,
    like: item.like,
    createAt: item.ctime * 1000,
    location: typeof location === "string"
      ? location.replace(/^IP属地：/, "")
      : undefined,
  };

  if (Array.isArray(item.replies)) {
    result.replies = item.replies.map(comment);
  }

  return result;
}

async function getMusicComments(item) {
  let aid = item.aid;

  if (!aid) {
    aid = data(
      await get("/x/web-interface/view", videoParams(item)),
      "视频信息"
    ).aid;
  }

  const result = data(
    await get(
      "/x/v2/reply/wbi/main",
      await sign({
        type: 1,
        mode: 3,
        oid: aid,
        plat: 1,
        web_location: 1315875,
      })
    ),
    "评论"
  );

  return {
    isEnd: true,
    data: (result.replies || []).map(comment),
  };
}

// Keep upstream order for ties. Never substitute one video for another on playback.
/* Unihan 17.0, kSimplifiedVariant, unambiguous BMP pairs for search only.
UNICODE LICENSE V3

COPYRIGHT AND PERMISSION NOTICE

Copyright © 1991-2026 Unicode, Inc.

NOTICE TO USER: Carefully read the following legal agreement. BY
DOWNLOADING, INSTALLING, COPYING OR OTHERWISE USING DATA FILES, AND/OR
SOFTWARE, YOU UNEQUIVOCALLY ACCEPT, AND AGREE TO BE BOUND BY, ALL OF THE
TERMS AND CONDITIONS OF THIS AGREEMENT. IF YOU DO NOT AGREE, DO NOT
DOWNLOAD, INSTALL, COPY, DISTRIBUTE OR USE THE DATA FILES OR SOFTWARE.

Permission is hereby granted, free of charge, to any person obtaining a
copy of data files and any associated documentation (the "Data Files") or
software and any associated documentation (the "Software") to deal in the
Data Files or Software without restriction, including without limitation
the rights to use, copy, modify, merge, publish, distribute, and/or sell
copies of the Data Files or Software, and to permit persons to whom the
Data Files or Software are furnished to do so, provided that either (a)
this copyright and permission notice appear with all copies of the Data
Files or Software, or (b) this copyright and permission notice appear in
associated Documentation.

THE DATA FILES AND SOFTWARE ARE PROVIDED "AS IS", WITHOUT WARRANTY OF ANY
KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT OF
THIRD PARTY RIGHTS.

IN NO EVENT SHALL THE COPYRIGHT HOLDER OR HOLDERS INCLUDED IN THIS NOTICE
BE LIABLE FOR ANY CLAIM, OR ANY SPECIAL INDIRECT OR CONSEQUENTIAL DAMAGES,
OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS,
WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION,
ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THE DATA
FILES OR SOFTWARE.

Except as contained in this notice, the name of a copyright holder shall
not be used in advertising or otherwise to promote the sale, use or other
dealings in these Data Files or Software without prior written
authorization of the copyright holder.
*/
const simple = Object.create(null);
const pairs =
  "丟丢並并亂乱亞亚佇伫併并來来侖仑侶侣俁俣係系俔伣俠侠俥伡倀伥倆俩倈俫倉仓個个們们倫伦倲㑈偉伟偑㐽側侧偵侦偽伪傌㐷傑杰傖伧傘伞備备傢家傭佣傯偬傳传傴伛債债傷伤傾倾僂偻僅仅僉佥僑侨僕仆僞伪僥侥僨偾" +
  "價价儀仪儁㑺儂侬億亿儈侩儉俭儐傧儔俦儕侪儘尽償偿優优儲储儷俪儸㑩儺傩儻傥儼俨兌兑兒儿兗兖內内兩两冊册冪幂凈净凍冻凜凛凱凯別别刪删剄刭則则剋克剎刹剗刬剛刚剝剥剮剐剴剀創创劃划劇剧劉刘劊刽劌刿劍剑" +
  "劏㓥劑剂劚㔉勁劲動动務务勛勋勝胜勞劳勢势勩勚勱劢勵励勸劝勻匀匭匦匯汇匱匮區区協协卻却厙厍厠厕厭厌厲厉厴厣參参叄叁叢丛吒咤吳吴吶呐呂吕咼呙員员唄呗唚吣問问啓启啞哑啟启啢唡喎㖞喚唤喪丧喬乔單单喲哟" +
  "嗆呛嗇啬嗊唝嗎吗嗚呜嗩唢嗶哔嘆叹嘍喽嘓啯嘔呕嘖啧嘗尝嘜唛嘩哗嘮唠嘯啸嘰叽嘵哓嘸呒嘽啴噓嘘噚㖊噝咝噠哒噥哝噦哕噯嗳噲哙噴喷噸吨嚀咛嚇吓嚌哜嚕噜嚙啮嚦呖嚨咙嚮向嚲亸嚳喾嚴严嚶嘤囀啭囁嗫囂嚣囅冁囈呓" +
  "囉啰囌苏囑嘱囪囱圇囵國国圍围園园圓圆圖图團团垵埯垻坝埡垭埰采執执堅坚堊垩堖垴堝埚堯尧報报場场塊块塋茔塏垲塒埘塗涂塢坞塤埙塵尘塹堑墊垫墜坠墮堕墳坟墶垯墻墙墾垦壇坛壋垱壓压壘垒壙圹壚垆壞坏壟垄壠垅" +
  "壢坜壩坝壪塆壯壮壺壶壼壸壽寿夠够夢梦夾夹奐奂奧奥奩奁奪夺奮奋奼姹妝妆姍姗姦奸娛娱婁娄婦妇婭娅媧娲媯妫媰㛀媼媪媽妈嫗妪嫵妩嫻娴嫿婳嬀妫嬃媭嬈娆嬋婵嬌娇嬙嫱嬡嫒嬤嬷嬪嫔嬰婴嬸婶孋㛤孌娈孫孙學学孿孪" +
  "宮宫寢寝實实寧宁審审寫写寬宽寯㝦寵宠寶宝將将專专尋寻對对導导尷尴屆届屍尸屓屃屜屉屢屡層层屨屦屬属岡冈峴岘島岛峽峡崍崃崗岗崢峥崬岽嵐岚嵾㟥嶁嵝嶄崭嶇岖嶔嵚嶗崂嶠峤嶢峣嶧峄嶨峃嶮崄嶴岙嶸嵘嶺岭嶼屿" +
  "巋岿巒峦巔巅巰巯帥帅師师帳帐帶带幀帧幃帏幓㡎幗帼幘帻幟帜幣币幫帮幬帱幹干幺么幾几庫库廁厕廂厢廄厩廈厦廎庼廚厨廝厮廟庙廠厂廡庑廢废廣广廩廪廬庐廳厅弒弑弳弪張张強强彆别彈弹彌弥彎弯彙汇彞彝彠彟彥彦" +
  "彲彨後后徑径從从徠徕徹彻恆恒恥耻悅悦悞悮悵怅悶闷惡恶惱恼惲恽惻恻愛爱愜惬愨悫愴怆愷恺愾忾慄栗態态慍愠慘惨慚惭慟恸慣惯慤悫慪怄慫怂慮虑慳悭慶庆慺㥪憂忧憊惫憍㤭憐怜憑凭憒愦憖慭憚惮憤愤憫悯憮怃憲宪" +
  "憶忆懇恳應应懌怿懍懔懞蒙懟怼懣懑懤㤽懧㤖懨恹懲惩懶懒懷怀懸悬懺忏懼惧懾慑戀恋戇戆戔戋戧戗戩戬戱戯戲戏戶户拋抛挩捝挾挟捨舍捫扪捲卷掃扫掄抡掆㧏掗挜掙挣掛挂採采揀拣揚扬換换揮挥損损搖摇搗捣搵揾搶抢" +
  "摑掴摜掼摟搂摯挚摳抠摶抟摻掺撈捞撏挦撐撑撓挠撝㧑撟挢撣掸撥拨撫抚撲扑撳揿撻挞撾挝撿捡擁拥擄掳擇择擊击擋挡擓㧟擔担據据擠挤擥㧛擬拟擯摈擰拧擱搁擲掷擴扩擷撷擺摆擻擞擼撸擽㧰擾扰攄摅攆撵攏拢攔拦攖撄" +
  "攙搀攛撺攜携攝摄攢攒攣挛攤摊攪搅攬揽敗败敘叙敵敌數数斂敛斃毙斆敩斕斓斬斩斷断於于時时晉晋晝昼暈晕暉晖暘旸暢畅暫暂曄晔曆历曇昙曉晓曏向曖暧曠旷曨昽曬晒書书會会朧胧東东柵栅桿杆梔栀梘枧條条梟枭梲棁" +
  "棄弃棖枨棗枣棟栋棡㭎棧栈棲栖棶梾椏桠椲㭏楊杨楓枫楨桢業业極极榪杩榮荣榲榅榿桤構构槍枪槤梿槧椠槨椁槮椮槳桨槶椢槼椝樁桩樂乐樅枞樓楼標标樞枢樢㭤樣样樫㭴樳桪樸朴樹树樺桦樿椫橈桡橋桥機机橢椭橫横檁檩" +
  "檉柽檔档檜桧檟槚檢检檣樯檮梼檯台檳槟檸柠檻槛櫃柜櫓橹櫚榈櫛栉櫝椟櫞橼櫟栎櫥橱櫧槠櫨栌櫪枥櫫橥櫬榇櫱蘖櫳栊櫸榉櫻樱欄栏權权欏椤欒栾欖榄欞棂欽钦歐欧歟欤歡欢歲岁歷历歸归歿殁殘残殞殒殤殇殨㱮殫殚殮殓" +
  "殯殡殰㱩殲歼殺杀殻壳殼壳毀毁毆殴毿毵氂牦氈毡氌氇氣气氫氢氬氩氳氲決决沒没沖冲況况洶汹浹浃涇泾涼凉淚泪淥渌淪沦淵渊淶涞淺浅渙涣減减渢沨渦涡測测渾浑湊凑湞浈湯汤溈沩準准溝沟溫温溮浉溳涢滄沧滅灭滌涤" +
  "滎荥滬沪滯滞滲渗滸浒滻浐滾滚滿满漁渔漊溇漚沤漢汉漣涟漬渍漲涨漵溆漸渐漿浆潁颍潑泼潔洁潙沩潚㴋潛潜潤润潯浔潰溃潷滗潿涠澀涩澆浇澇涝澐沄澗涧澠渑澤泽澦滪澩泶澮浍澱淀澾㳠濁浊濃浓濄㳡濕湿濘泞濚溁濛蒙" +
  "濜浕濟济濤涛濧㳔濫滥濰潍濱滨濺溅濼泺濾滤瀂澛瀅滢瀆渎瀇㲿瀉泻瀏浏瀕濒瀘泸瀝沥瀟潇瀠潆瀦潴瀧泷瀨濑瀲潋瀾澜灃沣灄滠灑洒灕漓灘滩灝灏灣湾灤滦灧滟災灾為为烏乌烴烃無无煉炼煒炜煙烟煢茕煥焕煩烦煬炀煱㶽" +
  "熅煴熒荧熗炝熱热熲颎熾炽燁烨燈灯燒烧燙烫燜焖營营燦灿燭烛燴烩燶㶶燼烬燾焘爍烁爐炉爛烂爭争爲为爺爷爾尔牆墙牘牍牽牵犖荦犢犊犧牺狀状狹狭狽狈猙狰猶犹猻狲獁犸獄狱獅狮獎奖獨独獪狯獫猃獮狝獰狞獱㺍獲获" +
  "獵猎獷犷獸兽獺獭獻献獼猕玀猡現现琺珐琿珲瑋玮瑒玚瑣琐瑤瑶瑩莹瑪玛瑲玱璉琏璡琎璣玑璦瑷璫珰璯㻅環环璵玙璸瑸璽玺瓊琼瓏珑瓔璎瓚瓒甌瓯產产産产畝亩畢毕畫画異异當当疇畴疊叠痙痉痾疴瘂痖瘋疯瘍疡瘓痪瘞瘗" +
  "瘡疮瘧疟瘮瘆瘲疭瘺瘘瘻瘘療疗癆痨癇痫癉瘅癘疠癟瘪癢痒癤疖癥症癧疬癩癞癬癣癭瘿癮瘾癰痈癱瘫癲癫發发皚皑皰疱皸皲皺皱盜盗盞盏盡尽監监盤盘盧卢盪荡眥眦眾众睏困睜睁睞睐瞘眍瞜䁖瞞瞒瞶瞆瞼睑矇蒙矓眬矚瞩" +
  "矯矫硃朱硜硁硤硖硨砗硯砚碩硕碭砀碸砜確确碼码碽䂵磑硙磚砖磠硵磣碜磧碛磯矶磽硗磾䃅礄硚礆硷礎础礙碍礦矿礪砺礫砾礬矾礱砻祿禄禍祸禎祯禕祎禡祃禦御禪禅禮礼禰祢禱祷禿秃秈籼稅税稈秆稏䅉稟禀種种稱称穀谷" +
  "穇䅟穌稣積积穎颖穠秾穡穑穢秽穩稳穫获穭稆窩窝窪洼窮穷窯窑窵窎窶窭窺窥竄窜竅窍竇窦竈灶竊窃竪竖競竞筆笔筍笋筧笕筴䇲箋笺箏筝節节範范築筑篋箧篔筼篤笃篩筛篳筚簀箦簍篓簞箪簡简簣篑簫箫簹筜簽签簾帘籃篮" +
  "籌筹籔䉤籙箓籛篯籜箨籟籁籠笼籤签籩笾籪簖籬篱籮箩籲吁粵粤糝糁糞粪糧粮糲粝糴籴糶粜糹纟糾纠紀纪紂纣約约紅红紆纡紇纥紈纨紉纫紋纹納纳紐纽紓纾純纯紕纰紖纼紗纱紘纮紙纸級级紛纷紜纭紝纴紡纺紬䌷細细紱绂" +
  "紲绁紳绅紵纻紹绍紺绀紼绋紿绐絀绌終终組组絅䌹絆绊絎绗結结絕绝絛绦絝绔絞绞絡络絢绚給给絨绒絰绖統统絲丝絳绛絶绝絹绢綁绑綃绡綆绠綈绨綉绣綌绤綏绥綐䌼經经綜综綞缍綠绿綢绸綣绻綫线綬绶維维綯绹綰绾綱纲" +
  "網网綳绷綴缀綵䌽綸纶綹绺綺绮綻绽綽绰綾绫綿绵緄绲緇缁緊紧緋绯緑绿緒绪緓绬緔绱緗缃緘缄緙缂緝缉緞缎締缔緡缗緣缘緦缌編编緩缓緬缅緯纬緱缑緲缈練练緶缏緹缇緼缊縈萦縉缙縊缢縋缒縐绉縑缣縕缊縗缞縛缚縝缜" +
  "縞缟縟缛縣县縧绦縫缝縭缡縮缩縱纵縲缧縳䌸縵缦縶絷縷缕縹缥總总績绩繃绷繅缫繆缪繒缯織织繕缮繚缭繞绕繢缋繩绳繪绘繫系繭茧繮缰繯缳繰缲繳缴繸䍁繹绎繼继繽缤繾缱繿䍀纇颣纈缬纊纩續续纍累纏缠纓缨纔才纖纤" +
  "纘缵纜缆缽钵罃䓨罈坛罌罂罎坛罰罚罵骂罷罢羅罗羆罴羈羁羋芈羥羟義义習习翬翚翹翘翽翙耬耧耮耢聖圣聞闻聯联聰聪聲声聳耸聵聩聶聂職职聹聍聽听聾聋肅肃脅胁脈脉脛胫脫脱脹胀腎肾腖胨腡脶腦脑腫肿腳脚腸肠膃腽" +
  "膋䒿膕腘膚肤膞䏝膠胶膩腻膽胆膾脍膿脓臇䐪臉脸臍脐臏膑臘腊臚胪臟脏臠脔臢臜臨临臺台與与興兴舉举舊旧艙舱艤舣艦舰艫舻艱艰艷艳芻刍苧苎茲兹荊荆莊庄莖茎莢荚莧苋華华萇苌萊莱萬万萴荝萵莴葉叶葒荭葤荮葦苇" +
  "葯药葷荤蒓莼蒔莳蒞莅蒼苍蓀荪蓋盖蓮莲蓯苁蓴莼蓽荜蔔卜蔞蒌蔣蒋蔥葱蔦茑蔭荫蕁荨蕆蒇蕎荞蕒荬蕓芸蕕莸蕘荛蕢蒉蕩荡蕪芜蕭萧蕷蓣薀蕰薈荟薊蓟薌芗薑姜薔蔷薘荙薟莶薦荐薩萨薳䓕薴苧薵䓓薺荠藍蓝藎荩藝艺藥药" +
  "藪薮藭䓖藴蕴藶苈藹蔼藺蔺蘀萚蘄蕲蘆芦蘇苏蘊蕴蘚藓蘞蔹蘢茏蘺蓠蘿萝虆蔂處处虛虚虜虏號号虧亏虯虬蛺蛱蛻蜕蜆蚬蝕蚀蝟猬蝦虾蝸蜗螄蛳螞蚂螢萤螮䗖螻蝼螿螀蟄蛰蟈蝈蟎螨蟣虮蟬蝉蟯蛲蟲虫蟶蛏蟻蚁蠁蚃蠅蝇蠆虿" +
  "蠐蛴蠑蝾蠟蜡蠣蛎蠨蟏蠱蛊蠶蚕蠻蛮衆众衊蔑術术衕同衚胡衛卫衝冲衹只袞衮裊袅裏里補补裝装製制複复褌裈褘袆褲裤褳裢褸褛褻亵襇裥襌褝襏袯襖袄襝裣襠裆襤褴襪袜襯衬襲袭襴襕見见覎觃規规覓觅視视覘觇覡觋覥觍" +
  "覦觎親亲覬觊覯觏覲觐覷觑覺觉覽览覿觌觀观觴觞觶觯觸触訁讠訂订訃讣計计訊讯訌讧討讨訐讦訒讱訓训訕讪訖讫託讬記记訛讹訝讶訟讼訢䜣訣诀訥讷訩讻訪访設设許许訴诉訶诃診诊詁诂詆诋詎讵詐诈詒诒詔诏評评詖诐" +
  "詗诇詘诎詛诅詞词詡诩詢询詣诣試试詩诗詫诧詬诟詭诡詮诠詰诘話话該该詳详詵诜詼诙詿诖誄诔誅诛誆诓誇夸認认誑诳誒诶誕诞誘诱誚诮語语誠诚誡诫誣诬誤误誥诰誦诵誨诲說说説说誰谁課课誶谇誹诽誼谊誾訚調调諂谄" +
  "諄谆談谈諉诿請请諍诤諏诹諑诼諒谅論论諗谂諛谀諜谍諝谞諞谝諢诨諤谔諦谛諧谐諫谏諭谕諮谘諱讳諳谙諶谌諷讽諸诸諺谚諼谖諾诺謀谋謁谒謂谓謄誊謅诌謊谎謎谜謐谧謔谑謖谡謗谤謙谦謚谥講讲謝谢謠谣謡谣謨谟謫谪" +
  "謬谬謭谫謳讴謹谨謾谩證证譎谲譏讥譖谮識识譙谯譚谭譜谱譫谵譯译議议譴谴護护譼䛓譽誉讀读讅谉變变讋詟讌䜩讎雠讒谗讓让讕谰讖谶讜谠讞谳豈岂豎竖豐丰豬猪豶豮貓猫貙䝙貝贝貞贞貟贠負负財财貢贡貧贫貨货販贩" +
  "貪贪貫贯責责貯贮貰贳貲赀貳贰貴贵貶贬貸贷貺贶費费貼贴貽贻貿贸賀贺賁贲賂赂賃赁賄贿賅赅資资賈贾賊贼賑赈賒赊賓宾賕赇賙赒賚赉賜赐賞赏賠赔賡赓賢贤賣卖賤贱賦赋賧赕質质賫赍賭赌賰䞐賴赖賵赗賺赚賻赙購购" +
  "賽赛賾赜贄贽贅赘贇赟贈赠贊赞贋赝贍赡贏赢贐赆贔赑贖赎贗赝贛赣赬赪趕赶趙赵趨趋趲趱跡迹踐践踴踊蹌跄蹕跸蹣蹒蹺跷躂跶躉趸躊踌躋跻躍跃躎䟢躑踯躒跞躓踬躕蹰躚跹躡蹑躥蹿躦躜躪躏軀躯車车軋轧軌轨軍军軑轪" +
  "軒轩軔轫軛轭軟软軤轷軫轸軲轱軸轴軹轵軺轺軻轲軼轶軾轼較较輅辂輇辁輈辀載载輊轾輒辄輔辅輕轻輛辆輜辎輝辉輞辋輟辍輥辊輦辇輩辈輪轮輬辌輯辑輳辏輸输輻辐輼辒輾辗輿舆轀辒轂毂轄辖轅辕轆辘轉转轍辙轎轿轔辚" +
  "轟轰轡辔轢轹轤轳辦办辭辞辮辫辯辩農农迴回逕迳這这連连進进運运過过達达違违遙遥遜逊遞递遠远適适遲迟遷迁選选遺遗遼辽邁迈還还邇迩邊边邏逻邐逦郟郏郵邮鄆郓鄉乡鄒邹鄔邬鄖郧鄧邓鄭郑鄰邻鄲郸鄴邺鄶郐鄺邝" +
  "酇酂酈郦醖酝醜丑醞酝醟蒏醫医醬酱醱酦釀酿釁衅釃酾釅酽釋释釐厘釒钅釓钆釔钇釕钌釗钊釘钉釙钋針针釣钓釤钐釧钏釩钒釵钗釷钍釹钕釺钎釾䥺鈀钯鈁钫鈃钘鈄钭鈈钚鈉钠鈍钝鈎钩鈐钤鈑钣鈒钑鈔钞鈕钮鈞钧鈣钙鈥钬" +
  "鈦钛鈧钪鈮铌鈰铈鈳钶鈴铃鈷钴鈸钹鈹铍鈺钰鈽钸鈾铀鈿钿鉀钾鉅钜鉈铊鉉铉鉋铇鉍铋鉑铂鉕钷鉗钳鉚铆鉛铅鉞钺鉢钵鉦钲鉨鿭鉬钼鉭钽鉶铏鉸铰鉺铒鉻铬鉿铪銀银銃铳銅铜銍铚銑铣銓铨銖铢銘铭銚铫銛铦銜衔銠铑銣铷" +
  "銥铱銦铟銨铵銩铥銪铕銫铯銬铐銱铞銳锐銷销銹锈銻锑銼锉鋁铝鋃锒鋅锌鋇钡鋌铤鋏铗鋒锋鋙铻鋝锊鋟锓鋣铘鋤锄鋥锃鋦锔鋨锇鋩铓鋪铺鋭锐鋮铖鋯锆鋰锂鋱铽鋶锍鋸锯鋼钢錁锞錄录錆锖錇锫錈锩錏铔錐锥錒锕錕锟錘锤" +
  "錙锱錚铮錛锛錟锬錠锭錡锜錢钱錦锦錨锚錩锠錫锡錮锢錯错録录錳锰錸铼鍀锝鍁锨鍃锪鍆钔鍇锴鍈锳鍋锅鍍镀鍔锷鍘铡鍚钖鍛锻鍠锽鍤锸鍥锲鍩锘鍬锹鍰锾鍵键鍶锶鍺锗鎂镁鎄锿鎇镅鎊镑鎔镕鎖锁鎘镉鎛镈鎡镃鎢钨鎣蓥" +
  "鎦镏鎧铠鎩铩鎪锼鎬镐鎮镇鎰镒鎲镋鎳镍鎵镓鎶鿔鎸镌鎿镎鏃镞鏈链鏌镆鏍镙鏐镠鏑镝鏗铿鏘锵鏜镗鏝镘鏞镛鏟铲鏡镜鏢镖鏤镂鏨錾鏰镚鏵铧鏷镤鏹镪鏺䥽鏽锈鐃铙鐋铴鐐镣鐒铹鐓镦鐔镡鐘钟鐙镫鐝镢鐠镨鐥䦅鐦锎鐧锏" +
  "鐨镄鐮镰鐯䦃鐲镯鐳镭鐵铁鐶镮鐸铎鐺铛鐿镱鑄铸鑈鿭鑊镬鑌镔鑒鉴鑔镲鑕锧鑞镴鑠铄鑣镳鑥镥鑭镧鑰钥鑱镵鑲镶鑷镊鑹镩鑼锣鑾銮鑿凿钁䦆钂镋長长門门閂闩閃闪閆闫閈闬閉闭閌闶閎闳閏闰閑闲閒闲間间閔闵閘闸閡阂" +
  "閣阁閥阀閨闺閩闽閫阃閬阆閭闾閱阅閲阅閶阊閹阉閻阎閼阏閽阍閾阈閿阌闃阒闈闱闊阔闋阕闌阑闍阇闐阗闒阘闓闿闔阖闕阙闖闯關关闞阚闠阓闡阐闤阛闥闼阪坂陘陉陝陕陣阵陰阴陳陈陸陆陽阳隉陧隊队階阶隕陨際际隨随" +
  "險险隯陦隱隐隴陇隸隶隻只雋隽雖虽雙双雛雏雜杂雞鸡離离難难雲云電电霢霡霧雾霽霁靂雳靄霭靆叇靈灵靉叆靚靓靜静靦䩄靨靥鞀鼗鞏巩鞝绱鞦秋鞽鞒韁缰韃鞑韉鞯韋韦韌韧韍韨韓韩韙韪韜韬韞韫響响頁页頂顶頃顷項项" +
  "順顺頇顸須须頊顼頌颂頎颀頏颃預预頑顽頒颁頓顿頗颇領领頜颌頡颉頤颐頦颏頭头頮颒頰颊頲颋頴颕頷颔頸颈頹颓頻频頽颓顆颗題题額额顎颚顏颜顒颙顓颛顔颜顙颡顛颠類类顢颟顥颢顧顾顫颤顬颥顯显顰颦顱颅顳颞顴颧" +
  "風风颭飐颮飑颯飒颳刮颶飓颸飔颺飏颻飖颼飕飀飗飄飘飆飙飈飚飛飞飠饣飢饥飣饤飥饦飩饨飪饪飫饫飭饬飯饭飲饮飴饴飼饲飽饱飾饰飿饳餃饺餄饸餅饼餉饷養养餌饵餎饹餏饻餑饽餒馁餓饿餕馂餖饾餛馄餜馃餞饯餡馅館馆" +
  "餳饧餶馉餷馇餺馎餼饩餾馏餿馊饁馌饃馍饅馒饈馐饉馑饊馓饋馈饌馔饑饥饒饶饗飨饜餍饞馋饢馕馬马馭驭馮冯馱驮馳驰馴驯馹驲駁驳駐驻駑驽駒驹駔驵駕驾駘骀駙驸駛驶駝驼駟驷駡骂駢骈駭骇駰骃駱骆駸骎駿骏騁骋騂骍" +
  "騅骓騌骔騍骒騎骑騏骐騖骛騙骗騤骙騧䯄騫骞騭骘騮骝騰腾騶驺騷骚騸骟騾骡驀蓦驁骜驂骖驃骠驄骢驅驱驊骅驌骕驍骁驏骣驕骄驗验驚惊驛驿驟骤驢驴驤骧驥骥驦骦驪骊驫骉骯肮髏髅髒脏體体髕髌髖髋髮发鬆松鬍胡鬚须" +
  "鬢鬓鬥斗鬧闹鬩阋鬮阄鬱郁鬹鬶魎魉魘魇魚鱼魛鱽魢鱾魨鲀魯鲁魴鲂魷鱿魺鲄鮁鲅鮃鲆鮊鲌鮋鲉鮍鲏鮎鲇鮐鲐鮑鲍鮒鲋鮓鲊鮗鿴鮚鲒鮜鲘鮝鲞鮞鲕鮣䲟鮦鲖鮪鲔鮫鲛鮭鲑鮮鲜鮳鲓鮶鲪鮺鲝鯀鲧鯁鲠鯇鲩鯉鲤鯊鲨鯒鲬鯔鲻" +
  "鯕鲯鯖鲭鯗鲞鯛鲷鯝鲴鯡鲱鯢鲵鯤鲲鯧鲳鯨鲸鯪鲮鯫鲰鯰鲶鯴鲺鯷鳀鯽鲫鯿鳊鰁鳈鰂鲗鰃鳂鰆䲠鰈鲽鰉鳇鰌䲡鰍鳅鰏鲾鰐鳄鰒鳆鰓鳃鰛鳁鰜鳒鰟鳑鰠鳋鰣鲥鰥鳏鰧䲢鰨鳎鰩鳐鰭鳍鰮鳁鰱鲢鰲鳌鰳鳓鰵鳘鰷鲦鰹鲣鰺鲹鰻鳗" +
  "鰼鳛鰾鳔鱂鳉鱅鳙鱈鳕鱉鳖鱒鳟鱔鳝鱖鳜鱗鳞鱘鲟鱝鲼鱟鲎鱠鲙鱣鳣鱤鳡鱧鳢鱭鲚鱯鳠鱸鲈鱺鲡鳥鸟鳧凫鳩鸠鳬凫鳲鸤鳳凤鳴鸣鳶鸢鳾䴓鴆鸩鴇鸨鴉鸦鴒鸰鴕鸵鴛鸳鴝鸲鴞鸮鴟鸱鴣鸪鴦鸯鴨鸭鴯鸸鴰鸹鴴鸻鴷䴕鴻鸿鴿鸽" +
  "鵁䴔鵂鸺鵃鸼鵐鹀鵑鹃鵒鹆鵓鹁鵜鹈鵝鹅鵠鹄鵡鹉鵪鹌鵬鹏鵮鹐鵯鹎鵲鹊鵷鹓鵾鹍鶄䴖鶇鸫鶉鹑鶊鹒鶓鹋鶖鹙鶘鹕鶚鹗鶡鹖鶥鹛鶩鹜鶪䴗鶬鸧鶯莺鶲鹟鶴鹤鶹鹠鶺鹡鶻鹘鶼鹣鷀鹚鷁鹢鷂鹞鷄鸡鷈䴘鷉䴘鷊鹝鷓鹧鷖鹥鷗鸥" +
  "鷙鸷鷚鹨鷥鸶鷦鹪鷫鹔鷯鹩鷲鹫鷳鹇鷸鹬鷹鹰鷺鹭鷽鸴鸂㶉鸇鹯鸊䴙鸌鹱鸏鹲鸕鸬鸘鹴鸚鹦鸛鹳鸝鹂鸞鸾鹵卤鹹咸鹺鹾鹼硷鹽盐麗丽麥麦麩麸麴麹麵面麼么麽么黃黄黌黉點点黨党黲黪黴霉黶黡黷黩黽黾黿鼋鼂鼌鼉鼍鼕冬" +
  "鼴鼹齊齐齋斋齎赍齏齑齒齿齔龀齕龁齗龂齙龅齜龇齟龃齠龆齡龄齦龈齪龊齬龉齲龋齶腭齷龌龍龙龎厐龐庞龑䶮龔龚龕龛龜龟鿁䜤鿐䲤鿓鿒鿠鿟鿳鿸";
for (let i=0;i<pairs.length;i+=2) simple[pairs[i]]=pairs[i+1];
function simplify(value) {
  return String(value || "").replace(/[一-鿿]/g, c=>simple[c] || c);
}

function fold(s) {
  s = simplify(s);
  return (s.normalize ? s.normalize("NFKC") : s).toLowerCase()
    .replace(/[\s\-‐–—_.:·・"'!?,，。！？、【】「」『』《》()（）[\]\/|]+/g, "");
}

// Normalize equivalent keyboard widths only for keyword searches.
// The case and spelling of direct IDs and URLs are checked before this.
function searchText(s) {
  return s.replace(/[０-９Ａ-Ｚａ-ｚ]/g,c=>String.fromCharCode(c.charCodeAt(0)-65248))
    .replace(/\s+/g," ");
}

function variants(s) {
  s = simplify(s);
  return [/\blive\b|现场|現場|ライブ|라이브/i, /\bcover\b|翻唱|カバー|커버/i,
    /remix|混音|\bdj\b/i, /karaoke|instrumental|伴奏|off vocal/i,
    /slowed|降速|减速/i, /sped\s*up|加速/i, /reaction|解说|教程|解析|教学/i,
    /合集|playlist|完整版专辑|串烧|full album/i].map(r => r.test(s));
}

function cleanTitle(s) {
  return String(s || "")
    .replace(/\b(?:official\s*(?:music\s*)?(?:video|audio|mv)?|lyrics?(?:\s*video)?|MV|HD|HQ|4K|1080p)\b|官方(?:版)?|高音[質质]|高清|字幕/gi," ")
    .replace(/[(（【\[]\s*[)）】\]]/g," ").replace(/\s+/g," ").trim();
}

function ordered(query, items) {
  const tokens = query.split(/[\s/|]+/).map(fold).filter(Boolean);
  const target = fold(query), requested = variants(query);
  function score(x) {
    const title = fold(cleanTitle(x.title)), artist = fold(x.artist);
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
  return items.filter(x=>x.id && x.title).map((x,i)=>({x,i,s:score(x)}))
    .sort((a,b)=>b.s-a.s || a.i-b.i).map(r=>r.x)
    .filter(x=>!seen.has(String(x.id)) && seen.add(String(x.id)));
}

const autoLyric = (function(){
const requests = new Map();
let blockedUntil = 0;

async function lookup(name) {
  if (Date.now() < blockedUntil) return [];
  if (requests.has(name)) return requests.get(name);
  if (requests.size >= 12) return [];
  const task = axios.get("https://lrclib.net/api/search", {
    params:{track_name:name}, timeout:2800,
    headers:{"Lrclib-Client":"JohnsonHu-MusicFree/4.1.0",accept:"application/json"}
  }).then(r=>Array.isArray(r.data) ? r.data : []).catch(e=>{
    if (e.response && e.response.status === 429) {
      const after = e.response.headers && e.response.headers["retry-after"];
      blockedUntil = Date.now() + Math.max(1000,Number(after)*1000 || Date.parse(after)-Date.now() || 60000);
    }
    return [];
  });
  requests.set(name,task);
  try { return await task; } finally { requests.delete(name); }
}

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
    const ticks = Math.round(entry.time);

    return (
      "[" +
      String(Math.floor(ticks / 60000)).padStart(2, "0") +
      ":" +
      String(Math.floor(ticks % 60000 / 1000)).padStart(2, "0") +
      "." +
      String(ticks % 1000).padStart(3, "0").replace(/(\d\d)0$/, "$1") +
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

async function autoLyric(item) {
  const opts = typeof env !== "undefined" && env.getUserVariables ? env.getUserVariables() || {} : {};
  if (!item || /^(false|0|off)$/i.test(String(opts.autoLyric).trim())) return null;
  const title = cleanTitle(item.title), length = Number(item.duration);
  if (!title || !(length > 0)) return null;
  const credit = String(item.artist || "").replace(/\s*-\s*Topic$/i, "");
  const quote = title.match(/[《「『]([^》」』]+)[》」』]/);
  const parts = title.split(/\s+[-–—|]\s+/);
  const basic = title.replace(/[(（【][^()（）【】]*[)）】]/g," ").trim();
  const names = [item.alias, quote && quote[1], parts[1], parts[0], basic, title]
    .filter((x,i,a)=>x && x.length<=110 && a.indexOf(x)===i);
  const tags = Array.isArray(item.tags) ? item.tags : [];
  const hint = tags.find(t => typeof t==="string" && fold(t).length>=3 && fold(basic).includes(fold(t)));
  if (hint && !names.includes(hint)) names.splice(1,0,hint);
  const flags = variants(title);
  const offset = Math.max(-60000,Math.min(60000,Number(opts.offsetMs)||0));
  let plain = null;
  for (const name of names.slice(0,3)) {
    const hits = [];
    for (const rec of await lookup(name)) {
      if (!rec || rec.instrumental || fold(rec.trackName)!==fold(name)) continue;
      const diff = Math.abs(Number(rec.duration)-length);
      const artist = fold(rec.artistName);
      const known = artist && (artist===fold(credit) ||
        (artist!==fold(name) && (parts.some(x=>fold(x)===artist) ||
          (artist.length>=2 && fold(title).replace(fold(name),"").includes(artist)))));
      if (!known || !(diff <= 3)) continue;
      const edition = variants(rec.trackName + " " + (rec.albumName || ""));
      if (flags.some((v,i)=>i<6 && v!==edition[i])) continue;
      const raw = parseLrc(rec.syncedLyrics,0);
      if (raw.valid && raw.last > length+2) continue;
      const album = !!item.album && fold(item.album)===fold(rec.albumName);
      const text = typeof rec.plainLyrics==="string" && rec.plainLyrics.length<=250000 && rec.plainLyrics.trim();
      if (raw.valid || text) hits.push({artist,album,diff,raw,rec,text});
    }
    if (new Set(hits.map(h=>h.artist)).size > 1) return null;
    hits.sort((a,b)=>Number(b.raw.valid)-Number(a.raw.valid) ||
      Number(b.album)-Number(a.album) || a.diff-b.diff || b.raw.lines-a.raw.lines);
    const best = hits[0];
    if (!best) continue;
    if (best.raw.valid) return {rawLrc:offset ? parseLrc(best.rec.syncedLyrics,offset).text : best.raw.text};
    if (!plain) plain = {rawLrc:best.text};
  }
  return plain;
}
return autoLyric;
})();

module.exports = {
  userVariables: [
    {key:"saveSpace",name:"节省存储空间",hint:"默认优先原生 MP3，其次纯音频 M4A。同格式按 App 音质选择。需要时回退小档视频，填 false 恢复音质优先"},
    {key:"mp4Quality",name:"四档兼容下载（可能包含视频）",hint:"默认 auto，直接在 App 选择音质。填 off 仅纯音频，可能无法下载"},
    {key:"maxMp4MB",name:"含视频文件上限（MB）",hint:"例如 100，留空不限。音质回退由应用控制"},
    {key:"autoLyric",name:"自动向 LRCLIB 查询歌词",hint:"默认开启，填 false 关闭插件查询"},
    {key:"offsetMs",name:"歌词延后毫秒数",hint:"例如 500 或 -500"}
  ],
  getLyric: autoLyric,
  platform: "bilibili",
  description: "优先原生 MP3，其次纯音频 M4A，必要时用小档有声 MP4。saveSpace 填 false 恢复原顺序。mp4Quality 填 off 恢复纯音频，maxMp4MB 可限制 MP4 体积。",
  author: "Johnson Hu",
  version: "4.5.1",
  srcUrl: "https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/plugins/bilibili.js",
  appVersion: ">=1.0.0",
  cacheControl: "no-store",
  primaryKey: ["id", "aid", "bvid", "cid"],
  supportedSearchType: ["music", "album", "artist"],

  hints: {
    importMusicSheet: [
      "复制公开收藏夹 URL，或者直接输入收藏夹 ID。",
      "非公开收藏夹无法导入。",
    ],
  },

  search: search,
  getMediaSource: getMediaSource,
  importMusicItem,
  getAlbumInfo: getAlbumInfo,
  getArtistWorks: getArtistWorks,
  importMusicSheet: importMusicSheet,
  getTopLists: getTopLists,
  getTopListDetail: getTopListDetail,
  getMusicComments: getMusicComments,
};

return module.exports;
}
function loadY(module,require,env){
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
const manifests = new Map();
// Direct-ID lookup -> first playback only. Never reuse a failed media probe.
const imported = new Map();
// At most one short-lived, verified audio description per video. Never
// cache player pages here, probe results, user settings or response headers.
const replayAudio = new Map();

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
  const start=m.index+m[0].length;
  // A single assignment is common on large watch and search pages. Let
  // JSON.parse scan the data once. Multiple statements still use the
  // quote-aware scanner, and no script on the page is ever executed.
  if(html[start]==="{"){
    let end=html.indexOf("</script>",start);
    if(end<0)end=html.length;
    while(end>start && /\s/.test(html[end-1]))end--;
    if(html[end-1]===";")end--;
    if(html[end-1]==="}") {
      try{return JSON.parse(html.slice(start,end));}catch(_){}
    }
  }
  return objectAt(html,start);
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
  replayAudio.delete(id);
  imported.delete(id+":true");
  imported.delete(id+":false");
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

function webRequest(method,config,body,timeout,cancelToken) {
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
    Object.assign({},body,{context:{client}}),{headers,timeout,cancelToken});
}

// Downloads and playback share the app-wide quality setting. A local
// preference keeps an already working low option without changing Bilibili.
function preferLowAudio() {
  const values=typeof env!=="undefined" && env.getUserVariables ? env.getUserVariables() || {} : {};
  return /^(true|1|yes|on)$/i.test(String(values.preferLow||"").trim());
}

function saveSpace() {
  const settings=typeof env!=="undefined" && env.getUserVariables ? env.getUserVariables() || {} : {};
  return !/^(?:off|false|0|no)$/i.test(String(settings.saveSpace).trim());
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
  if (!format.signatureCipher && !format.cipher) return null;
  const fields = new URL("https://invalid.local/?" + (format.signatureCipher || format.cipher || "")).searchParams;
  if (fields.get("s")) return null;
  const url = mediaURL(fields.get("url"));
  const sig = fields.get("sig") || fields.get("signature");
  if (url && sig) url.searchParams.set(fields.get("sp") || "signature",sig);
  return url;
}

// AUDIO FORMAT POLICY (also copied into Youtube.js by tools/sync.cjs)
// Source metadata determines the attempt order. Only unmodified media URLs
// are returned. The app chooses an extension by inspecting the real file.
function audioFormat(mime,codec) {
  const type=String(mime||"").split(";")[0].trim().toLowerCase();
  if(/^audio\/(?:mpeg|mp3|x-mp3|mpeg3|x-mpeg-3)$/.test(type))return "MP3";
  if(/^(?:audio\/(?:mp4|m4a|x-m4a)|application\/mp4)$/.test(type))return "M4A";
  if(/^(?:mp3|mp4a\.6[9b])$/i.test(codec||""))return "MP3";
  if(/^mp4a(?:\.|$)/i.test(codec||""))return "M4A";
  return "OTHER";
}
function formatRank(kind) {
  return kind==="MP3"?0:kind==="M4A"?1:2;
}
function audioScore(rate,target,quality) {
  return rate>0 && Number.isFinite(rate) ? (quality==="super"?-rate:Math.abs(rate-target)) : Infinity;
}
// A DASH audio representation may be served as video/mp4. For this
// ambiguous MIME, require a sound handler in the inspected MP4 prefix.
function audioPrefix(format,mime,data) {
  if(!data || data.byteLength<4)return false;
  const bytes=ArrayBuffer.isView(data)
    ? new Uint8Array(data.buffer,data.byteOffset,data.byteLength) : new Uint8Array(data);
  const type=String(mime||"").split(";")[0].trim().toLowerCase();
  const actual=audioFormat(type);
  if(actual!=="OTHER" && format!=="OTHER" && actual!==format)return false;
  const id3=bytes[0]===73 && bytes[1]===68 && bytes[2]===51;
  const mp3=bytes[0]===255 && (bytes[1]&0xe6)===0xe2 && (bytes[1]&24)!==8 &&
    (bytes[2]&0xf0)!==0xf0 && (bytes[2]&12)!==12;
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const mp4=bytes.length>=8 && view.getUint32(4)===0x66747970;
  if(format==="MP3" || actual==="MP3")return !/^video\//.test(type) && (mp3 || id3) && !mp4;
  if(format==="M4A" && mp3)return false;
  let sound=false;
  if(mp4){
    // hdlr box type, version/flags, pre_defined, handler_type.
    for(let i=4; i+16<=Math.min(bytes.length,8192); i++){
      if(view.getUint32(i)!==0x68646c72 || view.getUint32(i-4)<20)continue;
      const handler=view.getUint32(i+12);
      if(handler===0x76696465)return false;
      if(handler===0x736f756e)sound=true;
    }
  }
  return !/^video\//.test(type) || (type==="video/mp4" && sound);
}
// END AUDIO FORMAT POLICY

// Only the three kinds below are passed to the probe. A manifest is a
// distinct stream type to MusicFree, and must never carry an audio range.
function candidates(record,quality,muxed,compact=false) {
  const stream=record.streamingData || {};
  const target={low:64000,standard:128000,high:192000,super:256000}[quality] || 128000;
  const groups = {audio:[],video:[],manifest:[]};
  const seen = new Set();
  for (const f of [].concat(stream.adaptiveFormats || [],stream.formats || [])) {
    if (!f || f.drmFamilies || f.drmTrackType || f.licenseInfos) continue;
    const mime=String(f.mimeType || "");
    const audio=/^audio\//i.test(mime);
    if(audio && /(?:avc[13]|vp0?[89]|av01|hvc1|hev1)\b/i.test(mime))continue;
    if (!audio && !(muxed && /^video\/mp4/i.test(mime) &&
        (f.audioQuality || Number(f.audioSampleRate)>0 || /mp4a/i.test(mime)))) continue;
    const u=directURL(f);
    if (!u || /\.(?:mpd|m3u8)$/i.test(u.pathname) || seen.has(u.href)) continue;
    seen.add(u.href);
    const rate=Number(f.averageBitrate || f.bitrate)||0;
    const audioRate=audio?rate:Number(f.audioBitrate)*1000||0;
    const row={url:u.href,size:Number(f.contentLength)||undefined,kind:audio?"audio":"video",mp4:/^audio\/mp4/i.test(mime),
      format:audio?audioFormat(mime,f.codecs):"VIDEO",audioRate, score:audio?audioScore(rate,target,quality):rate};
    if(compact && !audio){
      const seconds=Number(record.videoDetails && record.videoDetails.lengthSeconds);
      // Prefer actual byte lengths. Convert rates to estimates only for
      // sorting the same video. Missing metadata must not look like zero.
      row.cost=Number.isSafeInteger(row.size) && row.size>0 ? row.size :
        rate>0 && seconds>0 ? rate*seconds/8 : Infinity;
    }
    groups[row.kind].push(row);
  }
  groups.audio.sort((a,b)=>Number(b.mp4)-Number(a.mp4) || a.score-b.score);
  if(compact){
    groups.video.sort((a,b)=>a.cost-b.cost ||
      (a.score>0?a.score:Infinity)-(b.score>0?b.score:Infinity));
  }else groups.video.sort((a,b)=>a.score-b.score);
  for (const kind of ["hls","dash"]) {
    const u=mediaURL(stream[kind+"ManifestUrl"]);
    if (u && u.pathname.toLowerCase().endsWith(kind==="hls"?".m3u8":".mpd"))
      groups.manifest.push({url:u.href,kind});
  }
  if(compact) {
    // A faster response must not change the format or requested quality.
    // Only hedge among equally ranked alternatives.
    const ranked=[];
    for(const kind of ["MP3","M4A","OTHER"]){
      const rows=groups.audio.filter(r=>r.format===kind).sort((a,b)=>a.score-b.score);
      const chosen=rows.slice(0,3);
      const low=rows.filter(r=>r.audioRate>0).sort((a,b)=>a.audioRate-b.audioRate)[0];
      if(low && !chosen.includes(low))chosen.push(low);
      for(const row of chosen){
        const last=ranked[ranked.length-1];
        if(last && last[0].format===kind && last[0].score===row.score)last.push(row);
        else ranked.push([row]);
      }
    }
    return [...ranked,...groups.video.slice(0,2).map(f=>[f]),groups.manifest].filter(group=>group.length);
  }
  // Compatibility mode retains the old quality-first ranking.
  const formats=groups.audio.slice(0,2);
  // A server can support only the small audio file. Keep the low selection
  // even when higher rates on the same container occupy both preferred slots.
  const low=groups.audio.slice().sort((a,b)=>Number(b.mp4)-Number(a.mp4) ||
    Math.abs(a.audioRate-64000)-Math.abs(b.audioRate-64000))[0];
  const other=groups.audio.find(x=>x.mp4!==groups.audio[0].mp4);
  for(const item of [low,other]) if(item && !formats.includes(item)) formats.push(item);
  const videos=groups.video.slice(0,2);
  return [formats,videos,groups.manifest].filter(group=>group.length);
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

function checkPlayer(r,id) {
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
    const label=["UNPLAYABLE","AGE_CHECK_REQUIRED","CONTENT_CHECK_REQUIRED","ERROR"].includes(status.status)
      ? status.status : "PLAYBACK_RESTRICTED";
    const err=stopped(label+" 当前视频无法播放");
    err.playerStatus=label;
    throw err;
  }
  if (!r.videoDetails || r.videoDetails.videoId!==id) throw stopped("视频 ID 不匹配");
  if (!status.status && !r.videoDetails) throw fail("未收到播放器状态");
  return r;
}

function timeLeft(end,limit) {
  const left=end-Date.now();
  if (left<150) throw fail("音源解析超时");
  return Math.min(left,limit);
}

// Keep the evidence for the original ID apart from the secondary API result.
// A list of format descriptions is not a set of addresses.
function missingAudio(page,muxed) {
  if(page && page.microformat && page.microformat.playerMicroformatRenderer && page.microformat.playerMicroformatRenderer.isUnlisted)return false;
  if(!page || !page.playabilityStatus || page.playabilityStatus.status!=="OK")return false;
  const v=page.videoDetails, s=page.streamingData||{};
  if(!v || v.isPrivate || v.isUnlisted || v.isLive || v.isLiveContent || v.isUpcoming || s.licenseInfos)return false;
  const rows=[].concat(s.formats||[],s.adaptiveFormats||[]).filter(Boolean);
  if(rows.some(f=>f.drmFamilies||f.drmTrackType||f.licenseInfos))return false;
  return rows.some(f=>!f.url && !f.signatureCipher && !f.cipher &&
    (/^audio\//i.test(f.mimeType) || (muxed && /^video\/mp4/i.test(f.mimeType) &&
     (f.audioQuality||Number(f.audioSampleRate)>0||/mp4a/i.test(f.mimeType)))));
}

function missingRecord(page,status) {
  return {videoDetails:page.videoDetails,playabilityStatus:page.playabilityStatus,
    streamingData:{},missingStatus:status};
}

// Use only the same public Music watch page and only for a music recording.
// No client impersonation, page script execution or cross-video search.
async function musicWatch(id,end,muxed) {
  const root="https://music.youtube.com";
  let html;
  try {
    html=await request(root+"/watch?v="+encodeURIComponent(id),null,{
      timeout:timeLeft(end,1450),
      headers:Object.assign({},HEADERS,{origin:root,referer:root+"/"})
    });
  } catch(e) {
    if(e.cooldown && /HTTP (401|403|429)/.test(e.message))throw e;
    return;
  }
  if(typeof html!=="string")return;
  const record=json(html,"ytInitialPlayerResponse");
  if(!record){
    if(/id=["']captcha-form["']/.test(html))throw accessPrompt(id,"VERIFICATION_REQUIRED");
    return;
  }
  if(record.videoDetails && record.videoDetails.videoId!==id)return;
  if(!record.playabilityStatus || record.playabilityStatus.status!=="OK"){
    if(["LOGIN_REQUIRED","CONTENT_CHECK_REQUIRED","AGE_CHECK_REQUIRED"].includes((record.playabilityStatus||{}).status))checkPlayer(record,id);
    return;
  }
  if(record.videoDetails && candidates(checkPlayer(record,id),"standard",muxed).length)return record;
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
  } else {
    if (/id=["']captcha-form["']/i.test(html)) throw accessPrompt(id,"VERIFICATION_REQUIRED");
    if (/consent\.youtube\.com\/save/i.test(html)) throw accessPrompt(id,"CONSENT_REQUIRED");
    if (/accounts\.google\.com\/ServiceLogin/i.test(html) && !webConfig(html))
      throw accessPrompt(id,"SIGN_IN_PAGE");
  }
  const missing=missingAudio(page,muxed);
  const config=webConfig(html);
  let pending,token,denied;
  const api=()=>webRequest("player",config,{videoId:id},timeLeft(end,2100),token && token.token)
    .then(reply=>checkPlayer(reply,id));
  if(missing && end-Date.now()>3200 && (page.videoDetails.isMusicVideo ||
      / - Topic$/i.test(page.videoDetails.author||"") ||
      (page.microformat && page.microformat.playerMicroformatRenderer &&
       page.microformat.playerMicroformatRenderer.category==="Music"))) {
    // Give the Music page first chance. If it stalls, overlap the ordinary
    // same-ID WEB request. Never send a title to another provider here.
    let timer;
    if(config)timer=setTimeout(()=>{
      if(end-Date.now()<450)return;
      token=http.CancelToken && http.CancelToken.source();
      pending=Promise.resolve().then(api);
      pending.catch(e=>{
        if(e.cooldown && !["ERROR","UNPLAYABLE"].includes(e.playerStatus))denied=e;
      });
    },100);
    let track;
    try {
      track=await musicWatch(id,end,muxed);
    } catch(e) {
      if(token)token.cancel("music-refused");
      throw e;
    } finally {clearTimeout(timer);}
    if(denied)throw denied;
    if(track){
      if(token)token.cancel("music-ready");
      return track;
    }
  }
  if (!config) {
    if(missing)return missingRecord(page,"NO_URL");
    if (page) return page;
    throw fail("未读到视频页播放器信息");
  }
  let reply;
  try {
    reply=await (pending||api());
  } catch(e) {
    // A denied secondary format lookup must never be treated as a playable
    // YouTube response. Preserve only public metadata for independent matching.
    if(missing && (["ERROR","UNPLAYABLE"].includes(e.playerStatus) || !e.cooldown))
      return missingRecord(page,e.playerStatus||"API_UNAVAILABLE");
    throw e;
  }
  if(missing && !candidates(reply,"standard",muxed).length){
    const fromApi=reply.streamingData||{};
    const rows=[].concat(fromApi.adaptiveFormats||[],fromApi.formats||[]).filter(Boolean);
    if(!fromApi.licenseInfos && !rows.some(f=>f.drmFamilies||f.drmTrackType||f.licenseInfos))
      return missingRecord(page,"NO_URL");
  }
  return reply;
}

// Only share in-flight page loads. A transient empty result must never
// become the source for the next attempt. This also keeps stale links out
// of native playback recovery when the server invalidates a media URL.
function player(id,end,muxed) {
  replayAudio.delete(id);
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
async function requestHead(f,headers,token,end) {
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
  if([401,403,429].includes(head.status)) throw httpStop(head.status,head);
  return head;
}
function fullLength(head,expected,rangeOK){
  if(!head)return null;
  if([405,501].includes(head.status) ||
     (rangeOK && [500,502,503,504].includes(head.status))) return null;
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
  const timeout=timeLeft(end,1900);
  const read=http.get(f.url,{
    headers:manifest?headers:Object.assign({},headers,{Range:"bytes=0-511","Accept-Encoding":"identity"}),
    timeout,responseType:manifest?"text":"arraybuffer",
    cancelToken:token && token.token,maxContentLength:manifest?524288:65536,
    onDownloadProgress:e=>{if(token && e.loaded>(manifest?524288:65536)) token.cancel("probe-limit");}
  }).catch(err=>{
    const code=Number(err.response && err.response.status);
    if ([401,403,429].includes(code))
      throw httpStop(code,err.response);
    throw fail("音源探测失败");
  });
  // No HEAD for manifests. A failed range must not mask a concurrent
  // admission/rate-limit decision or cause an unhandled rejection.
  // Some adapters ignore the HTTP timeout. Bound the pair even when one
  // request stalls, but stop immediately on an explicit access refusal.
  const checks=Promise.all([read,manifest?null:requestHead(f,headers,token,end)]
    .map(task=>Promise.resolve(task).then(value=>({value}),error=>{
      if(error && error.cooldown)throw error;
      return {error};
    })));
  let timer,part,info;
  try{
    [part,info]=await Promise.race([checks,new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(fail("音源探测超时")),timeout);
    })]);
  }catch(error){
    if(token)token.cancel("probe-stopped");
    throw error;
  }finally{clearTimeout(timer);}
  if(info.error)throw info.error;
  if(part.error)throw part.error;
  const check=part.value;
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
    if(f.kind==="audio"){
      const headMime=info.value && info.value.status===200 && info.value.headers && info.value.headers["content-type"];
      if(!audioPrefix(f.format,mime,check.data) || (headMime && headMime!==mime && !audioPrefix(f.format,headMime,check.data)))
        throw fail("音频格式与媒体不符");
    }
    const range=cr && /^bytes 0-(\d+)\/(\d+)$/.exec(cr);
    if (cr && (!range || Number(range[1])+1!==check.data.byteLength ||
        Number(range[2])<=Number(range[1]) || (f.size && f.size!==Number(range[2]))))
      throw fail("媒体长度不符");
    const expected=f.size || (range ? Number(range[2]) : undefined);
    const rangeOK=check.status===206 && range && check.data.byteLength===512;
    const size=fullLength(info.value,expected,rangeOK);
    if(!mediaURL(f.url)) throw fail("音源已过期或无效");
    if(!size) headers.Range="bytes=0-";
    return {url:f.url,headers,maxAge:0,size:size||expected,fullLengthChecked:!!size,
      quality:f.audioRate>0 ? audioQuality(f.audioRate) : "low",
      audioInfo:{format:f.format,bitrate:f.audioRate||null,estimated:true,includesVideo:f.kind==="video"}};
  }
  return {url:f.url,headers,maxAge:0,streamOnly:true};
}

// Alternate-provider resolution never changes the stored media identity.
// Only send a public song/artist query and never pass a YouTube URL, ID,
// cookies or the user's playlist to another platform.
function allowBili() {
  const values=typeof env!=="undefined" && env.getUserVariables ? env.getUserVariables() || {} : {};
  return !/^(?:off|false|0|no)$/i.test(String(values.biliFallback||"").trim());
}
function recordingTitle(s) {
  return cleanTitle(simplify(s)).replace(/(?:官方音乐录影带|官方音乐视频|官方音源|音乐视频|歌词版|动态歌词|纯享版|高画质|无损音质)/g," ")
    .replace(/\s+/g," ").trim();
}
function artistName(s) {
  return String(s||"").replace(/\s*(?:-\s*Topic|VEVO|Official(?:\s+(?:YouTube\s+)?Channel)?|官方频道|官方頻道)\s*$/i,"").trim();
}
function editions(s) {
  return variants(s).concat([/acoustic|不插电|木吉他/i,/remaster|重制|重製/i,/nightcore|变速|变调|升调|降调/i,
    /piano|钢琴|鋼琴|吉他|guitar/i,/demo|试听|片段|预告|预览|preview|trailer|shorts/i,
    /concert|演唱会|演唱會|音乐节|音樂節|饭拍|飯拍|直拍/i].map(re=>re.test(s))).join(",");
}
function recording(v) {
  if(!v || !v.title || !v.author || !v.videoId || v.isPrivate || v.isUnlisted)return;
  const seconds=Number(v.lengthSeconds);
  if(!Number.isFinite(seconds)||seconds<20||seconds>1500)return;
  const original=String(v.title);
  if(original.length>200 || /https?:|@|[\r\n]/i.test(original+v.author))return;
  const cleaned=recordingTitle(original);
  let title=cleaned, artist=artistName(v.author);
  const fields=cleaned.split(/\s+[-–—|]\s+/);
  if(fields.length===2 && fields.every(s=>fold(s))) {
    // When the artist is stated explicitly, a label/uploader needn't be the artist.
    if(fold(fields[1])===fold(artist)) title=fields[0];
    else {artist=fields[0];title=fields[1];}
  }
  const a=fold(artist),t=fold(title);
  if(!a || !t || a===t || a.length>64 || t.length>100 || /^(variousartists|unknown|music|未知歌手)$/.test(a))return;
  const keyword=artist+" "+title;
  if(keyword.includes(v.videoId))return;
  return {a,t,keyword,seconds,credit:fold(artistName(v.author)),edition:editions(original)};
}
function matchesSong(target,title,owner,seconds) {
  const duration=Number(seconds);
  if(!Number.isFinite(duration)||duration<=0||Math.abs(duration-target.seconds)>2)return false;
  if(!title || editions(title)!==target.edition)return false;
  const {a,t}=target, key=fold(recordingTitle(title));
  if(key===t)return fold(artistName(owner))===a;
  // Artist must be a complete credit. Avoid matching A+B with AB.
  const text=recordingTitle(title);
  const parts=text.split(/\s*[-–—|:：·《》【】]\s*|\s+/).filter(Boolean);
  for(let i=1;i<parts.length;i++){
    const left=fold(parts.slice(0,i).join(" ")),right=fold(parts.slice(i).join(" "));
    if((left===a && right===t)||(left===t && right===a))return true;
  }
  return false;
}

let relatedProvider;
function biliProvider(){
  if(relatedProvider)return relatedProvider;
  const axios=http;
  const CryptoJS=require("crypto-js"), he=require("he");
  // BEGIN BILI CORE (generated by tools/sync.cjs)
  const API = "https://api.bilibili.com";
  const SIZE = 20;

  const headers = {
    "user-agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) " +
      "AppleWebKit/537.36 (KHTML, like Gecko) " +
      "Chrome/142.0.0.0 Safari/537.36",
    accept: "application/json, text/plain, */*",
    referer: "https://www.bilibili.com/",
  };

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
    return new Promise(resolve => {
      let done = false, started = 0, pending = 0, timer;
      const tokens = [];
      function start() {
        if (done || started >= pair.length) return;
        const item = pair[started++];
        const token = client.CancelToken && client.CancelToken.source();
        if (token) tokens.push(token);
        pending++;
        Promise.resolve().then(() => probe(item,token)).catch(() => null).then(result => {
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

  let visitor;
  let visitorUntil = 0;
  let keys;
  let keysUntil = 0;

  // Stay inside MusicFree's 10 s getMediaSource deadline, including retries.
  function remaining(end, cap) {
    if (!end) return cap;
    const ms = end - Date.now();
    if (ms < 120) throw new Error("Bilibili：获取音源超时");
    return Math.min(ms, cap);
  }

  async function get(path, params, extra, end) {
    const response = await axios.get(API + path, {
      params: params,
      headers: Object.assign({}, headers, extra || {}),
      timeout: remaining(end, 5500),
    });

    let value = response.data;

    if (typeof value === "string") {
      try {
        value = JSON.parse(value);
      } catch (error) {
        throw new Error(
          "Bilibili：接口返回网页或验证页面，请稍后重试"
        );
      }
    }

    if (!value || typeof value !== "object") {
      throw new Error("Bilibili：接口响应异常");
    }

    return value;
  }

  function data(value, operation) {
    if ([-101,-352,-403,-412, -10403].includes(value.code) || (value.data && value.data.v_voucher)) {
      const err=new Error("Bilibili：" + operation+"受限或要求验证");
      err.cooldown=10000;
      throw err;
    }
    if (value.code !== 0 || value.data == null) {
      throw new Error(
        "Bilibili " + operation + "：" +
        (value.message || "返回异常") +
        " (" + value.code + ")"
      );
    }

    return value.data;
  }

  async function cookie(end) {
    if (visitor && Date.now() < visitorUntil) {
      return visitor;
    }

    const result = data(
      await get("/x/frontend/finger/spi",undefined,undefined,end),
      "访客信息"
    );

    if (!result.b_3 || !result.b_4) {
      throw new Error("Bilibili：访客信息不完整");
    }

    visitor =
      "buvid3=" + result.b_3 +
      "; buvid4=" + result.b_4;

    visitorUntil = Date.now() + 3600000;

    return visitor;
  }

  const MIXIN = [
    46,47,18,2,53,8,23,32,15,50,10,31,58,3,45,35,
    27,43,5,49,33,9,42,19,29,28,14,39,12,38,41,13,
    37,48,7,16,24,55,40,61,26,17,0,1,60,51,30,4,
    22,25,54,21,56,59,6,63,57,62,11,36,20,34,44,52,
  ];

  async function sign(params, end) {
    if (!keys || Date.now() >= keysUntil) {
      const nav = await shared("nav",0,()=>get("/x/web-interface/nav",undefined,undefined,end));
      const images = nav.data && nav.data.wbi_img;

      if (!images || !images.img_url || !images.sub_url) {
        throw new Error("Bilibili：无法获取签名信息");
      }

      function extract(url) {
        return url.slice(
          url.lastIndexOf("/") + 1,
          url.lastIndexOf(".")
        );
      }

      const joined =
        extract(images.img_url) +
        extract(images.sub_url);

      keys = MIXIN.map(function (index) {
        return joined.charAt(index);
      }).join("").slice(0, 32);

      keysUntil = Date.now() + 3600000;
    }

    const result = Object.assign({}, params, {
      wts: Math.floor(Date.now() / 1000),
    });

    Object.keys(result).forEach(function (key) {
      if (result[key] == null) {
        delete result[key];
      } else {
        result[key] = String(result[key]).replace(/[!'()*]/g, "");
      }
    });

    const query = Object.keys(result).sort().map(function (key) {
      return (
        encodeURIComponent(key) +
        "=" +
        encodeURIComponent(result[key])
      );
    }).join("&");

    result.w_rid = CryptoJS.MD5(query + keys).toString();

    return result;
  }

  function searchResult(response) {
    const result = data(response, "搜索");

    if (!Array.isArray(result.result)) {
      throw new Error(
        "Bilibili：搜索未返回列表，不能视为没有结果"
      );
    }

    return result;
  }

  async function searchBase(keyword, page, type, deadline) {
    const searchHeaders = {
      origin: "https://search.bilibili.com",
      referer: "https://search.bilibili.com/",
    };

    const end = deadline || Date.now()+7500;

    const params = {
      keyword: keyword,
      search_type: type,
      page: page,
      page_size: SIZE,
      order: "totalrank",
      platform: "pc",
      web_location: 1430654,
    };

    // Establish one visitor per session. Some networks refuse the first
    // public search without this cookie. Concurrent lookups share the setup.
    const visitorCookie=await shared("visitor",0,()=>cookie(end)).catch(e=>{
      if(e.cooldown || accessError(e.response && e.response.status))throw e;
      return "";
    });
    if(visitorCookie)searchHeaders.cookie=visitorCookie;
    try {
      return searchResult(await get("/x/web-interface/search/type", params, searchHeaders, end));
    } catch (err) {
      if (err.cooldown || (err.response && [401,403,412,429].includes(err.response.status))) throw err;
      if (/接口要求验证|\(-412\)|\(-352\)/.test(err.message)) throw err;
    }
    const signed = await sign(params,end);
    const response = await get("/x/web-interface/wbi/search/type",signed,searchHeaders,end);
    if (response.code===-403) keysUntil=0;
    return searchResult(response);
  }

  function https(value) {
    return typeof value === "string" && value.startsWith("//")
      ? "https:" + value
      : typeof value === "string" ? value.replace(/^http:/i,"https:") : value;
  }

  function duration(value) {
    if (typeof value === "number") return value;

    return typeof value === "string"
      ? value.split(":").reduce(function (total, part) {
          return total * 60 + Number(part);
        }, 0)
      : 0;
  }

  function videoParams(item) {
    const id = String(item.id || "");
    const bv = item.bvid || (/^BV[a-z0-9]{10}$/i.test(id) && id);
    if (bv) {
      if (!/^BV[a-z0-9]{10}$/i.test(bv) || (/^BV/i.test(id) && id !== bv))
        throw new Error("Bilibili：视频编号无效或冲突");
      return { bvid: "BV" + bv.slice(2) };
    }
    if (item.aid && /^av\d+$/i.test(id) && id.slice(2)!==String(item.aid))
      throw new Error("Bilibili：AV 编号冲突");
    const av = item.aid || (/^av\d+$/i.test(id) && id.slice(2));
    if (av && /^[1-9]\d*$/.test(av)) return { aid: av };
    throw new Error("Bilibili：缺少明确的 BV 或 AV 编号，保留原曲等待手动确认");
  }

  const importedPart=new Map();
  async function partId(item, end) {
    const id = String(item.id || "");
    if(item.page!=null && item.p!=null && Number(item.page)!==Number(item.p))
      throw new Error("Bilibili：分 P 页码冲突");
    if (item.cid != null && item.cid !== "") {
      if (!/^[1-9]\d*$/.test(item.cid) ||
          (/^\d+$/.test(id) && id!==String(item.aid) && id!==String(item.cid)))
        throw new Error("Bilibili：分 P 编号无效或冲突");
      if(item.page!=null || item.p!=null) {
        const n=Number(item.page!=null?item.page:item.p);
        const part=(await pages(item,end))[n-1];
        if(!part || String(part.cid)!==String(item.cid)) throw new Error("Bilibili：分 P 编号冲突");
      }
      return item.cid;
    }
    if(item.page==null && item.p==null && id===item.bvid){
      const hint=importedPart.get(id);
      if(hint && hint.until>Date.now())return hint.cid;
      importedPart.delete(id);
    }
    const list = await pages(item, end);
    if (/^\d+$/.test(id) && id !== String(item.aid)) {
      const found = list.find(part => String(part.cid) === id);
      if (!found) throw new Error("Bilibili：历史分 P 已失效");
      return found.cid;
    }
    const page = Number(item.page!=null?item.page:item.p!=null?item.p:1);
    const part = list[page - 1];
    if (!part || !part.cid) throw new Error("Bilibili：没有对应分 P");
    return part.cid;
  }

  function pages(item, end) {
    const params=videoParams(item);
    return shared("pages:"+JSON.stringify(params),180000,async () => {
      const result = data(
        await get("/x/player/pagelist", params, undefined, end),
        "视频分P"
      );

      if (!Array.isArray(result) || !result.length) {
        throw new Error("Bilibili：视频分P不可用");
      }

      return result;
    });
  }

  function audioUrls(item) {
    return [item.baseUrl, item.base_url]
      .concat(item.backupUrl || [], item.backup_url || [])
      .filter(u=>typeof u==="string" && u.length>0)
      .map(https)
      .filter(function (url, index, all) {
        return all.indexOf(url) === index;
      });
  }

  function accessError(status, headers) {
    if (![401,403,412,429].includes(status)) return null;
    const error = new Error("Bilibili：HTTP " + status + (status === 429 ? " 请求频繁" : " 访问受限"));
    const retry = headers && headers["retry-after"];
    const wait = Number(retry) * 1000 || Date.parse(retry) - Date.now();
    error.cooldown = wait > 0 ? wait : status === 429 ? 60000 : 10000;
    return error;
  }

  function trustedMedia(url) {
    try {
      const u = new URL(url);
      if (u.protocol!=="https:" || u.username || u.password || u.port ||
          !/(^|\.)(bilivideo\.(com|cn)|biliapi\.net|akamaized\.net|bilibili\.com)$/i.test(u.hostname) ||
          /\.(m3u8|mpd)$/i.test(u.pathname)) return false;
      const expires = u.searchParams.get("deadline");
      return !expires || Number(expires)*1000 > Date.now()+30000;
    } catch (_) { return false; }
  }

  // The quality key is an approximate audio tier. Video qn and combined file
  // bandwidth say nothing about the sound. Unknown rates must not claim high.
  function audioTier(rate) {
    return rate>=256000 ? "super" : rate>=160000 ? "high" : rate>=96000 ? "standard" : "low";
  }

  // Parse only the audio sample entry. The 16-bit mp4a channel count is
  // frequently 2 even for AAC 5.1, so prefer the AudioSpecificConfig.
  function aacInfo(v, first, last) {
    let bitrate=0, channels=0;
    function descriptor(at,limit,tag) {
      if (at>=limit || v.getUint8(at++)!==tag) return;
      let length=0;
      for (let n=0;n<4 && at<limit;n++) {
        const byte=v.getUint8(at++);
        length=length*128+(byte&127);
        if (!(byte&128)) return at+length<=limit ? {at,end:at+length} : undefined;
      }
    }
    for(let i=first;i+8<=last;) {
      const size=v.getUint32(i), kind=v.getUint32(i+4);
      if(size<8 || i+size>last) break;
      if(kind===0x62747274 && size>=20) bitrate=v.getUint32(i+16) || bitrate; // btrt
      if(kind===0x65736473) { // esds
        const es=descriptor(i+12,i+size,3);
        if(es && es.end>=es.at+3 && !(v.getUint8(es.at+2)&224)) {
          const d=descriptor(es.at+3,es.end,4);
          if(d && d.end>=d.at+13 && v.getUint8(d.at)===64) {
            bitrate=v.getUint32(d.at+9);
            const cfg=descriptor(d.at+13,d.end,5);
            if(cfg && cfg.at+2<=cfg.end) {
              const asc=v.getUint16(cfg.at), n=(asc>>3)&15;
              if(((asc>>7)&15)!==15 && n<=7) channels=n===7?8:n;
            }
          }
        }
      }
      i+=size;
    }
    return {codec:"mp4a",bitrate:bitrate>=8000 && bitrate<=2000000 ? bitrate : null,channels:channels||null};
  }

  // Skip mdat and large sample tables by walking ISO-BMFF box boundaries.
  // Bound remote reads to 5 x 8 KiB regardless of file size.
  // Do not let a quick failure on one leg hide a refusal on the other.
  // Both operations are bounded. A second index read requires a verified HEAD.
  async function checkedPair(first,second) {
    function settle(task){
      return Promise.resolve().then(task).then(value=>({value}),error=>({error}));
    }
    const pair=await Promise.all([settle(first),settle(second)]);
    const failed=pair.find(x=>x.error && (x.error.cooldown ||
      (x.error.response && [401,403,412,429].includes(x.error.response.status)))) ||
      pair.find(x=>"error" in x);
    if(failed)throw failed.error;
    return pair.map(x=>x.value);
  }
  // Keep the first bounded probe independent of subsequent MP4 index reads.
  function firstBlock(url,headers,size,end) {
    const token=axios.CancelToken && axios.CancelToken.source();
    return checkedPair(
      ()=>axios.head(url,{headers:Object.assign({},headers,{"Accept-Encoding":"identity"}),timeout:remaining(end,1800)}),
      ()=>axios.get(url,{
        headers:Object.assign({},headers,{Range:"bytes=0-"+Math.min(8191,size-1),"Accept-Encoding":"identity"}),
        timeout:remaining(end,1700),responseType:"arraybuffer",maxContentLength:8192,
        cancelToken:token && token.token,
        onDownloadProgress:e=>{if(token && e.loaded>8192)token.cancel("probe-limit");}
      }));
  }

  function strongTag(headers){
    const tag=headers && (headers.etag || headers.ETag);
    return typeof tag==="string" && /^"[\x21\x23-\x7e]{1,256}"$/.test(tag)?tag:null;
  }
  async function inspectMp4(url, headers, size, end, preview, previous) {
    let start=-1, view, reads=0, boxes=0, tag;
    async function read(at,n) {
      if(at<0 || at+n>size || n>8192) throw new Error("MP4 索引越界");
      if (!view || at<start || at+n>start+view.byteLength) {
        if (++reads>5) throw new Error("MP4 索引超出预检限制");
        const last = Math.min(at+8191,size-1);
        const fetchRange = () => axios.get(url,{
          headers:Object.assign({},headers,{Range:"bytes="+at+"-"+last,"Accept-Encoding":"identity"}),
          timeout:remaining(end,1700),responseType:"arraybuffer",maxContentLength:8192
        });
        let r;
        if(reads===1){
          const [head,first]=await (preview && preview.url===url && preview.size===size
            ? preview.task : firstBlock(url,headers,size,end));
          if (head.status!==200 || Number(head.headers["content-length"])!==size ||
              !/^(?:video\/mp4|audio\/mp4|application\/(?:mp4|octet-stream))\b/i.test(head.headers["content-type"]||""))
            throw new Error("MP4 文件头与预期不符");
          tag=strongTag(head.headers);
          r=first;
        }else r=await fetchRange();
        const currentTag=strongTag(r.headers);
        if(tag && currentTag && tag!==currentTag)throw new Error("MP4 分段版本不一致");
        if(!currentTag)tag=null;
        if (r.status!==206 || r.headers["content-range"]!=="bytes "+at+"-"+last+"/"+size ||
            !r.data || r.data.byteLength!==last-at+1) throw new Error("MP4 分段不完整");
        start=at;
        view=ArrayBuffer.isView(r.data)
          ? new DataView(r.data.buffer,r.data.byteOffset,r.data.byteLength) : new DataView(r.data);
      }
      return at-start;
    }
    async function walk(at,limit,depth) {
      let audio=false, seconds=0;
      while(at+8<=limit && ++boxes<=128) {
        const pos=await read(at,8);
        const len=view.getUint32(pos), kind=view.getUint32(pos+4), next=at+len;
        if(len<8 || next>limit) throw new Error("MP4 索引无效");
        if(depth===3 && kind===0x6d646864 && len>=32) { // mdhd
          const base=await read(at,Math.min(len,44));
          const v=view.getUint8(base+8);
          if(v===0) seconds=view.getUint32(base+24)/view.getUint32(base+20);
          if(v===1 && len>=44 && !view.getUint32(base+32))
            seconds=view.getUint32(base+36)/view.getUint32(base+28);
        } else if(depth===3 && kind===0x68646c72 && len>=20) {
          const p=await read(at+16,4);
          if(view.getUint32(p)!==0x736f756e) return null;
          audio=true;
        } else if(depth===5 && kind===0x73747364 && len>=52) { // stsd
          const p=await read(at,Math.min(len,8192)), entry=view.getUint32(p+16);
          if(view.getUint32(p+12)!==1 || view.getUint32(p+20)!==0x6d703461 ||
             entry<36 || entry+16>Math.min(len,8192)) throw new Error("MP4 音轨不兼容");
          return aacInfo(view,p+52,p+16+entry);
        } else if(kind===[0x6d6f6f76,0x7472616b,0x6d646961,0x6d696e66,0x7374626c][depth] &&
                  (depth!==3 || audio)) {
          const info=await walk(at+8,next,depth+1);
          if(info) return depth===3 ? Object.assign(info,{seconds}) : info;
        }
        at=next;
      }
      return audio ? {bitrate:null,channels:null,seconds} : null;
    }
    const pos=await read(0,8);
    if(view.getUint32(pos+4)!==0x66747970)return {};
    // Distant audio indexes can be reused only for the same representation.
    // Both the fresh HEAD and initial range must confirm the same strong ETag.
    if(tag && previous && previous.tag===tag && previous.url===url &&
        previous.size===size && previous.until>Date.now())return {track:previous.track,tag};
    const track=await walk(0,size,0);
    return {track,tag};
  }

  function source(url,headers,size,track,extra) {
    return {url,headers,size,maxAge:0,quality:audioTier(track.bitrate),
      audioInfo:Object.assign({},track,extra)};
  }

  // Keep only descriptions of successfully verified MP4s, never media bytes.
  // Repeat playback still rechecks the URL, full length, range and audio track.
  const verifiedFiles=new Map();
  function fileKey(params,cid,qn) {
    return JSON.stringify([params,String(cid),qn]);
  }
  function fileMeta(params,cid,end,qn){
    const k=fileKey(params,cid,qn);
    const old=verifiedFiles.get(k);
    if(old && old.until>Date.now() && trustedMedia(old.url))return Promise.resolve(old.result);
    verifiedFiles.delete(k);
    return shared("mp4-info:"+k,0,async()=>{
      const args=Object.assign({},params,{cid,fnval:1,qn});
      return data(await get("/x/player/playurl",args,undefined,Math.min(end,Date.now()+2600)),"兼容下载");
    });
  }
  function fileDetails(result,cid,limit) {
    const parts=result.durl;
    if ((result.cid && String(result.cid)!==String(cid)) || result.is_drm || result.drm_tech_type)
      throw new Error("Bilibili：分 P 不符或内容受保护");
    if (!/^(?:mp4|mp4720)$/.test(result.format) ||
        !Array.isArray(parts) || parts.length!==1 || !parts[0])
      throw incompatible("没有单文件 MP4，不能只保存第一段");
    const part=parts[0], size=Number(part.size), ms=Number(part.length);
    if (!Number.isSafeInteger(size) || size<32 || !(ms>0) || !Number.isFinite(ms) ||
        (result.timelength && !(Math.abs(ms-Number(result.timelength))<=2000)))
      throw incompatible("文件长度不符");
    if(size>limit) throw incompatible("MP4 约 "+Math.ceil(size/1e6)+" MB，超过 maxMp4MB 限制");
    const urls=audioUrls({baseUrl:part.url,backup_url:part.backup_url}).filter(trustedMedia);
    return {urls,size,ms};
  }

  async function progressive(params,cid,headers,end,qn,limit,early) {
    const key=fileKey(params,cid,qn);
    const previous=verifiedFiles.get(key);
    const result=await (early ? early.meta : fileMeta(params,cid,end,qn));
    const {urls,size,ms}=fileDetails(result,cid,limit);
    for (const url of urls.slice(0,2)) {
      try {
        const proof=previous && previous.result===result ? previous : null;
        const {track,tag}=await inspectMp4(url,headers,size,end,early && early.preview,proof);
        if(!track || (track.seconds && Math.abs(track.seconds*1000-ms)>2200)) continue;
        if(!verifiedFiles.has(key) && verifiedFiles.size>=24)verifiedFiles.delete(verifiedFiles.keys().next().value);
        verifiedFiles.set(key,{result,url,size,tag,track,until:proof?proof.until:Date.now()+12000});
        return source(url,headers,size,track,{requestedQn:qn,returnedQn:result.quality||null,
          container:result.format,includesVideo:true});
      } catch (e) {
        if (e.response && [401,403,412,429].includes(e.response.status)) throw e;
      }
    }
    if(previous && previous.result===result){
      verifiedFiles.delete(key);
      if(end-Date.now()>1300)return progressive(params,cid,headers,end,qn,limit);
    }
    throw incompatible("无法验证完整 MP4 音轨或续传能力");
  }

  function incompatible(reason) {
    const err=new Error("Bilibili："+reason);
    err.tryLower=true;
    return err;
  }

  // Keep the original cid and the user's size cap on every candidate. A
  // refused request, inconsistent identity or DRM is never a quality fallback.
  function fileOrder(quality,compact) {
    const order=quality==="low"?[16]:quality==="super"?[80,64,16]:[64,16];
    return compact ? order.reverse() : order;
  }

  async function compatibleFile(params,cid,headers,end,quality,limit,early,compact) {
    const order=fileOrder(quality,compact);
    let last;
    for(const qn of order) {
      if(last && end-Date.now()<450) break;
      try {
        const key="mp4:"+JSON.stringify([params,String(cid),qn,String(limit)]);
        const result=await shared(key,0,()=>progressive(params,cid,headers,end,qn,limit,qn===order[0]?early:null));
        return Object.assign({},result,{
          headers:Object.assign({},result.headers),
          audioInfo:Object.assign({},result.audioInfo,{requestedQuality:quality})
        });
      } catch(e) {
        const code=e.response && e.response.status;
        if(e.cooldown || (!e.tryLower && code!==404 && code!==410 && !/\(-400\)/.test(e.message))) throw e;
        last=e;
      }
    }
    throw last;
  }

  async function resolveAudio(item, quality, end, options) {
    const params = videoParams(item);
    const cid = await partId(item,end);
    if (!cid) throw new Error("Bilibili：没有分 P 编号");
    const playbackHeaders = {"User-Agent":headers["user-agent"],
      Referer:"https://www.bilibili.com/video/"+(params.bvid || "av"+params.aid)+"/"};
    let timer,early;
    // A slow DASH lookup may already have started one MP4 description.
    // Only after checking the DASH response and giving its audio HEAD a
    // head start, overlap one HEAD + at most 8 KiB on the same part.
    function warmFile(){
      if(!early)return;
      let active=true;
      const wait=setTimeout(()=>{
        early.meta.then(result=>{
          if(!active || end-Date.now()<2000)return;
          const {urls,size}=fileDetails(result,cid,options.limit);
          if(!urls.length)return;
          const url=urls[0],task=firstBlock(url,playbackHeaders,size,end);
          early.preview={url,size,task};
          task.catch(()=>{}); // consumed if needed, never retry speculatively
        }).catch(()=>{});
      },60);
      return ()=>{active=false;clearTimeout(wait);};
    }
    const singleFile=()=>{
      clearTimeout(timer);
      return compatibleFile(params,cid,playbackHeaders,end,quality,options.limit,early,options.compact);
    };
    if(options.active && !options.compact && quality==="low") return singleFile();
    // Give pure audio a head start. For a slow lookup, overlap exactly one
    // file description. warmFile requires a validated DASH response first.
    if(options.active && end-Date.now()>1200){
      timer=setTimeout(()=>{
        if(end-Date.now()<450)return;
        early={meta:fileMeta(params,cid,end,fileOrder(quality,options.compact)[0])};
        early.meta.catch(()=>{}); // joined only if the alternate is needed
      },180);
    }
    try{
      return await preferredAudio(params,cid,playbackHeaders,quality,end,options,singleFile,warmFile);
    }finally{clearTimeout(timer);}
  }
  const completeChoice=new Map();
  async function preferredAudio(params,cid,playbackHeaders,quality,end,options,singleFile,warmFile) {
    const args = Object.assign({}, params, {cid,fnval:16,fnver:0,fourk:1});
    const metaKey = "play:"+JSON.stringify(args);
    let result;
    try {
      result = await shared(metaKey,15000,async () => {
        try {
          const deadline=options.active?Math.min(end,Date.now()+2200):end;
          return data(await get("/x/player/playurl",args,undefined,deadline),"播放");
        } catch (e) {
          if (e.response || !/\(-400\)|接口响应异常/.test(e.message)) throw e;
          return data(await get("/x/player/wbi/playurl",await sign(args,end),undefined,end),"播放");
        }
      });
    } catch(e) {
      const code=e.response && e.response.status;
      if(options.active && !e.cooldown && (code>=500 || code===408 || /timeout|超时|network/i.test(e.message)))
        return singleFile();
      throw e;
    }
    if (result.is_drm || (result.cid && String(result.cid)!==String(cid))) {
      recent.delete(metaKey);
      throw new Error("Bilibili：分 P 返回不匹配");
    }
    const target = {low:64000, standard:128000, high:192000, super:320000}[quality] || 128000;
    const tracks = result.dash && result.dash.audio;
    const kind=t=>audioFormat(t.mimeType||t.mime_type,t.codecs);
    const score=t=>audioScore(Number(t.bandwidth),target,quality);
    const audio = (Array.isArray(tracks) ? tracks : []).filter(a=>a && !a.drm && !a.drm_tech_type &&
      !a.drmFamilies && !a.licenseInfos && !/^video\//i.test(a.mimeType||a.mime_type||"") && audioUrls(a).length)
      .sort((a,b)=>(options.compact && formatRank(kind(a))-formatRank(kind(b))) || score(a)-score(b));
    if (options.active) {
      // Budget a separate attempt for each format, so a failed MP3 cannot
      // push all M4A candidates out of the probe list.
      const probes=options.compact
        ? ["MP3","M4A","OTHER"].flatMap(k=>audio.filter(t=>kind(t)===k).slice(0,3))
        : audio.slice(0,1);
      let direct, rangeOnly;
      const choiceKey=JSON.stringify([metaKey,quality,options.limit,options.compact]);
      const choice=completeChoice.get(choiceKey);
      if(choice && choice.until>Date.now() && choice.dash===result && trustedMedia(choice.url)){
        return singleFile();
      }
      completeChoice.delete(choiceKey);
      const tried=new Set();
      const remainingFormats=new Set(probes.map(kind));
      for(const best of probes) {
        if(direct || !axios.head)break;
        remainingFormats.delete(kind(best));
        const trusted=audioUrls(best).filter(trustedMedia);
        const native=trusted.filter(u=>/(^|\.)bilivideo\.(com|cn)$/i.test(new URL(u).hostname));
        for(const url of native.slice(0,options.compact?2:1)) {
          if(end-Date.now()<3000 || tried.size>=6-remainingFormats.size) break;
          if(tried.has(url))continue;
          tried.add(url);
          try {
            const stop=tried.size===1 ? warmFile() : null;
            let head;
            try {
              head=await axios.head(url,{headers:playbackHeaders,timeout:remaining(end,850)});
            } finally { if(stop)stop(); }
            const deniedHead=accessError(head.status,head.headers);
            if(deniedHead)throw deniedHead;
            if(head.status===567)rangeOnly=true;
            const size=Number(head.headers["content-length"]);
            const mime=head.headers["content-type"]||"";
            if(head.status!==200 || head.headers["content-range"] || !Number.isSafeInteger(size) || size<=512 ||
                !/^(?:audio\/|video\/mp4|application\/(?:octet-stream|mp4))/i.test(mime))continue;
            if(kind(best)==="MP3" && /^video\//i.test(mime))continue;
            const last=/^video\/mp4/i.test(mime)?Math.min(8191,size-1):511;
            const part=await axios.get(url,{headers:Object.assign({},playbackHeaders,{Range:"bytes=0-"+last,"Accept-Encoding":"identity"}),
              timeout:remaining(end,1100),responseType:"arraybuffer",maxContentLength:8192});
            const deniedPart=accessError(part.status,part.headers);
            if(deniedPart)throw deniedPart;
            const type=part.headers["content-type"]||"";
            if(part.status!==206 || part.headers["content-range"]!=="bytes 0-"+last+"/"+size ||
                !part.data || part.data.byteLength!==last+1 || !/^(?:audio\/|video\/mp4|application\/(?:octet-stream|mp4))/i.test(type) ||
                !audioPrefix(kind(best),type,part.data) || (type!==mime && !audioPrefix(kind(best),mime,part.data)))continue;
            const format=kind(best)==="OTHER"?audioFormat(type):kind(best);
            direct=source(url,playbackHeaders,size,{bitrate:Number(best.bandwidth)||null,estimated:true,codec:best.codecs||null},
              {includesVideo:false,format,requestedQuality:quality});
            break;
          } catch(e) {
            if(e.cooldown || (e.response && [401,403,412,429].includes(e.response.status))) throw e;
            if(e.response && e.response.status===567)rangeOnly=true;
            // A slow HEAD should not hold up the very next replay of an
            // independently verified file. Retry audio after three seconds.
            else if(!e.response && /timeout|超时|ECONNABORTED|ETIMEDOUT/i.test(e.code||e.message))rangeOnly="timeout";
          }
        }
      }
      if(direct && (options.compact || (quality!=="super" && direct.audioInfo.bitrate>=target*0.83))) return direct;
      try {
        const file=await singleFile();
        if(rangeOnly && !direct){
          if(completeChoice.size>=24)completeChoice.delete(completeChoice.keys().next().value);
          completeChoice.set(choiceKey,{dash:result,url:file.url,until:Date.now()+(rangeOnly==="timeout"?3000:10000)});
        }
        return direct && (!file.audioInfo.bitrate || direct.audioInfo.bitrate>=file.audioInfo.bitrate*0.95) ? direct : file;
      } catch(e) {
        if(!direct || e.cooldown || (e.response && [401,403,412,429].includes(e.response.status))) throw e;
        return direct;
      }
    }
    let denied;
    async function probe(url,token,track) {
      try {
        const check = await axios.get(url, {
          headers:Object.assign({},playbackHeaders,{Range:"bytes=0-511","Accept-Encoding":"identity"}),
          timeout:remaining(end,2200),responseType:"arraybuffer",maxContentLength:65536,
          cancelToken:token && token.token,
          onDownloadProgress:e=>{if(e.loaded>65536 && token) token.cancel("probe-limit");}
        });
        const mime = String(check.headers && check.headers["content-type"] || "");
        const cr = check.headers && check.headers["content-range"];
        if (![200,206].includes(check.status) || !check.data || !check.data.byteLength ||
            !/^(audio\/|video\/|application\/(octet-stream|mp4))/i.test(mime) ||
            !audioPrefix(kind(track),mime,check.data) || (check.status===206 && cr && !/^bytes 0-/i.test(cr))) return null;
        return url;
      } catch (e) {
        if (e.response) denied = accessError(e.response.status,e.response.headers) || denied;
        return null;
      }
    }
    for (const track of audio) {
      // Prefer the first-party CDN. Some mirrors accept a 512-byte probe
      // but reject open-ended requests. Do not select solely on mirror latency.
      const urls = audioUrls(track).filter(trustedMedia);
      const native = urls.filter(u=>/^https:\/\/(?:[a-z0-9-]+\.)*bilivideo\.com\//i.test(u));
      const other = urls.filter(u=>!native.includes(u));
      // The app removes Range before its initial download. Prefer a mirror
      // accepting a full request when several native mirrors are available.
      if (native.length>1 && axios.head && Date.now()<end-1900) {
        const checks = await Promise.all(native.slice(0,2).map(async url=>{
          try {
            const r=await axios.head(url,{headers:playbackHeaders,timeout:remaining(end,750)});
            return r.status===200 && /^(audio|video)\//.test(r.headers["content-type"] || "");
          } catch (_) { return false; }
        }));
        if (!checks[0] && checks[1]) native.unshift(native.splice(1,1)[0]);
      }
      for (const group of [native,other]) {
        for (let i=0;i<group.length && Date.now()<end-120;i+=2) {
          const url = await firstUsable(group.slice(i,i+2),(u,t)=>probe(u,t,track),axios);
          if (denied) throw denied;
          if (!url) continue;
          // The player needs the full resource, not the probe window.
          return source(url,Object.assign({},playbackHeaders,{Range:"bytes=0-"}),undefined,
            {bitrate:Number(track.bandwidth)||null,estimated:true,codec:track.codecs||null},{includesVideo:false,format:kind(track),requestedQuality:quality});
        }
      }
    }
    recent.delete(metaKey);
    const error = new Error("Bilibili：没有可用音频直链，请检查地区、权限或网络");
    error.retry = audio.length > 0;
    throw error;
  }
  // END BILI CORE

  function plain(s){
    return he.decode(String(s||"").replace(/<[^>]*>/g,""));
  }
  async function lookup(target,end){
    const res=await searchBase(target.keyword,1,"video",Math.min(end,Date.now()+2850));
    const hits=new Set(), credited=new Set();
    for(const result of res.result.slice(0,20)){
      if(!result || !/^BV[a-zA-Z0-9]{10}$/.test(result.bvid))continue;
      if(!matchesSong(target,plain(result.title),result.author,duration(result.duration)))continue;
      hits.add(result.bvid);
      const uploader=fold(artistName(result.author));
      if(uploader && (uploader===target.a || uploader===target.credit))credited.add(result.bvid);
    }
    const selected=credited.size?credited:hits;
    if(selected.size!==1)throw new Error("没有唯一同曲");
    const id=Array.from(selected)[0];
    const list=await pages({id,bvid:id},Math.min(end,Date.now()+1800));
    const part=list[0];
    if(list.length!==1 || !part || !/^[1-9]\d*$/.test(part.cid) ||
       (part.page && Number(part.page)!==1) || !(Math.abs(Number(part.duration)-target.seconds)<=2))
      throw new Error("同曲分 P 或时长不符");
    return {id,bvid:id,cid:part.cid};
  }
  relatedProvider={lookup,resolveAudio,accessError};
  return relatedProvider;
}

async function resolveRelated(record,quality,end,muxed,compact) {
  const target=allowBili() && recording(record.videoDetails);
  const id=record.videoDetails.videoId;
  if(!target || end-Date.now()<650)throw accessPrompt(id,"NO_MEDIA_URL");
  const provider=biliProvider();
  try{
    const item=await shared("match:"+JSON.stringify(target),45000,()=>provider.lookup(target,end));
    timeLeft(end,1000);
    const src=await provider.resolveAudio(item,quality,end,{active:muxed,limit:Infinity,compact});
    if(src.audioInfo && src.audioInfo.seconds && Math.abs(src.audioInfo.seconds-target.seconds)>2)throw new Error("备用音轨时长不符");
    return Object.assign({},src,{sourcePlatform:"bilibili",sourceId:item.bvid,matchedRecording:true,maxAge:0});
  }catch(e){
    const denied=e.cooldown?e:provider.accessError(e.response && e.response.status,e.response && e.response.headers);
    if(denied)throw stopped("备用音源暂时受限",denied.cooldown);
    throw accessPrompt(id,"NO_MATCHING_SOURCE");
  }
}

function saveReplay(id,quality,muxed,record,first,src,compact) {
  // Retain only the first-choice, fully verified public audio with an
  // explicit expiry. No alternate recordings, streams or video fallbacks.
  const v=record.videoDetails;
  if(!src.fullLengthChecked || first.kind!=="audio" || first.url!==src.url ||
     !v || v.videoId!==id || v.isPrivate || v.isUnlisted || v.isLive || v.isLiveContent ||
     v.isUpcoming || (record.playabilityStatus||{}).status!=="OK" ||
     (record.streamingData||{}).licenseInfos || restrictions.has(id) ||
     (record.microformat && record.microformat.playerMicroformatRenderer &&
       record.microformat.playerMicroformatRenderer.isUnlisted))return;
  const u=mediaURL(first.url);
  if(!u)return;
  const expires=u.searchParams.get("expire") || (u.pathname.match(/\/expire\/(\d+)/)||[])[1];
  if(!/^\d+$/.test(expires||"") || Number(expires)*1000<=Date.now()+36000)return;
  if(replayAudio.size>=8)replayAudio.delete(replayAudio.keys().next().value);
  replayAudio.set(id,{quality,muxed,compact,until:Date.now()+6000,file:Object.assign({},first,{size:src.size})});
}

async function resolveOnce(id,quality,end,muxed,compact) {
  const key=id+":"+muxed;
  const recentAudio=replayAudio.get(id);
  replayAudio.delete(id);
  const cached=manifests.get(key);
  if(cached && cached.until>Date.now() && mediaURL(cached.url))
    return {url:cached.url,headers:mediaHeaders(id),maxAge:0,streamOnly:true,manifestOnly:true};
  manifests.delete(key);
  const ready=imported.get(key);
  imported.delete(key);
  if(!ready && recentAudio && recentAudio.quality===quality && recentAudio.muxed===muxed && recentAudio.compact===compact &&
      recentAudio.until>Date.now() && mediaURL(recentAudio.file.url)) {
    try {
      const token=http.CancelToken && http.CancelToken.source();
      const checked=await probe(recentAudio.file,token,id,end);
      const block=restrictions.get(id);
      if(block && block.until>Date.now())throw block.error;
      if(checked.fullLengthChecked)return checked;
    } catch(e) {
      if(e.cooldown)throw e;
    }
    // A changed file or a transient error needs a fresh watch page now.
  }
  const record=ready && ready.until>Date.now() &&
    (ready.page.missingStatus || candidates(ready.page,quality,muxed).length)
    ? ready.page : await player(id,end,muxed);
  if(record.missingStatus)return resolveRelated(record,quality,end,muxed,compact);
  const groups=candidates(record,quality,muxed,compact);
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
  if(groups.some(g=>g.some(f=>f.kind==="audio" || f.kind==="video"))){
    const src=await choose();
    if(!ready)saveReplay(id,quality,muxed,record,groups[0][0],src,compact);
    return src;
  }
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
  const muxed=allowMuxed(),compact=saveSpace();
  if(preferLowAudio()) quality="low";
  const prior=restrictions.get(id);
  if (prior && prior.until>Date.now()) throw prior.error;
  return shared("source:"+id+":"+quality+":"+muxed+":"+allowBili()+":"+compact,0,async()=>{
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
        return await resolveOnce(id,quality,end,muxed,compact);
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
  const muxed=allowMuxed(),key=id+":"+muxed;
  const r=await player(id,Date.now()+9000,muxed),v=r.videoDetails;
  if(r.missingStatus || candidates(r,"standard",muxed).length){
    if(imported.size>=8)imported.delete(imported.keys().next().value);
    imported.set(key,{page:r,until:Date.now()+10000});
  }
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
    if (!/^[\w-]{11}$/.test(id || "") || seen.has(id) || !text(title) || !(duration>0)) return;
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

  if (idOf(query)) {
    if (page > 1) return {isEnd:true,data:[]};
    // Plain eleven-letter song names can also look like video IDs.
    try { return { isEnd: true, data: [await importMusicItem(query)] }; }
    catch (e) { if (!/^[a-z]{11}$/i.test(query) || !/UNPLAYABLE|不存在/.test(e.message)) throw e; }
  }

  query=searchText(query);
  const keyword=query.toLowerCase();
  let s = searches.get(keyword);
  if (!s || s.until < Date.now()) {
    if (searches.size >= 5) searches.delete(searches.keys().next().value);
    s = { pages: [], until: Date.now() + 120000 };
    searches.set(keyword, s);
  }

  for (let p = 1; p <= page; p++) {
    if (s.pages[p]) continue;
    const previous = p>1 && s.pages[p-1];
    if (p>1 && (!previous || !previous.next)) return { isEnd:true,data:[] };
    s.pages[p] = await shared("page:"+JSON.stringify([keyword,p]),0,async () => {
      let result,firstPage;

      if (p === 1) {
        const html = await request(
          ROOT + "/results?search_query=" + encodeURIComponent(query)
        );
        if (typeof html !== "string") throw fail("搜索页面异常");

        firstPage=html;
        result = json(html, "ytInitialData");
        if (!result) throw fail("没有读取到搜索结果，可能需要网站访问验证");
      } else {
        const token = previous.next;
        if (!s.config) throw fail("未取得搜索分页参数，请重新搜索");
        result = await webRequest("search",s.config,{continuation:token},6500);
      }
      const parsed = parseSearch(result);
      if(firstPage && parsed.next)s.config=webConfig(firstPage);
      const prior = new Set();
      for (let n=1;n<p;n++) for (const row of s.pages[n].data) prior.add(row.id);
      parsed.data = ordered(query,parsed.data.filter(row=>!prior.has(row.id)));
      return parsed;
    });
  }

  return {
    isEnd: page>=10 || !s.pages[page].next,
    data: s.pages[page].data.map(x=>Object.assign({},x))
  };
}

// Keep upstream order for ties. Never substitute one video for another on playback.
/* Unihan 17.0, kSimplifiedVariant, unambiguous BMP pairs for search only.
UNICODE LICENSE V3

COPYRIGHT AND PERMISSION NOTICE

Copyright © 1991-2026 Unicode, Inc.

NOTICE TO USER: Carefully read the following legal agreement. BY
DOWNLOADING, INSTALLING, COPYING OR OTHERWISE USING DATA FILES, AND/OR
SOFTWARE, YOU UNEQUIVOCALLY ACCEPT, AND AGREE TO BE BOUND BY, ALL OF THE
TERMS AND CONDITIONS OF THIS AGREEMENT. IF YOU DO NOT AGREE, DO NOT
DOWNLOAD, INSTALL, COPY, DISTRIBUTE OR USE THE DATA FILES OR SOFTWARE.

Permission is hereby granted, free of charge, to any person obtaining a
copy of data files and any associated documentation (the "Data Files") or
software and any associated documentation (the "Software") to deal in the
Data Files or Software without restriction, including without limitation
the rights to use, copy, modify, merge, publish, distribute, and/or sell
copies of the Data Files or Software, and to permit persons to whom the
Data Files or Software are furnished to do so, provided that either (a)
this copyright and permission notice appear with all copies of the Data
Files or Software, or (b) this copyright and permission notice appear in
associated Documentation.

THE DATA FILES AND SOFTWARE ARE PROVIDED "AS IS", WITHOUT WARRANTY OF ANY
KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT OF
THIRD PARTY RIGHTS.

IN NO EVENT SHALL THE COPYRIGHT HOLDER OR HOLDERS INCLUDED IN THIS NOTICE
BE LIABLE FOR ANY CLAIM, OR ANY SPECIAL INDIRECT OR CONSEQUENTIAL DAMAGES,
OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS,
WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION,
ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THE DATA
FILES OR SOFTWARE.

Except as contained in this notice, the name of a copyright holder shall
not be used in advertising or otherwise to promote the sale, use or other
dealings in these Data Files or Software without prior written
authorization of the copyright holder.
*/
const simple = Object.create(null);
const pairs =
  "丟丢並并亂乱亞亚佇伫併并來来侖仑侶侣俁俣係系俔伣俠侠俥伡倀伥倆俩倈俫倉仓個个們们倫伦倲㑈偉伟偑㐽側侧偵侦偽伪傌㐷傑杰傖伧傘伞備备傢家傭佣傯偬傳传傴伛債债傷伤傾倾僂偻僅仅僉佥僑侨僕仆僞伪僥侥僨偾" +
  "價价儀仪儁㑺儂侬億亿儈侩儉俭儐傧儔俦儕侪儘尽償偿優优儲储儷俪儸㑩儺傩儻傥儼俨兌兑兒儿兗兖內内兩两冊册冪幂凈净凍冻凜凛凱凯別别刪删剄刭則则剋克剎刹剗刬剛刚剝剥剮剐剴剀創创劃划劇剧劉刘劊刽劌刿劍剑" +
  "劏㓥劑剂劚㔉勁劲動动務务勛勋勝胜勞劳勢势勩勚勱劢勵励勸劝勻匀匭匦匯汇匱匮區区協协卻却厙厍厠厕厭厌厲厉厴厣參参叄叁叢丛吒咤吳吴吶呐呂吕咼呙員员唄呗唚吣問问啓启啞哑啟启啢唡喎㖞喚唤喪丧喬乔單单喲哟" +
  "嗆呛嗇啬嗊唝嗎吗嗚呜嗩唢嗶哔嘆叹嘍喽嘓啯嘔呕嘖啧嘗尝嘜唛嘩哗嘮唠嘯啸嘰叽嘵哓嘸呒嘽啴噓嘘噚㖊噝咝噠哒噥哝噦哕噯嗳噲哙噴喷噸吨嚀咛嚇吓嚌哜嚕噜嚙啮嚦呖嚨咙嚮向嚲亸嚳喾嚴严嚶嘤囀啭囁嗫囂嚣囅冁囈呓" +
  "囉啰囌苏囑嘱囪囱圇囵國国圍围園园圓圆圖图團团垵埯垻坝埡垭埰采執执堅坚堊垩堖垴堝埚堯尧報报場场塊块塋茔塏垲塒埘塗涂塢坞塤埙塵尘塹堑墊垫墜坠墮堕墳坟墶垯墻墙墾垦壇坛壋垱壓压壘垒壙圹壚垆壞坏壟垄壠垅" +
  "壢坜壩坝壪塆壯壮壺壶壼壸壽寿夠够夢梦夾夹奐奂奧奥奩奁奪夺奮奋奼姹妝妆姍姗姦奸娛娱婁娄婦妇婭娅媧娲媯妫媰㛀媼媪媽妈嫗妪嫵妩嫻娴嫿婳嬀妫嬃媭嬈娆嬋婵嬌娇嬙嫱嬡嫒嬤嬷嬪嫔嬰婴嬸婶孋㛤孌娈孫孙學学孿孪" +
  "宮宫寢寝實实寧宁審审寫写寬宽寯㝦寵宠寶宝將将專专尋寻對对導导尷尴屆届屍尸屓屃屜屉屢屡層层屨屦屬属岡冈峴岘島岛峽峡崍崃崗岗崢峥崬岽嵐岚嵾㟥嶁嵝嶄崭嶇岖嶔嵚嶗崂嶠峤嶢峣嶧峄嶨峃嶮崄嶴岙嶸嵘嶺岭嶼屿" +
  "巋岿巒峦巔巅巰巯帥帅師师帳帐帶带幀帧幃帏幓㡎幗帼幘帻幟帜幣币幫帮幬帱幹干幺么幾几庫库廁厕廂厢廄厩廈厦廎庼廚厨廝厮廟庙廠厂廡庑廢废廣广廩廪廬庐廳厅弒弑弳弪張张強强彆别彈弹彌弥彎弯彙汇彞彝彠彟彥彦" +
  "彲彨後后徑径從从徠徕徹彻恆恒恥耻悅悦悞悮悵怅悶闷惡恶惱恼惲恽惻恻愛爱愜惬愨悫愴怆愷恺愾忾慄栗態态慍愠慘惨慚惭慟恸慣惯慤悫慪怄慫怂慮虑慳悭慶庆慺㥪憂忧憊惫憍㤭憐怜憑凭憒愦憖慭憚惮憤愤憫悯憮怃憲宪" +
  "憶忆懇恳應应懌怿懍懔懞蒙懟怼懣懑懤㤽懧㤖懨恹懲惩懶懒懷怀懸悬懺忏懼惧懾慑戀恋戇戆戔戋戧戗戩戬戱戯戲戏戶户拋抛挩捝挾挟捨舍捫扪捲卷掃扫掄抡掆㧏掗挜掙挣掛挂採采揀拣揚扬換换揮挥損损搖摇搗捣搵揾搶抢" +
  "摑掴摜掼摟搂摯挚摳抠摶抟摻掺撈捞撏挦撐撑撓挠撝㧑撟挢撣掸撥拨撫抚撲扑撳揿撻挞撾挝撿捡擁拥擄掳擇择擊击擋挡擓㧟擔担據据擠挤擥㧛擬拟擯摈擰拧擱搁擲掷擴扩擷撷擺摆擻擞擼撸擽㧰擾扰攄摅攆撵攏拢攔拦攖撄" +
  "攙搀攛撺攜携攝摄攢攒攣挛攤摊攪搅攬揽敗败敘叙敵敌數数斂敛斃毙斆敩斕斓斬斩斷断於于時时晉晋晝昼暈晕暉晖暘旸暢畅暫暂曄晔曆历曇昙曉晓曏向曖暧曠旷曨昽曬晒書书會会朧胧東东柵栅桿杆梔栀梘枧條条梟枭梲棁" +
  "棄弃棖枨棗枣棟栋棡㭎棧栈棲栖棶梾椏桠椲㭏楊杨楓枫楨桢業业極极榪杩榮荣榲榅榿桤構构槍枪槤梿槧椠槨椁槮椮槳桨槶椢槼椝樁桩樂乐樅枞樓楼標标樞枢樢㭤樣样樫㭴樳桪樸朴樹树樺桦樿椫橈桡橋桥機机橢椭橫横檁檩" +
  "檉柽檔档檜桧檟槚檢检檣樯檮梼檯台檳槟檸柠檻槛櫃柜櫓橹櫚榈櫛栉櫝椟櫞橼櫟栎櫥橱櫧槠櫨栌櫪枥櫫橥櫬榇櫱蘖櫳栊櫸榉櫻樱欄栏權权欏椤欒栾欖榄欞棂欽钦歐欧歟欤歡欢歲岁歷历歸归歿殁殘残殞殒殤殇殨㱮殫殚殮殓" +
  "殯殡殰㱩殲歼殺杀殻壳殼壳毀毁毆殴毿毵氂牦氈毡氌氇氣气氫氢氬氩氳氲決决沒没沖冲況况洶汹浹浃涇泾涼凉淚泪淥渌淪沦淵渊淶涞淺浅渙涣減减渢沨渦涡測测渾浑湊凑湞浈湯汤溈沩準准溝沟溫温溮浉溳涢滄沧滅灭滌涤" +
  "滎荥滬沪滯滞滲渗滸浒滻浐滾滚滿满漁渔漊溇漚沤漢汉漣涟漬渍漲涨漵溆漸渐漿浆潁颍潑泼潔洁潙沩潚㴋潛潜潤润潯浔潰溃潷滗潿涠澀涩澆浇澇涝澐沄澗涧澠渑澤泽澦滪澩泶澮浍澱淀澾㳠濁浊濃浓濄㳡濕湿濘泞濚溁濛蒙" +
  "濜浕濟济濤涛濧㳔濫滥濰潍濱滨濺溅濼泺濾滤瀂澛瀅滢瀆渎瀇㲿瀉泻瀏浏瀕濒瀘泸瀝沥瀟潇瀠潆瀦潴瀧泷瀨濑瀲潋瀾澜灃沣灄滠灑洒灕漓灘滩灝灏灣湾灤滦灧滟災灾為为烏乌烴烃無无煉炼煒炜煙烟煢茕煥焕煩烦煬炀煱㶽" +
  "熅煴熒荧熗炝熱热熲颎熾炽燁烨燈灯燒烧燙烫燜焖營营燦灿燭烛燴烩燶㶶燼烬燾焘爍烁爐炉爛烂爭争爲为爺爷爾尔牆墙牘牍牽牵犖荦犢犊犧牺狀状狹狭狽狈猙狰猶犹猻狲獁犸獄狱獅狮獎奖獨独獪狯獫猃獮狝獰狞獱㺍獲获" +
  "獵猎獷犷獸兽獺獭獻献獼猕玀猡現现琺珐琿珲瑋玮瑒玚瑣琐瑤瑶瑩莹瑪玛瑲玱璉琏璡琎璣玑璦瑷璫珰璯㻅環环璵玙璸瑸璽玺瓊琼瓏珑瓔璎瓚瓒甌瓯產产産产畝亩畢毕畫画異异當当疇畴疊叠痙痉痾疴瘂痖瘋疯瘍疡瘓痪瘞瘗" +
  "瘡疮瘧疟瘮瘆瘲疭瘺瘘瘻瘘療疗癆痨癇痫癉瘅癘疠癟瘪癢痒癤疖癥症癧疬癩癞癬癣癭瘿癮瘾癰痈癱瘫癲癫發发皚皑皰疱皸皲皺皱盜盗盞盏盡尽監监盤盘盧卢盪荡眥眦眾众睏困睜睁睞睐瞘眍瞜䁖瞞瞒瞶瞆瞼睑矇蒙矓眬矚瞩" +
  "矯矫硃朱硜硁硤硖硨砗硯砚碩硕碭砀碸砜確确碼码碽䂵磑硙磚砖磠硵磣碜磧碛磯矶磽硗磾䃅礄硚礆硷礎础礙碍礦矿礪砺礫砾礬矾礱砻祿禄禍祸禎祯禕祎禡祃禦御禪禅禮礼禰祢禱祷禿秃秈籼稅税稈秆稏䅉稟禀種种稱称穀谷" +
  "穇䅟穌稣積积穎颖穠秾穡穑穢秽穩稳穫获穭稆窩窝窪洼窮穷窯窑窵窎窶窭窺窥竄窜竅窍竇窦竈灶竊窃竪竖競竞筆笔筍笋筧笕筴䇲箋笺箏筝節节範范築筑篋箧篔筼篤笃篩筛篳筚簀箦簍篓簞箪簡简簣篑簫箫簹筜簽签簾帘籃篮" +
  "籌筹籔䉤籙箓籛篯籜箨籟籁籠笼籤签籩笾籪簖籬篱籮箩籲吁粵粤糝糁糞粪糧粮糲粝糴籴糶粜糹纟糾纠紀纪紂纣約约紅红紆纡紇纥紈纨紉纫紋纹納纳紐纽紓纾純纯紕纰紖纼紗纱紘纮紙纸級级紛纷紜纭紝纴紡纺紬䌷細细紱绂" +
  "紲绁紳绅紵纻紹绍紺绀紼绋紿绐絀绌終终組组絅䌹絆绊絎绗結结絕绝絛绦絝绔絞绞絡络絢绚給给絨绒絰绖統统絲丝絳绛絶绝絹绢綁绑綃绡綆绠綈绨綉绣綌绤綏绥綐䌼經经綜综綞缍綠绿綢绸綣绻綫线綬绶維维綯绹綰绾綱纲" +
  "網网綳绷綴缀綵䌽綸纶綹绺綺绮綻绽綽绰綾绫綿绵緄绲緇缁緊紧緋绯緑绿緒绪緓绬緔绱緗缃緘缄緙缂緝缉緞缎締缔緡缗緣缘緦缌編编緩缓緬缅緯纬緱缑緲缈練练緶缏緹缇緼缊縈萦縉缙縊缢縋缒縐绉縑缣縕缊縗缞縛缚縝缜" +
  "縞缟縟缛縣县縧绦縫缝縭缡縮缩縱纵縲缧縳䌸縵缦縶絷縷缕縹缥總总績绩繃绷繅缫繆缪繒缯織织繕缮繚缭繞绕繢缋繩绳繪绘繫系繭茧繮缰繯缳繰缲繳缴繸䍁繹绎繼继繽缤繾缱繿䍀纇颣纈缬纊纩續续纍累纏缠纓缨纔才纖纤" +
  "纘缵纜缆缽钵罃䓨罈坛罌罂罎坛罰罚罵骂罷罢羅罗羆罴羈羁羋芈羥羟義义習习翬翚翹翘翽翙耬耧耮耢聖圣聞闻聯联聰聪聲声聳耸聵聩聶聂職职聹聍聽听聾聋肅肃脅胁脈脉脛胫脫脱脹胀腎肾腖胨腡脶腦脑腫肿腳脚腸肠膃腽" +
  "膋䒿膕腘膚肤膞䏝膠胶膩腻膽胆膾脍膿脓臇䐪臉脸臍脐臏膑臘腊臚胪臟脏臠脔臢臜臨临臺台與与興兴舉举舊旧艙舱艤舣艦舰艫舻艱艰艷艳芻刍苧苎茲兹荊荆莊庄莖茎莢荚莧苋華华萇苌萊莱萬万萴荝萵莴葉叶葒荭葤荮葦苇" +
  "葯药葷荤蒓莼蒔莳蒞莅蒼苍蓀荪蓋盖蓮莲蓯苁蓴莼蓽荜蔔卜蔞蒌蔣蒋蔥葱蔦茑蔭荫蕁荨蕆蒇蕎荞蕒荬蕓芸蕕莸蕘荛蕢蒉蕩荡蕪芜蕭萧蕷蓣薀蕰薈荟薊蓟薌芗薑姜薔蔷薘荙薟莶薦荐薩萨薳䓕薴苧薵䓓薺荠藍蓝藎荩藝艺藥药" +
  "藪薮藭䓖藴蕴藶苈藹蔼藺蔺蘀萚蘄蕲蘆芦蘇苏蘊蕴蘚藓蘞蔹蘢茏蘺蓠蘿萝虆蔂處处虛虚虜虏號号虧亏虯虬蛺蛱蛻蜕蜆蚬蝕蚀蝟猬蝦虾蝸蜗螄蛳螞蚂螢萤螮䗖螻蝼螿螀蟄蛰蟈蝈蟎螨蟣虮蟬蝉蟯蛲蟲虫蟶蛏蟻蚁蠁蚃蠅蝇蠆虿" +
  "蠐蛴蠑蝾蠟蜡蠣蛎蠨蟏蠱蛊蠶蚕蠻蛮衆众衊蔑術术衕同衚胡衛卫衝冲衹只袞衮裊袅裏里補补裝装製制複复褌裈褘袆褲裤褳裢褸褛褻亵襇裥襌褝襏袯襖袄襝裣襠裆襤褴襪袜襯衬襲袭襴襕見见覎觃規规覓觅視视覘觇覡觋覥觍" +
  "覦觎親亲覬觊覯觏覲觐覷觑覺觉覽览覿觌觀观觴觞觶觯觸触訁讠訂订訃讣計计訊讯訌讧討讨訐讦訒讱訓训訕讪訖讫託讬記记訛讹訝讶訟讼訢䜣訣诀訥讷訩讻訪访設设許许訴诉訶诃診诊詁诂詆诋詎讵詐诈詒诒詔诏評评詖诐" +
  "詗诇詘诎詛诅詞词詡诩詢询詣诣試试詩诗詫诧詬诟詭诡詮诠詰诘話话該该詳详詵诜詼诙詿诖誄诔誅诛誆诓誇夸認认誑诳誒诶誕诞誘诱誚诮語语誠诚誡诫誣诬誤误誥诰誦诵誨诲說说説说誰谁課课誶谇誹诽誼谊誾訚調调諂谄" +
  "諄谆談谈諉诿請请諍诤諏诹諑诼諒谅論论諗谂諛谀諜谍諝谞諞谝諢诨諤谔諦谛諧谐諫谏諭谕諮谘諱讳諳谙諶谌諷讽諸诸諺谚諼谖諾诺謀谋謁谒謂谓謄誊謅诌謊谎謎谜謐谧謔谑謖谡謗谤謙谦謚谥講讲謝谢謠谣謡谣謨谟謫谪" +
  "謬谬謭谫謳讴謹谨謾谩證证譎谲譏讥譖谮識识譙谯譚谭譜谱譫谵譯译議议譴谴護护譼䛓譽誉讀读讅谉變变讋詟讌䜩讎雠讒谗讓让讕谰讖谶讜谠讞谳豈岂豎竖豐丰豬猪豶豮貓猫貙䝙貝贝貞贞貟贠負负財财貢贡貧贫貨货販贩" +
  "貪贪貫贯責责貯贮貰贳貲赀貳贰貴贵貶贬貸贷貺贶費费貼贴貽贻貿贸賀贺賁贲賂赂賃赁賄贿賅赅資资賈贾賊贼賑赈賒赊賓宾賕赇賙赒賚赉賜赐賞赏賠赔賡赓賢贤賣卖賤贱賦赋賧赕質质賫赍賭赌賰䞐賴赖賵赗賺赚賻赙購购" +
  "賽赛賾赜贄贽贅赘贇赟贈赠贊赞贋赝贍赡贏赢贐赆贔赑贖赎贗赝贛赣赬赪趕赶趙赵趨趋趲趱跡迹踐践踴踊蹌跄蹕跸蹣蹒蹺跷躂跶躉趸躊踌躋跻躍跃躎䟢躑踯躒跞躓踬躕蹰躚跹躡蹑躥蹿躦躜躪躏軀躯車车軋轧軌轨軍军軑轪" +
  "軒轩軔轫軛轭軟软軤轷軫轸軲轱軸轴軹轵軺轺軻轲軼轶軾轼較较輅辂輇辁輈辀載载輊轾輒辄輔辅輕轻輛辆輜辎輝辉輞辋輟辍輥辊輦辇輩辈輪轮輬辌輯辑輳辏輸输輻辐輼辒輾辗輿舆轀辒轂毂轄辖轅辕轆辘轉转轍辙轎轿轔辚" +
  "轟轰轡辔轢轹轤轳辦办辭辞辮辫辯辩農农迴回逕迳這这連连進进運运過过達达違违遙遥遜逊遞递遠远適适遲迟遷迁選选遺遗遼辽邁迈還还邇迩邊边邏逻邐逦郟郏郵邮鄆郓鄉乡鄒邹鄔邬鄖郧鄧邓鄭郑鄰邻鄲郸鄴邺鄶郐鄺邝" +
  "酇酂酈郦醖酝醜丑醞酝醟蒏醫医醬酱醱酦釀酿釁衅釃酾釅酽釋释釐厘釒钅釓钆釔钇釕钌釗钊釘钉釙钋針针釣钓釤钐釧钏釩钒釵钗釷钍釹钕釺钎釾䥺鈀钯鈁钫鈃钘鈄钭鈈钚鈉钠鈍钝鈎钩鈐钤鈑钣鈒钑鈔钞鈕钮鈞钧鈣钙鈥钬" +
  "鈦钛鈧钪鈮铌鈰铈鈳钶鈴铃鈷钴鈸钹鈹铍鈺钰鈽钸鈾铀鈿钿鉀钾鉅钜鉈铊鉉铉鉋铇鉍铋鉑铂鉕钷鉗钳鉚铆鉛铅鉞钺鉢钵鉦钲鉨鿭鉬钼鉭钽鉶铏鉸铰鉺铒鉻铬鉿铪銀银銃铳銅铜銍铚銑铣銓铨銖铢銘铭銚铫銛铦銜衔銠铑銣铷" +
  "銥铱銦铟銨铵銩铥銪铕銫铯銬铐銱铞銳锐銷销銹锈銻锑銼锉鋁铝鋃锒鋅锌鋇钡鋌铤鋏铗鋒锋鋙铻鋝锊鋟锓鋣铘鋤锄鋥锃鋦锔鋨锇鋩铓鋪铺鋭锐鋮铖鋯锆鋰锂鋱铽鋶锍鋸锯鋼钢錁锞錄录錆锖錇锫錈锩錏铔錐锥錒锕錕锟錘锤" +
  "錙锱錚铮錛锛錟锬錠锭錡锜錢钱錦锦錨锚錩锠錫锡錮锢錯错録录錳锰錸铼鍀锝鍁锨鍃锪鍆钔鍇锴鍈锳鍋锅鍍镀鍔锷鍘铡鍚钖鍛锻鍠锽鍤锸鍥锲鍩锘鍬锹鍰锾鍵键鍶锶鍺锗鎂镁鎄锿鎇镅鎊镑鎔镕鎖锁鎘镉鎛镈鎡镃鎢钨鎣蓥" +
  "鎦镏鎧铠鎩铩鎪锼鎬镐鎮镇鎰镒鎲镋鎳镍鎵镓鎶鿔鎸镌鎿镎鏃镞鏈链鏌镆鏍镙鏐镠鏑镝鏗铿鏘锵鏜镗鏝镘鏞镛鏟铲鏡镜鏢镖鏤镂鏨錾鏰镚鏵铧鏷镤鏹镪鏺䥽鏽锈鐃铙鐋铴鐐镣鐒铹鐓镦鐔镡鐘钟鐙镫鐝镢鐠镨鐥䦅鐦锎鐧锏" +
  "鐨镄鐮镰鐯䦃鐲镯鐳镭鐵铁鐶镮鐸铎鐺铛鐿镱鑄铸鑈鿭鑊镬鑌镔鑒鉴鑔镲鑕锧鑞镴鑠铄鑣镳鑥镥鑭镧鑰钥鑱镵鑲镶鑷镊鑹镩鑼锣鑾銮鑿凿钁䦆钂镋長长門门閂闩閃闪閆闫閈闬閉闭閌闶閎闳閏闰閑闲閒闲間间閔闵閘闸閡阂" +
  "閣阁閥阀閨闺閩闽閫阃閬阆閭闾閱阅閲阅閶阊閹阉閻阎閼阏閽阍閾阈閿阌闃阒闈闱闊阔闋阕闌阑闍阇闐阗闒阘闓闿闔阖闕阙闖闯關关闞阚闠阓闡阐闤阛闥闼阪坂陘陉陝陕陣阵陰阴陳陈陸陆陽阳隉陧隊队階阶隕陨際际隨随" +
  "險险隯陦隱隐隴陇隸隶隻只雋隽雖虽雙双雛雏雜杂雞鸡離离難难雲云電电霢霡霧雾霽霁靂雳靄霭靆叇靈灵靉叆靚靓靜静靦䩄靨靥鞀鼗鞏巩鞝绱鞦秋鞽鞒韁缰韃鞑韉鞯韋韦韌韧韍韨韓韩韙韪韜韬韞韫響响頁页頂顶頃顷項项" +
  "順顺頇顸須须頊顼頌颂頎颀頏颃預预頑顽頒颁頓顿頗颇領领頜颌頡颉頤颐頦颏頭头頮颒頰颊頲颋頴颕頷颔頸颈頹颓頻频頽颓顆颗題题額额顎颚顏颜顒颙顓颛顔颜顙颡顛颠類类顢颟顥颢顧顾顫颤顬颥顯显顰颦顱颅顳颞顴颧" +
  "風风颭飐颮飑颯飒颳刮颶飓颸飔颺飏颻飖颼飕飀飗飄飘飆飙飈飚飛飞飠饣飢饥飣饤飥饦飩饨飪饪飫饫飭饬飯饭飲饮飴饴飼饲飽饱飾饰飿饳餃饺餄饸餅饼餉饷養养餌饵餎饹餏饻餑饽餒馁餓饿餕馂餖饾餛馄餜馃餞饯餡馅館馆" +
  "餳饧餶馉餷馇餺馎餼饩餾馏餿馊饁馌饃馍饅馒饈馐饉馑饊馓饋馈饌馔饑饥饒饶饗飨饜餍饞馋饢馕馬马馭驭馮冯馱驮馳驰馴驯馹驲駁驳駐驻駑驽駒驹駔驵駕驾駘骀駙驸駛驶駝驼駟驷駡骂駢骈駭骇駰骃駱骆駸骎駿骏騁骋騂骍" +
  "騅骓騌骔騍骒騎骑騏骐騖骛騙骗騤骙騧䯄騫骞騭骘騮骝騰腾騶驺騷骚騸骟騾骡驀蓦驁骜驂骖驃骠驄骢驅驱驊骅驌骕驍骁驏骣驕骄驗验驚惊驛驿驟骤驢驴驤骧驥骥驦骦驪骊驫骉骯肮髏髅髒脏體体髕髌髖髋髮发鬆松鬍胡鬚须" +
  "鬢鬓鬥斗鬧闹鬩阋鬮阄鬱郁鬹鬶魎魉魘魇魚鱼魛鱽魢鱾魨鲀魯鲁魴鲂魷鱿魺鲄鮁鲅鮃鲆鮊鲌鮋鲉鮍鲏鮎鲇鮐鲐鮑鲍鮒鲋鮓鲊鮗鿴鮚鲒鮜鲘鮝鲞鮞鲕鮣䲟鮦鲖鮪鲔鮫鲛鮭鲑鮮鲜鮳鲓鮶鲪鮺鲝鯀鲧鯁鲠鯇鲩鯉鲤鯊鲨鯒鲬鯔鲻" +
  "鯕鲯鯖鲭鯗鲞鯛鲷鯝鲴鯡鲱鯢鲵鯤鲲鯧鲳鯨鲸鯪鲮鯫鲰鯰鲶鯴鲺鯷鳀鯽鲫鯿鳊鰁鳈鰂鲗鰃鳂鰆䲠鰈鲽鰉鳇鰌䲡鰍鳅鰏鲾鰐鳄鰒鳆鰓鳃鰛鳁鰜鳒鰟鳑鰠鳋鰣鲥鰥鳏鰧䲢鰨鳎鰩鳐鰭鳍鰮鳁鰱鲢鰲鳌鰳鳓鰵鳘鰷鲦鰹鲣鰺鲹鰻鳗" +
  "鰼鳛鰾鳔鱂鳉鱅鳙鱈鳕鱉鳖鱒鳟鱔鳝鱖鳜鱗鳞鱘鲟鱝鲼鱟鲎鱠鲙鱣鳣鱤鳡鱧鳢鱭鲚鱯鳠鱸鲈鱺鲡鳥鸟鳧凫鳩鸠鳬凫鳲鸤鳳凤鳴鸣鳶鸢鳾䴓鴆鸩鴇鸨鴉鸦鴒鸰鴕鸵鴛鸳鴝鸲鴞鸮鴟鸱鴣鸪鴦鸯鴨鸭鴯鸸鴰鸹鴴鸻鴷䴕鴻鸿鴿鸽" +
  "鵁䴔鵂鸺鵃鸼鵐鹀鵑鹃鵒鹆鵓鹁鵜鹈鵝鹅鵠鹄鵡鹉鵪鹌鵬鹏鵮鹐鵯鹎鵲鹊鵷鹓鵾鹍鶄䴖鶇鸫鶉鹑鶊鹒鶓鹋鶖鹙鶘鹕鶚鹗鶡鹖鶥鹛鶩鹜鶪䴗鶬鸧鶯莺鶲鹟鶴鹤鶹鹠鶺鹡鶻鹘鶼鹣鷀鹚鷁鹢鷂鹞鷄鸡鷈䴘鷉䴘鷊鹝鷓鹧鷖鹥鷗鸥" +
  "鷙鸷鷚鹨鷥鸶鷦鹪鷫鹔鷯鹩鷲鹫鷳鹇鷸鹬鷹鹰鷺鹭鷽鸴鸂㶉鸇鹯鸊䴙鸌鹱鸏鹲鸕鸬鸘鹴鸚鹦鸛鹳鸝鹂鸞鸾鹵卤鹹咸鹺鹾鹼硷鹽盐麗丽麥麦麩麸麴麹麵面麼么麽么黃黄黌黉點点黨党黲黪黴霉黶黡黷黩黽黾黿鼋鼂鼌鼉鼍鼕冬" +
  "鼴鼹齊齐齋斋齎赍齏齑齒齿齔龀齕龁齗龂齙龅齜龇齟龃齠龆齡龄齦龈齪龊齬龉齲龋齶腭齷龌龍龙龎厐龐庞龑䶮龔龚龕龛龜龟鿁䜤鿐䲤鿓鿒鿠鿟鿳鿸";
for (let i=0;i<pairs.length;i+=2) simple[pairs[i]]=pairs[i+1];
function simplify(value) {
  return String(value || "").replace(/[一-鿿]/g, c=>simple[c] || c);
}

function fold(s) {
  s = simplify(s);
  return (s.normalize ? s.normalize("NFKC") : s).toLowerCase()
    .replace(/[\s\-‐–—_.:·・"'!?,，。！？、【】「」『』《》()（）[\]\/|]+/g, "");
}

// Normalize equivalent keyboard widths only for keyword searches.
// The case and spelling of direct IDs and URLs are checked before this.
function searchText(s) {
  return s.replace(/[０-９Ａ-Ｚａ-ｚ]/g,c=>String.fromCharCode(c.charCodeAt(0)-65248))
    .replace(/\s+/g," ");
}

function variants(s) {
  s = simplify(s);
  return [/\blive\b|现场|現場|ライブ|라이브/i, /\bcover\b|翻唱|カバー|커버/i,
    /remix|混音|\bdj\b/i, /karaoke|instrumental|伴奏|off vocal/i,
    /slowed|降速|减速/i, /sped\s*up|加速/i, /reaction|解说|教程|解析|教学/i,
    /合集|playlist|完整版专辑|串烧|full album/i].map(r => r.test(s));
}

function cleanTitle(s) {
  return String(s || "")
    .replace(/\b(?:official\s*(?:music\s*)?(?:video|audio|mv)?|lyrics?(?:\s*video)?|MV|HD|HQ|4K|1080p)\b|官方(?:版)?|高音[質质]|高清|字幕/gi," ")
    .replace(/[(（【\[]\s*[)）】\]]/g," ").replace(/\s+/g," ").trim();
}

function ordered(query, items) {
  const tokens = query.split(/[\s/|]+/).map(fold).filter(Boolean);
  const target = fold(query), requested = variants(query);
  function score(x) {
    const title = fold(cleanTitle(x.title)), artist = fold(x.artist);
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
  return items.filter(x=>x.id && x.title).map((x,i)=>({x,i,s:score(x)}))
    .sort((a,b)=>b.s-a.s || a.i-b.i).map(r=>r.x)
    .filter(x=>!seen.has(String(x.id)) && seen.add(String(x.id)));
}

const autoLyric = (function(){
const requests = new Map();
let blockedUntil = 0;

async function lookup(name) {
  if (Date.now() < blockedUntil) return [];
  if (requests.has(name)) return requests.get(name);
  if (requests.size >= 12) return [];
  const task = http.get("https://lrclib.net/api/search", {
    params:{track_name:name}, timeout:2800,
    headers:{"Lrclib-Client":"JohnsonHu-MusicFree/4.1.0",accept:"application/json"}
  }).then(r=>Array.isArray(r.data) ? r.data : []).catch(e=>{
    if (e.response && e.response.status === 429) {
      const after = e.response.headers && e.response.headers["retry-after"];
      blockedUntil = Date.now() + Math.max(1000,Number(after)*1000 || Date.parse(after)-Date.now() || 60000);
    }
    return [];
  });
  requests.set(name,task);
  try { return await task; } finally { requests.delete(name); }
}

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
    const ticks = Math.round(entry.time);

    return (
      "[" +
      String(Math.floor(ticks / 60000)).padStart(2, "0") +
      ":" +
      String(Math.floor(ticks % 60000 / 1000)).padStart(2, "0") +
      "." +
      String(ticks % 1000).padStart(3, "0").replace(/(\d\d)0$/, "$1") +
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

async function autoLyric(item) {
  const opts = typeof env !== "undefined" && env.getUserVariables ? env.getUserVariables() || {} : {};
  if (!item || /^(false|0|off)$/i.test(String(opts.autoLyric).trim())) return null;
  const title = cleanTitle(item.title), length = Number(item.duration);
  if (!title || !(length > 0)) return null;
  const credit = String(item.artist || "").replace(/\s*-\s*Topic$/i, "");
  const quote = title.match(/[《「『]([^》」』]+)[》」』]/);
  const parts = title.split(/\s+[-–—|]\s+/);
  const basic = title.replace(/[(（【][^()（）【】]*[)）】]/g," ").trim();
  const names = [item.alias, quote && quote[1], parts[1], parts[0], basic, title]
    .filter((x,i,a)=>x && x.length<=110 && a.indexOf(x)===i);
  const tags = Array.isArray(item.tags) ? item.tags : [];
  const hint = tags.find(t => typeof t==="string" && fold(t).length>=3 && fold(basic).includes(fold(t)));
  if (hint && !names.includes(hint)) names.splice(1,0,hint);
  const flags = variants(title);
  const offset = Math.max(-60000,Math.min(60000,Number(opts.offsetMs)||0));
  let plain = null;
  for (const name of names.slice(0,3)) {
    const hits = [];
    for (const rec of await lookup(name)) {
      if (!rec || rec.instrumental || fold(rec.trackName)!==fold(name)) continue;
      const diff = Math.abs(Number(rec.duration)-length);
      const artist = fold(rec.artistName);
      const known = artist && (artist===fold(credit) ||
        (artist!==fold(name) && (parts.some(x=>fold(x)===artist) ||
          (artist.length>=2 && fold(title).replace(fold(name),"").includes(artist)))));
      if (!known || !(diff <= 3)) continue;
      const edition = variants(rec.trackName + " " + (rec.albumName || ""));
      if (flags.some((v,i)=>i<6 && v!==edition[i])) continue;
      const raw = parseLrc(rec.syncedLyrics,0);
      if (raw.valid && raw.last > length+2) continue;
      const album = !!item.album && fold(item.album)===fold(rec.albumName);
      const text = typeof rec.plainLyrics==="string" && rec.plainLyrics.length<=250000 && rec.plainLyrics.trim();
      if (raw.valid || text) hits.push({artist,album,diff,raw,rec,text});
    }
    if (new Set(hits.map(h=>h.artist)).size > 1) return null;
    hits.sort((a,b)=>Number(b.raw.valid)-Number(a.raw.valid) ||
      Number(b.album)-Number(a.album) || a.diff-b.diff || b.raw.lines-a.raw.lines);
    const best = hits[0];
    if (!best) continue;
    if (best.raw.valid) return {rawLrc:offset ? parseLrc(best.rec.syncedLyrics,offset).text : best.raw.text};
    if (!plain) plain = {rawLrc:best.text};
  }
  return plain;
}
return autoLyric;
})();

module.exports = {
  userVariables: [
    {key:"saveSpace",name:"节省存储空间",hint:"默认优先原生 MP3，其次纯音频 M4A。同格式按 App 音质选择。需要时回退小档视频，填 false 恢复音质优先"},
    {key:"biliFallback",name:"缺地址时匹配 bilibili 同曲",hint:"默认开启，会发送公开歌手和歌名。播放和下载都可能来自 bilibili，填 false 关闭"},
    {key:"preferLow",name:"仅 YouTube 优先低档",hint:"默认关闭。若仍只有低档可用，填 true。影响本插件播放与下载"},
    {key:"allowMuxed",name:"无纯音频时使用带声音的 MP4",hint:"默认开启，可能增加流量或下载视频，填写 false 关闭"},
    {key:"autoLyric",name:"自动向 LRCLIB 查询歌词",hint:"默认开启，填 false 关闭插件查询"},
    {key:"offsetMs",name:"歌词延后毫秒数",hint:"例如 500 或 -500"}
  ],
  getLyric: autoLyric,
  platform: "Youtube",
  description: "优先原生 MP3，其次纯音频 M4A，视频回退优先小文件。saveSpace 填 false 恢复原顺序。缺地址时可从 bilibili 匹配同曲播放或下载，可能含视频。关闭请填 biliFallback=false。登录或验证请用官方入口，外部登录不会授权插件。",
  author: "Johnson Hu",
  version: "4.5.1",
  srcUrl: "https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/plugins/Youtube.js",
  appVersion: ">=1.0.0",
  cacheControl: "no-store",
  primaryKey: ["id"],
  supportedSearchType: ["music"],
  search: search,
  getMediaSource: getMediaSource,
  importMusicItem: importMusicItem
};

return module.exports;
}
function loadL(module,require,env){
"use strict";

const ax = require("axios");
const axios = ax.default || ax;
const ROOT = "https://lrclib.net";

const headers = {
  "user-agent":
    "JohnsonHu-MusicFree-LRCLIB/3.1.1 " +
    "(https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu)",
  accept: "application/json",
  "Lrclib-Client":
    "JohnsonHu-MusicFree-LRCLIB/3.1.1 " +
    "(https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu)",
};

const inflight = new Map();
let queue = Promise.resolve();
let nextRequestAt = 0;
let blockedUntil = 0;

const cache = new Map();
const recordsCache = new Map();

function remember(record) {
  if (!record || record.id == null) return;

  if (recordsCache.size >= 80) {
    recordsCache.delete(recordsCache.keys().next().value);
  }

  recordsCache.set(String(record.id), {
    record: record,
    expires: Date.now() + 1800000,
  });
}

function settings() {
  const values =
    typeof env !== "undefined" &&
    typeof env.getUserVariables === "function"
      ? env.getUserVariables() || {}
      : {};

  return {
    artist: String(values.artist || "").trim(),
    duration: seconds(values.duration),
    offset: Math.max(
      -60000,
      Math.min(60000, Number(values.offsetMs) || 0)
    ),
    plain: /^(true|1|yes)$/i.test(
      String(values.plainFallback == null ? "true" : values.plainFallback)
    ),
  };
}

function seconds(value) {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? value : 0;
  }

  value = String(value || "").trim();

  if (/^\d+(?:\.\d+)?$/.test(value)) {
    return Number(value);
  }

  if (/^\d{1,3}:[0-5]\d$/.test(value)) {
    const parts = value.split(":");
    return Number(parts[0]) * 60 + Number(parts[1]);
  }

  return 0;
}

/* Unihan 17.0, kSimplifiedVariant, unambiguous BMP pairs for search only.
UNICODE LICENSE V3

COPYRIGHT AND PERMISSION NOTICE

Copyright © 1991-2026 Unicode, Inc.

NOTICE TO USER: Carefully read the following legal agreement. BY
DOWNLOADING, INSTALLING, COPYING OR OTHERWISE USING DATA FILES, AND/OR
SOFTWARE, YOU UNEQUIVOCALLY ACCEPT, AND AGREE TO BE BOUND BY, ALL OF THE
TERMS AND CONDITIONS OF THIS AGREEMENT. IF YOU DO NOT AGREE, DO NOT
DOWNLOAD, INSTALL, COPY, DISTRIBUTE OR USE THE DATA FILES OR SOFTWARE.

Permission is hereby granted, free of charge, to any person obtaining a
copy of data files and any associated documentation (the "Data Files") or
software and any associated documentation (the "Software") to deal in the
Data Files or Software without restriction, including without limitation
the rights to use, copy, modify, merge, publish, distribute, and/or sell
copies of the Data Files or Software, and to permit persons to whom the
Data Files or Software are furnished to do so, provided that either (a)
this copyright and permission notice appear with all copies of the Data
Files or Software, or (b) this copyright and permission notice appear in
associated Documentation.

THE DATA FILES AND SOFTWARE ARE PROVIDED "AS IS", WITHOUT WARRANTY OF ANY
KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT OF
THIRD PARTY RIGHTS.

IN NO EVENT SHALL THE COPYRIGHT HOLDER OR HOLDERS INCLUDED IN THIS NOTICE
BE LIABLE FOR ANY CLAIM, OR ANY SPECIAL INDIRECT OR CONSEQUENTIAL DAMAGES,
OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS,
WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION,
ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THE DATA
FILES OR SOFTWARE.

Except as contained in this notice, the name of a copyright holder shall
not be used in advertising or otherwise to promote the sale, use or other
dealings in these Data Files or Software without prior written
authorization of the copyright holder.
*/
const simple = Object.create(null);
const pairs =
  "丟丢並并亂乱亞亚佇伫併并來来侖仑侶侣俁俣係系俔伣俠侠俥伡倀伥倆俩倈俫倉仓個个們们倫伦倲㑈偉伟偑㐽側侧偵侦偽伪傌㐷傑杰傖伧傘伞備备傢家傭佣傯偬傳传傴伛債债傷伤傾倾僂偻僅仅僉佥僑侨僕仆僞伪僥侥僨偾" +
  "價价儀仪儁㑺儂侬億亿儈侩儉俭儐傧儔俦儕侪儘尽償偿優优儲储儷俪儸㑩儺傩儻傥儼俨兌兑兒儿兗兖內内兩两冊册冪幂凈净凍冻凜凛凱凯別别刪删剄刭則则剋克剎刹剗刬剛刚剝剥剮剐剴剀創创劃划劇剧劉刘劊刽劌刿劍剑" +
  "劏㓥劑剂劚㔉勁劲動动務务勛勋勝胜勞劳勢势勩勚勱劢勵励勸劝勻匀匭匦匯汇匱匮區区協协卻却厙厍厠厕厭厌厲厉厴厣參参叄叁叢丛吒咤吳吴吶呐呂吕咼呙員员唄呗唚吣問问啓启啞哑啟启啢唡喎㖞喚唤喪丧喬乔單单喲哟" +
  "嗆呛嗇啬嗊唝嗎吗嗚呜嗩唢嗶哔嘆叹嘍喽嘓啯嘔呕嘖啧嘗尝嘜唛嘩哗嘮唠嘯啸嘰叽嘵哓嘸呒嘽啴噓嘘噚㖊噝咝噠哒噥哝噦哕噯嗳噲哙噴喷噸吨嚀咛嚇吓嚌哜嚕噜嚙啮嚦呖嚨咙嚮向嚲亸嚳喾嚴严嚶嘤囀啭囁嗫囂嚣囅冁囈呓" +
  "囉啰囌苏囑嘱囪囱圇囵國国圍围園园圓圆圖图團团垵埯垻坝埡垭埰采執执堅坚堊垩堖垴堝埚堯尧報报場场塊块塋茔塏垲塒埘塗涂塢坞塤埙塵尘塹堑墊垫墜坠墮堕墳坟墶垯墻墙墾垦壇坛壋垱壓压壘垒壙圹壚垆壞坏壟垄壠垅" +
  "壢坜壩坝壪塆壯壮壺壶壼壸壽寿夠够夢梦夾夹奐奂奧奥奩奁奪夺奮奋奼姹妝妆姍姗姦奸娛娱婁娄婦妇婭娅媧娲媯妫媰㛀媼媪媽妈嫗妪嫵妩嫻娴嫿婳嬀妫嬃媭嬈娆嬋婵嬌娇嬙嫱嬡嫒嬤嬷嬪嫔嬰婴嬸婶孋㛤孌娈孫孙學学孿孪" +
  "宮宫寢寝實实寧宁審审寫写寬宽寯㝦寵宠寶宝將将專专尋寻對对導导尷尴屆届屍尸屓屃屜屉屢屡層层屨屦屬属岡冈峴岘島岛峽峡崍崃崗岗崢峥崬岽嵐岚嵾㟥嶁嵝嶄崭嶇岖嶔嵚嶗崂嶠峤嶢峣嶧峄嶨峃嶮崄嶴岙嶸嵘嶺岭嶼屿" +
  "巋岿巒峦巔巅巰巯帥帅師师帳帐帶带幀帧幃帏幓㡎幗帼幘帻幟帜幣币幫帮幬帱幹干幺么幾几庫库廁厕廂厢廄厩廈厦廎庼廚厨廝厮廟庙廠厂廡庑廢废廣广廩廪廬庐廳厅弒弑弳弪張张強强彆别彈弹彌弥彎弯彙汇彞彝彠彟彥彦" +
  "彲彨後后徑径從从徠徕徹彻恆恒恥耻悅悦悞悮悵怅悶闷惡恶惱恼惲恽惻恻愛爱愜惬愨悫愴怆愷恺愾忾慄栗態态慍愠慘惨慚惭慟恸慣惯慤悫慪怄慫怂慮虑慳悭慶庆慺㥪憂忧憊惫憍㤭憐怜憑凭憒愦憖慭憚惮憤愤憫悯憮怃憲宪" +
  "憶忆懇恳應应懌怿懍懔懞蒙懟怼懣懑懤㤽懧㤖懨恹懲惩懶懒懷怀懸悬懺忏懼惧懾慑戀恋戇戆戔戋戧戗戩戬戱戯戲戏戶户拋抛挩捝挾挟捨舍捫扪捲卷掃扫掄抡掆㧏掗挜掙挣掛挂採采揀拣揚扬換换揮挥損损搖摇搗捣搵揾搶抢" +
  "摑掴摜掼摟搂摯挚摳抠摶抟摻掺撈捞撏挦撐撑撓挠撝㧑撟挢撣掸撥拨撫抚撲扑撳揿撻挞撾挝撿捡擁拥擄掳擇择擊击擋挡擓㧟擔担據据擠挤擥㧛擬拟擯摈擰拧擱搁擲掷擴扩擷撷擺摆擻擞擼撸擽㧰擾扰攄摅攆撵攏拢攔拦攖撄" +
  "攙搀攛撺攜携攝摄攢攒攣挛攤摊攪搅攬揽敗败敘叙敵敌數数斂敛斃毙斆敩斕斓斬斩斷断於于時时晉晋晝昼暈晕暉晖暘旸暢畅暫暂曄晔曆历曇昙曉晓曏向曖暧曠旷曨昽曬晒書书會会朧胧東东柵栅桿杆梔栀梘枧條条梟枭梲棁" +
  "棄弃棖枨棗枣棟栋棡㭎棧栈棲栖棶梾椏桠椲㭏楊杨楓枫楨桢業业極极榪杩榮荣榲榅榿桤構构槍枪槤梿槧椠槨椁槮椮槳桨槶椢槼椝樁桩樂乐樅枞樓楼標标樞枢樢㭤樣样樫㭴樳桪樸朴樹树樺桦樿椫橈桡橋桥機机橢椭橫横檁檩" +
  "檉柽檔档檜桧檟槚檢检檣樯檮梼檯台檳槟檸柠檻槛櫃柜櫓橹櫚榈櫛栉櫝椟櫞橼櫟栎櫥橱櫧槠櫨栌櫪枥櫫橥櫬榇櫱蘖櫳栊櫸榉櫻樱欄栏權权欏椤欒栾欖榄欞棂欽钦歐欧歟欤歡欢歲岁歷历歸归歿殁殘残殞殒殤殇殨㱮殫殚殮殓" +
  "殯殡殰㱩殲歼殺杀殻壳殼壳毀毁毆殴毿毵氂牦氈毡氌氇氣气氫氢氬氩氳氲決决沒没沖冲況况洶汹浹浃涇泾涼凉淚泪淥渌淪沦淵渊淶涞淺浅渙涣減减渢沨渦涡測测渾浑湊凑湞浈湯汤溈沩準准溝沟溫温溮浉溳涢滄沧滅灭滌涤" +
  "滎荥滬沪滯滞滲渗滸浒滻浐滾滚滿满漁渔漊溇漚沤漢汉漣涟漬渍漲涨漵溆漸渐漿浆潁颍潑泼潔洁潙沩潚㴋潛潜潤润潯浔潰溃潷滗潿涠澀涩澆浇澇涝澐沄澗涧澠渑澤泽澦滪澩泶澮浍澱淀澾㳠濁浊濃浓濄㳡濕湿濘泞濚溁濛蒙" +
  "濜浕濟济濤涛濧㳔濫滥濰潍濱滨濺溅濼泺濾滤瀂澛瀅滢瀆渎瀇㲿瀉泻瀏浏瀕濒瀘泸瀝沥瀟潇瀠潆瀦潴瀧泷瀨濑瀲潋瀾澜灃沣灄滠灑洒灕漓灘滩灝灏灣湾灤滦灧滟災灾為为烏乌烴烃無无煉炼煒炜煙烟煢茕煥焕煩烦煬炀煱㶽" +
  "熅煴熒荧熗炝熱热熲颎熾炽燁烨燈灯燒烧燙烫燜焖營营燦灿燭烛燴烩燶㶶燼烬燾焘爍烁爐炉爛烂爭争爲为爺爷爾尔牆墙牘牍牽牵犖荦犢犊犧牺狀状狹狭狽狈猙狰猶犹猻狲獁犸獄狱獅狮獎奖獨独獪狯獫猃獮狝獰狞獱㺍獲获" +
  "獵猎獷犷獸兽獺獭獻献獼猕玀猡現现琺珐琿珲瑋玮瑒玚瑣琐瑤瑶瑩莹瑪玛瑲玱璉琏璡琎璣玑璦瑷璫珰璯㻅環环璵玙璸瑸璽玺瓊琼瓏珑瓔璎瓚瓒甌瓯產产産产畝亩畢毕畫画異异當当疇畴疊叠痙痉痾疴瘂痖瘋疯瘍疡瘓痪瘞瘗" +
  "瘡疮瘧疟瘮瘆瘲疭瘺瘘瘻瘘療疗癆痨癇痫癉瘅癘疠癟瘪癢痒癤疖癥症癧疬癩癞癬癣癭瘿癮瘾癰痈癱瘫癲癫發发皚皑皰疱皸皲皺皱盜盗盞盏盡尽監监盤盘盧卢盪荡眥眦眾众睏困睜睁睞睐瞘眍瞜䁖瞞瞒瞶瞆瞼睑矇蒙矓眬矚瞩" +
  "矯矫硃朱硜硁硤硖硨砗硯砚碩硕碭砀碸砜確确碼码碽䂵磑硙磚砖磠硵磣碜磧碛磯矶磽硗磾䃅礄硚礆硷礎础礙碍礦矿礪砺礫砾礬矾礱砻祿禄禍祸禎祯禕祎禡祃禦御禪禅禮礼禰祢禱祷禿秃秈籼稅税稈秆稏䅉稟禀種种稱称穀谷" +
  "穇䅟穌稣積积穎颖穠秾穡穑穢秽穩稳穫获穭稆窩窝窪洼窮穷窯窑窵窎窶窭窺窥竄窜竅窍竇窦竈灶竊窃竪竖競竞筆笔筍笋筧笕筴䇲箋笺箏筝節节範范築筑篋箧篔筼篤笃篩筛篳筚簀箦簍篓簞箪簡简簣篑簫箫簹筜簽签簾帘籃篮" +
  "籌筹籔䉤籙箓籛篯籜箨籟籁籠笼籤签籩笾籪簖籬篱籮箩籲吁粵粤糝糁糞粪糧粮糲粝糴籴糶粜糹纟糾纠紀纪紂纣約约紅红紆纡紇纥紈纨紉纫紋纹納纳紐纽紓纾純纯紕纰紖纼紗纱紘纮紙纸級级紛纷紜纭紝纴紡纺紬䌷細细紱绂" +
  "紲绁紳绅紵纻紹绍紺绀紼绋紿绐絀绌終终組组絅䌹絆绊絎绗結结絕绝絛绦絝绔絞绞絡络絢绚給给絨绒絰绖統统絲丝絳绛絶绝絹绢綁绑綃绡綆绠綈绨綉绣綌绤綏绥綐䌼經经綜综綞缍綠绿綢绸綣绻綫线綬绶維维綯绹綰绾綱纲" +
  "網网綳绷綴缀綵䌽綸纶綹绺綺绮綻绽綽绰綾绫綿绵緄绲緇缁緊紧緋绯緑绿緒绪緓绬緔绱緗缃緘缄緙缂緝缉緞缎締缔緡缗緣缘緦缌編编緩缓緬缅緯纬緱缑緲缈練练緶缏緹缇緼缊縈萦縉缙縊缢縋缒縐绉縑缣縕缊縗缞縛缚縝缜" +
  "縞缟縟缛縣县縧绦縫缝縭缡縮缩縱纵縲缧縳䌸縵缦縶絷縷缕縹缥總总績绩繃绷繅缫繆缪繒缯織织繕缮繚缭繞绕繢缋繩绳繪绘繫系繭茧繮缰繯缳繰缲繳缴繸䍁繹绎繼继繽缤繾缱繿䍀纇颣纈缬纊纩續续纍累纏缠纓缨纔才纖纤" +
  "纘缵纜缆缽钵罃䓨罈坛罌罂罎坛罰罚罵骂罷罢羅罗羆罴羈羁羋芈羥羟義义習习翬翚翹翘翽翙耬耧耮耢聖圣聞闻聯联聰聪聲声聳耸聵聩聶聂職职聹聍聽听聾聋肅肃脅胁脈脉脛胫脫脱脹胀腎肾腖胨腡脶腦脑腫肿腳脚腸肠膃腽" +
  "膋䒿膕腘膚肤膞䏝膠胶膩腻膽胆膾脍膿脓臇䐪臉脸臍脐臏膑臘腊臚胪臟脏臠脔臢臜臨临臺台與与興兴舉举舊旧艙舱艤舣艦舰艫舻艱艰艷艳芻刍苧苎茲兹荊荆莊庄莖茎莢荚莧苋華华萇苌萊莱萬万萴荝萵莴葉叶葒荭葤荮葦苇" +
  "葯药葷荤蒓莼蒔莳蒞莅蒼苍蓀荪蓋盖蓮莲蓯苁蓴莼蓽荜蔔卜蔞蒌蔣蒋蔥葱蔦茑蔭荫蕁荨蕆蒇蕎荞蕒荬蕓芸蕕莸蕘荛蕢蒉蕩荡蕪芜蕭萧蕷蓣薀蕰薈荟薊蓟薌芗薑姜薔蔷薘荙薟莶薦荐薩萨薳䓕薴苧薵䓓薺荠藍蓝藎荩藝艺藥药" +
  "藪薮藭䓖藴蕴藶苈藹蔼藺蔺蘀萚蘄蕲蘆芦蘇苏蘊蕴蘚藓蘞蔹蘢茏蘺蓠蘿萝虆蔂處处虛虚虜虏號号虧亏虯虬蛺蛱蛻蜕蜆蚬蝕蚀蝟猬蝦虾蝸蜗螄蛳螞蚂螢萤螮䗖螻蝼螿螀蟄蛰蟈蝈蟎螨蟣虮蟬蝉蟯蛲蟲虫蟶蛏蟻蚁蠁蚃蠅蝇蠆虿" +
  "蠐蛴蠑蝾蠟蜡蠣蛎蠨蟏蠱蛊蠶蚕蠻蛮衆众衊蔑術术衕同衚胡衛卫衝冲衹只袞衮裊袅裏里補补裝装製制複复褌裈褘袆褲裤褳裢褸褛褻亵襇裥襌褝襏袯襖袄襝裣襠裆襤褴襪袜襯衬襲袭襴襕見见覎觃規规覓觅視视覘觇覡觋覥觍" +
  "覦觎親亲覬觊覯觏覲觐覷觑覺觉覽览覿觌觀观觴觞觶觯觸触訁讠訂订訃讣計计訊讯訌讧討讨訐讦訒讱訓训訕讪訖讫託讬記记訛讹訝讶訟讼訢䜣訣诀訥讷訩讻訪访設设許许訴诉訶诃診诊詁诂詆诋詎讵詐诈詒诒詔诏評评詖诐" +
  "詗诇詘诎詛诅詞词詡诩詢询詣诣試试詩诗詫诧詬诟詭诡詮诠詰诘話话該该詳详詵诜詼诙詿诖誄诔誅诛誆诓誇夸認认誑诳誒诶誕诞誘诱誚诮語语誠诚誡诫誣诬誤误誥诰誦诵誨诲說说説说誰谁課课誶谇誹诽誼谊誾訚調调諂谄" +
  "諄谆談谈諉诿請请諍诤諏诹諑诼諒谅論论諗谂諛谀諜谍諝谞諞谝諢诨諤谔諦谛諧谐諫谏諭谕諮谘諱讳諳谙諶谌諷讽諸诸諺谚諼谖諾诺謀谋謁谒謂谓謄誊謅诌謊谎謎谜謐谧謔谑謖谡謗谤謙谦謚谥講讲謝谢謠谣謡谣謨谟謫谪" +
  "謬谬謭谫謳讴謹谨謾谩證证譎谲譏讥譖谮識识譙谯譚谭譜谱譫谵譯译議议譴谴護护譼䛓譽誉讀读讅谉變变讋詟讌䜩讎雠讒谗讓让讕谰讖谶讜谠讞谳豈岂豎竖豐丰豬猪豶豮貓猫貙䝙貝贝貞贞貟贠負负財财貢贡貧贫貨货販贩" +
  "貪贪貫贯責责貯贮貰贳貲赀貳贰貴贵貶贬貸贷貺贶費费貼贴貽贻貿贸賀贺賁贲賂赂賃赁賄贿賅赅資资賈贾賊贼賑赈賒赊賓宾賕赇賙赒賚赉賜赐賞赏賠赔賡赓賢贤賣卖賤贱賦赋賧赕質质賫赍賭赌賰䞐賴赖賵赗賺赚賻赙購购" +
  "賽赛賾赜贄贽贅赘贇赟贈赠贊赞贋赝贍赡贏赢贐赆贔赑贖赎贗赝贛赣赬赪趕赶趙赵趨趋趲趱跡迹踐践踴踊蹌跄蹕跸蹣蹒蹺跷躂跶躉趸躊踌躋跻躍跃躎䟢躑踯躒跞躓踬躕蹰躚跹躡蹑躥蹿躦躜躪躏軀躯車车軋轧軌轨軍军軑轪" +
  "軒轩軔轫軛轭軟软軤轷軫轸軲轱軸轴軹轵軺轺軻轲軼轶軾轼較较輅辂輇辁輈辀載载輊轾輒辄輔辅輕轻輛辆輜辎輝辉輞辋輟辍輥辊輦辇輩辈輪轮輬辌輯辑輳辏輸输輻辐輼辒輾辗輿舆轀辒轂毂轄辖轅辕轆辘轉转轍辙轎轿轔辚" +
  "轟轰轡辔轢轹轤轳辦办辭辞辮辫辯辩農农迴回逕迳這这連连進进運运過过達达違违遙遥遜逊遞递遠远適适遲迟遷迁選选遺遗遼辽邁迈還还邇迩邊边邏逻邐逦郟郏郵邮鄆郓鄉乡鄒邹鄔邬鄖郧鄧邓鄭郑鄰邻鄲郸鄴邺鄶郐鄺邝" +
  "酇酂酈郦醖酝醜丑醞酝醟蒏醫医醬酱醱酦釀酿釁衅釃酾釅酽釋释釐厘釒钅釓钆釔钇釕钌釗钊釘钉釙钋針针釣钓釤钐釧钏釩钒釵钗釷钍釹钕釺钎釾䥺鈀钯鈁钫鈃钘鈄钭鈈钚鈉钠鈍钝鈎钩鈐钤鈑钣鈒钑鈔钞鈕钮鈞钧鈣钙鈥钬" +
  "鈦钛鈧钪鈮铌鈰铈鈳钶鈴铃鈷钴鈸钹鈹铍鈺钰鈽钸鈾铀鈿钿鉀钾鉅钜鉈铊鉉铉鉋铇鉍铋鉑铂鉕钷鉗钳鉚铆鉛铅鉞钺鉢钵鉦钲鉨鿭鉬钼鉭钽鉶铏鉸铰鉺铒鉻铬鉿铪銀银銃铳銅铜銍铚銑铣銓铨銖铢銘铭銚铫銛铦銜衔銠铑銣铷" +
  "銥铱銦铟銨铵銩铥銪铕銫铯銬铐銱铞銳锐銷销銹锈銻锑銼锉鋁铝鋃锒鋅锌鋇钡鋌铤鋏铗鋒锋鋙铻鋝锊鋟锓鋣铘鋤锄鋥锃鋦锔鋨锇鋩铓鋪铺鋭锐鋮铖鋯锆鋰锂鋱铽鋶锍鋸锯鋼钢錁锞錄录錆锖錇锫錈锩錏铔錐锥錒锕錕锟錘锤" +
  "錙锱錚铮錛锛錟锬錠锭錡锜錢钱錦锦錨锚錩锠錫锡錮锢錯错録录錳锰錸铼鍀锝鍁锨鍃锪鍆钔鍇锴鍈锳鍋锅鍍镀鍔锷鍘铡鍚钖鍛锻鍠锽鍤锸鍥锲鍩锘鍬锹鍰锾鍵键鍶锶鍺锗鎂镁鎄锿鎇镅鎊镑鎔镕鎖锁鎘镉鎛镈鎡镃鎢钨鎣蓥" +
  "鎦镏鎧铠鎩铩鎪锼鎬镐鎮镇鎰镒鎲镋鎳镍鎵镓鎶鿔鎸镌鎿镎鏃镞鏈链鏌镆鏍镙鏐镠鏑镝鏗铿鏘锵鏜镗鏝镘鏞镛鏟铲鏡镜鏢镖鏤镂鏨錾鏰镚鏵铧鏷镤鏹镪鏺䥽鏽锈鐃铙鐋铴鐐镣鐒铹鐓镦鐔镡鐘钟鐙镫鐝镢鐠镨鐥䦅鐦锎鐧锏" +
  "鐨镄鐮镰鐯䦃鐲镯鐳镭鐵铁鐶镮鐸铎鐺铛鐿镱鑄铸鑈鿭鑊镬鑌镔鑒鉴鑔镲鑕锧鑞镴鑠铄鑣镳鑥镥鑭镧鑰钥鑱镵鑲镶鑷镊鑹镩鑼锣鑾銮鑿凿钁䦆钂镋長长門门閂闩閃闪閆闫閈闬閉闭閌闶閎闳閏闰閑闲閒闲間间閔闵閘闸閡阂" +
  "閣阁閥阀閨闺閩闽閫阃閬阆閭闾閱阅閲阅閶阊閹阉閻阎閼阏閽阍閾阈閿阌闃阒闈闱闊阔闋阕闌阑闍阇闐阗闒阘闓闿闔阖闕阙闖闯關关闞阚闠阓闡阐闤阛闥闼阪坂陘陉陝陕陣阵陰阴陳陈陸陆陽阳隉陧隊队階阶隕陨際际隨随" +
  "險险隯陦隱隐隴陇隸隶隻只雋隽雖虽雙双雛雏雜杂雞鸡離离難难雲云電电霢霡霧雾霽霁靂雳靄霭靆叇靈灵靉叆靚靓靜静靦䩄靨靥鞀鼗鞏巩鞝绱鞦秋鞽鞒韁缰韃鞑韉鞯韋韦韌韧韍韨韓韩韙韪韜韬韞韫響响頁页頂顶頃顷項项" +
  "順顺頇顸須须頊顼頌颂頎颀頏颃預预頑顽頒颁頓顿頗颇領领頜颌頡颉頤颐頦颏頭头頮颒頰颊頲颋頴颕頷颔頸颈頹颓頻频頽颓顆颗題题額额顎颚顏颜顒颙顓颛顔颜顙颡顛颠類类顢颟顥颢顧顾顫颤顬颥顯显顰颦顱颅顳颞顴颧" +
  "風风颭飐颮飑颯飒颳刮颶飓颸飔颺飏颻飖颼飕飀飗飄飘飆飙飈飚飛飞飠饣飢饥飣饤飥饦飩饨飪饪飫饫飭饬飯饭飲饮飴饴飼饲飽饱飾饰飿饳餃饺餄饸餅饼餉饷養养餌饵餎饹餏饻餑饽餒馁餓饿餕馂餖饾餛馄餜馃餞饯餡馅館馆" +
  "餳饧餶馉餷馇餺馎餼饩餾馏餿馊饁馌饃馍饅馒饈馐饉馑饊馓饋馈饌馔饑饥饒饶饗飨饜餍饞馋饢馕馬马馭驭馮冯馱驮馳驰馴驯馹驲駁驳駐驻駑驽駒驹駔驵駕驾駘骀駙驸駛驶駝驼駟驷駡骂駢骈駭骇駰骃駱骆駸骎駿骏騁骋騂骍" +
  "騅骓騌骔騍骒騎骑騏骐騖骛騙骗騤骙騧䯄騫骞騭骘騮骝騰腾騶驺騷骚騸骟騾骡驀蓦驁骜驂骖驃骠驄骢驅驱驊骅驌骕驍骁驏骣驕骄驗验驚惊驛驿驟骤驢驴驤骧驥骥驦骦驪骊驫骉骯肮髏髅髒脏體体髕髌髖髋髮发鬆松鬍胡鬚须" +
  "鬢鬓鬥斗鬧闹鬩阋鬮阄鬱郁鬹鬶魎魉魘魇魚鱼魛鱽魢鱾魨鲀魯鲁魴鲂魷鱿魺鲄鮁鲅鮃鲆鮊鲌鮋鲉鮍鲏鮎鲇鮐鲐鮑鲍鮒鲋鮓鲊鮗鿴鮚鲒鮜鲘鮝鲞鮞鲕鮣䲟鮦鲖鮪鲔鮫鲛鮭鲑鮮鲜鮳鲓鮶鲪鮺鲝鯀鲧鯁鲠鯇鲩鯉鲤鯊鲨鯒鲬鯔鲻" +
  "鯕鲯鯖鲭鯗鲞鯛鲷鯝鲴鯡鲱鯢鲵鯤鲲鯧鲳鯨鲸鯪鲮鯫鲰鯰鲶鯴鲺鯷鳀鯽鲫鯿鳊鰁鳈鰂鲗鰃鳂鰆䲠鰈鲽鰉鳇鰌䲡鰍鳅鰏鲾鰐鳄鰒鳆鰓鳃鰛鳁鰜鳒鰟鳑鰠鳋鰣鲥鰥鳏鰧䲢鰨鳎鰩鳐鰭鳍鰮鳁鰱鲢鰲鳌鰳鳓鰵鳘鰷鲦鰹鲣鰺鲹鰻鳗" +
  "鰼鳛鰾鳔鱂鳉鱅鳙鱈鳕鱉鳖鱒鳟鱔鳝鱖鳜鱗鳞鱘鲟鱝鲼鱟鲎鱠鲙鱣鳣鱤鳡鱧鳢鱭鲚鱯鳠鱸鲈鱺鲡鳥鸟鳧凫鳩鸠鳬凫鳲鸤鳳凤鳴鸣鳶鸢鳾䴓鴆鸩鴇鸨鴉鸦鴒鸰鴕鸵鴛鸳鴝鸲鴞鸮鴟鸱鴣鸪鴦鸯鴨鸭鴯鸸鴰鸹鴴鸻鴷䴕鴻鸿鴿鸽" +
  "鵁䴔鵂鸺鵃鸼鵐鹀鵑鹃鵒鹆鵓鹁鵜鹈鵝鹅鵠鹄鵡鹉鵪鹌鵬鹏鵮鹐鵯鹎鵲鹊鵷鹓鵾鹍鶄䴖鶇鸫鶉鹑鶊鹒鶓鹋鶖鹙鶘鹕鶚鹗鶡鹖鶥鹛鶩鹜鶪䴗鶬鸧鶯莺鶲鹟鶴鹤鶹鹠鶺鹡鶻鹘鶼鹣鷀鹚鷁鹢鷂鹞鷄鸡鷈䴘鷉䴘鷊鹝鷓鹧鷖鹥鷗鸥" +
  "鷙鸷鷚鹨鷥鸶鷦鹪鷫鹔鷯鹩鷲鹫鷳鹇鷸鹬鷹鹰鷺鹭鷽鸴鸂㶉鸇鹯鸊䴙鸌鹱鸏鹲鸕鸬鸘鹴鸚鹦鸛鹳鸝鹂鸞鸾鹵卤鹹咸鹺鹾鹼硷鹽盐麗丽麥麦麩麸麴麹麵面麼么麽么黃黄黌黉點点黨党黲黪黴霉黶黡黷黩黽黾黿鼋鼂鼌鼉鼍鼕冬" +
  "鼴鼹齊齐齋斋齎赍齏齑齒齿齔龀齕龁齗龂齙龅齜龇齟龃齠龆齡龄齦龈齪龊齬龉齲龋齶腭齷龌龍龙龎厐龐庞龑䶮龔龚龕龛龜龟鿁䜤鿐䲤鿓鿒鿠鿟鿳鿸";
for (let i=0;i<pairs.length;i+=2) simple[pairs[i]]=pairs[i+1];
function simplify(value) {
  return String(value || "").replace(/[一-鿿]/g, c=>simple[c] || c);
}

function clean(value) {
  value = String(value || "");

  if (value.normalize) {
    value = value.normalize("NFKC");
  }

  return value
    .replace(
      /【[^】]*(?:字幕|高清|高音质|高音質|4K|MV)[^】]*】/gi,
      " "
    )
    .replace(
      /\b(?:official\s*(?:music\s*)?(?:video|audio|mv)?|lyrics?\s*video|visuali[sz]er|1080p|720p|4K|HD|HQ)\b/gi,
      " "
    )
    .replace(/[([]\s*[)\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function key(value) {
  return simplify(clean(value))
    .toLowerCase()
    .replace(
      /[\s\[\]()（）【】「」『』《》"'‘’“”.,，。!?！？:：;；/\\_\-–—|・]/g,
      ""
    );
}

function version(value) {
  return String(value || "").toLowerCase().match(
    /\blive\b|\bremix\b|\bcover\b|\bkaraoke\b|\binstrumental\b|\bsped\s*up\b|\bslowed\b|现场|現場|翻唱|伴奏|カバー|ライブ/g
  ) || [];
}

function context(query, config) {
  let value = String(query || "").trim();
  let duration = config.duration;

  const tail = value.match(
    /\s*\|\s*(\d{1,3}:[0-5]\d|\d{2,4})\s*$/
  );

  if (tail) {
    duration = seconds(tail[1]);
    value = value.slice(0, tail.index).trim();
  }

  const title = clean(value);
  const hypotheses = [];
  const quote = value.match(/[『「《]([^』」》]+)[』」》]/);

  if (quote) {
    hypotheses.push({
      title: clean(quote[1]),
      artist: config.artist || clean(value.slice(0, quote.index)),
    });
  }

  const stripped = title.replace(/【[^】]*】/g," ").replace(/[(（][^()（）]*[)）]/g," ").trim();
  if (stripped && stripped!==title && !stripped.includes(" - ")) {
    hypotheses.unshift({title:stripped,artist:config.artist});
  }
  const parts = title.split(/\s+[-–—]\s+/);

  if (parts.length === 2) {
    hypotheses.push({
      title: parts[1],
      artist: config.artist || parts[0],
    });

    hypotheses.push({
      title: parts[0],
      artist: config.artist || parts[1],
    });
  }

  hypotheses.push({
    title: title,
    artist: config.artist,
  });

  return {
    query: title,
    hypotheses: hypotheses,
    duration: duration,
    versions: version(value),
  };
}

function plans(ctx) {
  const list = [];

  ctx.hypotheses.forEach(function (item) {
    if (item.title && item.artist) {
      list.push({
        track_name: item.title,
        artist_name: item.artist,
      });
    }
  });

  ctx.hypotheses.forEach(function (item) {
    if (item.title) {
      list.push({ track_name: item.title });
    }
  });

  list.push({ q: ctx.query });
  if (ctx.hypotheses.length===1 && !ctx.hypotheses[0].artist) list.reverse();

  const seen = new Set();

  return list.filter(function (plan) {
    const id = JSON.stringify(plan);

    if (seen.has(id)) return false;

    seen.add(id);
    return true;
  }).slice(0, 5);
}

function api(path, params) {
  async function run() {
    if (Date.now() < blockedUntil) {
      throw new Error(
        "LRCLIB：请求频繁，请等待 " +
        Math.ceil((blockedUntil - Date.now()) / 1000) +
        " 秒"
      );
    }

    const delay = nextRequestAt - Date.now();

    if (delay > 0) {
      await new Promise(function (resolve) {
        setTimeout(resolve, delay);
      });
    }

    try {
      const response = await axios.get(ROOT + path, {
        headers: headers,
        params: params,
        timeout: 3500,
      });

      if (!response.data || typeof response.data !== "object") {
        throw new Error("LRCLIB：返回格式异常");
      }

      return response.data;
    } catch (error) {
      const response = error.response;

      if (response && response.status === 429) {
        const retry =
          response.headers &&
          response.headers["retry-after"];

        const amount = Number(retry);
        const date = Date.parse(retry || "");

        const wait =
          Number.isFinite(amount) && amount > 0
            ? amount * 1000
            : Number.isFinite(date)
              ? Math.max(1000, date - Date.now())
              : 60000;

        blockedUntil =
          Date.now() + wait + Math.floor(Math.random() * 1000);

        throw new Error("LRCLIB：请求频繁，请稍后再试");
      }

      if (response && response.status === 404) {
        throw new Error("LRCLIB：没有匹配的歌词");
      }

      throw new Error(
        "LRCLIB：" +
        (
          response &&
          response.data &&
          response.data.message ||
          error.message ||
          "网络请求失败"
        )
      );
    } finally {
      nextRequestAt = Date.now() + 300;
    }
  }

  const key = JSON.stringify([path,params]);
  if (inflight.has(key)) return inflight.get(key);
  const result = queue.then(run, run);
  inflight.set(key,result);
  queue = result.then(()=>inflight.delete(key),()=>inflight.delete(key));
  return result;
}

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
    const ticks = Math.round(entry.time);

    return (
      "[" +
      String(Math.floor(ticks / 60000)).padStart(2, "0") +
      ":" +
      String(Math.floor(ticks % 60000 / 1000)).padStart(2, "0") +
      "." +
      String(ticks % 1000).padStart(3, "0").replace(/(\d\d)0$/, "$1") +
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

function similarity(a, b) {
  a = key(a);
  b = key(b);

  if (!a || !b) return 0;
  if (a === b) return 1;

  if (a.includes(b) || b.includes(a)) {
    return Math.min(a.length, b.length) /
      Math.max(a.length, b.length) * 0.8;
  }

  return 0;
}

// MusicFree opens its manual lyric panel with "title artist" (no separator).
function combined(record, ctx) {
  const title = key(record.trackName), artist = key(record.artistName);
  const query = key(ctx.query);
  return title && artist && (title+artist===query || artist+title===query);
}

function baseScore(record, ctx) {
  let best = combined(record,ctx) ? 290 : -1000;

  ctx.hypotheses.forEach(function (item) {
    const title = similarity(record.trackName, item.title);
    let score = title * 120;

    if (item.artist) {
      const artist = similarity(record.artistName, item.artist);

      score += artist * 170;

      if (artist < 0.35) {
        score -= 100;
      }
    }

    if (title < 0.55) {
      score -= 160;
    }

    best = Math.max(best, score);
  });

  const variants = version(
    record.trackName + " " + record.albumName
  );

  if (!ctx.versions.length && variants.length) {
    best -= 45;
  }

  if (
    ctx.versions.length &&
    !ctx.versions.some(function (item) {
      return variants.includes(item);
    })
  ) {
    best -= 45;
  }

  const duration = seconds(record.duration);

  if (ctx.duration) {
    const difference = Math.abs(duration - ctx.duration);

    best += difference <= 5
      ? 100 - difference * 12
      : difference <= 15
        ? 40 - (difference - 5) * 5
        : -Math.min(180, difference * 4);
  }

  if (/youtube|videos|tiktok|tribute|karaoke/i.test(record.albumName || "")) {
    best -= 15;
  }

  if (/^(?:unknown|optional\(|undefined|null)/i.test(record.albumName || "")) {
    best -= 20;
  }

  return best;
}

function rank(records, ctx, config) {
  let pool = records.filter(r=>r && r.id != null && r.trackName).map(function (record) {
    return {
      record: record,
      lrc: parseLrc(record.syncedLyrics, 0),
      score: baseScore(record, ctx),
    };
  }).filter(function (item) {
    return !item.record.instrumental && (
      item.lrc.valid ||
      config.plain &&
      String(item.record.plainLyrics || "").trim()
    );
  });

  pool = pool.filter(function (item) {
    return combined(item.record,ctx) || ctx.hypotheses.some(function (hypothesis) {
      return similarity(
        item.record.trackName,
        hypothesis.title
      ) >= 0.55;
    });
  });

  const strongest = pool.reduce(function (value, item) {
    return Math.max(value, item.score);
  }, -1000);

  if (strongest >= 240) {
    pool = pool.filter(function (item) {
      return item.score >= strongest - 100;
    });
  }

  pool.forEach(function (item) {
    const record = item.record;
    const duration = seconds(record.duration);

    const peers = pool.filter(function (other) {
      return (
        key(other.record.trackName) === key(record.trackName) &&
        key(other.record.artistName) === key(record.artistName)
      );
    });

    const count = peers.filter(function (other) {
      return Math.abs(
        seconds(other.record.duration) - duration
      ) <= 3;
    }).length;

    item.score += Math.min(8, Math.max(0, count - 1) * 2);

    if (item.lrc.valid) {
      item.score += 15;
    }

    if (duration && item.lrc.last > duration + 10) {
      item.score -= 30;
    }
  });

  pool.sort(function (a, b) {
    return (
      Number(b.lrc.valid) - Number(a.lrc.valid) ||
      b.score - a.score ||
      b.lrc.lines - a.lrc.lines ||
      Number(b.record.id) - Number(a.record.id)
    );
  });

  const selected = [];

  pool.forEach(function (item) {
    const duplicate = selected.some(function (other) {
      return (
        key(other.record.trackName) === key(item.record.trackName) &&
        key(other.record.artistName) === key(item.record.artistName) &&
        key(other.record.albumName) === key(item.record.albumName) &&
        Math.abs(
          seconds(other.record.duration) -
          seconds(item.record.duration)
        ) <= 2
      );
    });

    if (!duplicate) {
      selected.push(item);
    }
  });

  return selected.slice(0, 20);
}

function format(item, config) {
  const record = item.record;

  const rawLrc = lyricText(
    record,
    Object.assign({}, config, { offset: 0 })
  ).rawLrc;

  remember(record);

  return {
    id: "lrclib2:" + record.id,
    title: record.trackName,
    artist: record.artistName,
    album: record.albumName,
    duration: seconds(record.duration) || undefined,
    rawLrc: rawLrc,
    rawLrcTxt: lyricText(record,config).rawLrc,
  };
}

async function search(query, page, type) {
  if (type && type !== "lyric" || Number(page) > 1) {
    return { isEnd: true, data: [] };
  }

  if (!String(query || "").trim()) {
    return { isEnd: true, data: [] };
  }

  const config = settings();
  const ctx = context(query, config);
  const cacheKey = JSON.stringify([ctx, config.plain, config.offset]);
  const saved = cache.get(cacheKey);

  if (saved && Date.now() < saved.expires) {
    return {
      isEnd: true,
      data: saved.data.map(function (item) {
        return Object.assign({}, item);
      }),
    };
  }

  const records = [];
  const seen = new Set();

  for (const plan of plans(ctx).slice(0,3)) {
    const response = await api("/api/search", plan);

    if (!Array.isArray(response)) {
      throw new Error("LRCLIB：搜索返回格式异常");
    }

    response.forEach(function (record) {
      if (
        record &&
        record.id != null &&
        !seen.has(record.id)
      ) {
        seen.add(record.id);
        records.push(record);
      }
    });
    if (rank(records,ctx,config).some(hit=>hit.lrc.valid && hit.score>=125 &&
        (!ctx.duration || Math.abs(seconds(hit.record.duration)-ctx.duration)<=5))) break;
  }

  const data = rank(records, ctx, config).map(function (item) {
    return format(item, config);
  });

  if (cache.size >= 20) {
    cache.delete(cache.keys().next().value);
  }

  cache.set(cacheKey, {
    expires: Date.now() + 300000,
    data: data,
  });

  return {
    isEnd: true,
    data: data.map(function (item) {
      return Object.assign({}, item);
    }),
  };
}

function lyricText(record, config) {
  if (!record || typeof record !== "object") {
    throw new Error("LRCLIB：歌词记录无效");
  }

  if (record.instrumental) {
    throw new Error("LRCLIB：此版本为纯音乐");
  }

  const parsed = parseLrc(
    record.syncedLyrics,
    config.offset
  );

  if (parsed.valid) {
    return { rawLrc: parsed.text };
  }

  if (
    config.plain &&
    typeof record.plainLyrics === "string" &&
    record.plainLyrics.trim() &&
    record.plainLyrics.length <= 250000
  ) {
    return {
      rawLrc: record.plainLyrics
        .replace(/\r\n?/g, "\n")
        .trim(),
    };
  }

  throw new Error(
    "LRCLIB：此版本没有有效的同步时间轴，请选择其他版本"
  );
}

async function getLyric(item) {
  if (!item || typeof item !== "object") {
    throw new Error("LRCLIB：缺少歌词条目");
  }

  const config = settings();

  const match = String(item.id || "").match(
    /^lrclib2?:(\d+)$/
  );

  if (match) {
    if (
      typeof item.rawLrc === "string" &&
      item.rawLrc.trim()
    ) {
      try {
        return lyricText({
          syncedLyrics: item.rawLrc,
          plainLyrics: item.rawLrc,
        }, config);
      } catch (error) {}
    }

    const saved = recordsCache.get(match[1]);

    if (saved && Date.now() < saved.expires) {
      return lyricText(saved.record, config);
    }

    const record = await api("/api/get/" + match[1]);
    if (String(record.id) !== match[1]) throw new Error("LRCLIB：歌词编号不匹配");
    const result = lyricText(record, config);

    remember(record);

    return result;
  }

  if (!String(item.alias || item.title || "").trim()) {
    throw new Error("LRCLIB：缺少歌曲名称");
  }

  const ctx = context(item.alias || item.title,config);
  ctx.versions = version(item.title || item.alias);

  ctx.duration = seconds(item.duration) || ctx.duration;

  if (item.artist) {
    ctx.hypotheses.forEach(function (hypothesis) {
      hypothesis.artist = clean(item.artist);
    });
  }

  const records = [];
  const seen = new Set();

  for (const plan of plans(ctx).slice(0, 3)) {
    const response = await api("/api/search", plan);

    if (!Array.isArray(response)) continue;

    response.forEach(function (record) {
      if (record && !seen.has(record.id)) {
        seen.add(record.id);
        records.push(record);
      }
    });
  }

  const candidates = rank(records, ctx, config)
    .filter(function (candidate) {
      const matched = ctx.hypotheses.some(function (hypothesis) {
        return (
          similarity(
            candidate.record.trackName,
            hypothesis.title
          ) >= 0.9 &&
          (
            !hypothesis.artist ||
            similarity(
              candidate.record.artistName,
              hypothesis.artist
            ) >= 0.8
          )
        );
      });

      const editions = version(candidate.record.trackName+" "+(candidate.record.albumName || ""));
      if (ctx.versions.some(v=>!editions.includes(v)) || editions.some(v=>!ctx.versions.includes(v))) return false;
      return matched && (
        !ctx.duration ||
        Math.abs(
          seconds(candidate.record.duration) - ctx.duration
        ) <= 5
      );
    });

  if (item.album) {
    const target = key(item.album);
    candidates.sort((a,b)=>Number(key(b.record.albumName)===target)-Number(key(a.record.albumName)===target));
  }
  if (new Set(candidates.map(x=>key(x.record.artistName))).size > 1) return null;
  if (!candidates.length) {
    throw new Error(
      "LRCLIB：没有找到歌手、歌名和时长一致的时间轴，请手动搜索歌词"
    );
  }

  return lyricText(candidates[0].record, config);
}

module.exports = {
  platform: "LRCLIB",
  author: "Johnson Hu",
  version: "3.1.1",
  srcUrl: "https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/plugins/LRCLIB.js",
  appVersion: ">=1.0.0",
  cacheControl: "no-store",
  primaryKey: ["id", "rawLrc"],
  supportedSearchType: ["lyric"],
  defaultSearchType: "lyric",

  userVariables: [
    {
      key: "artist",
      name: "指定歌手（可选）",
      hint: "用于当前搜索，换歌手时请清空",
    },
    {
      key: "duration",
      name: "目标时长（可选）",
      hint: "秒数或 4:55；也可以搜索 Adele - Hello | 4:55",
    },
    {
      key: "offsetMs",
      name: "歌词延后毫秒数（可选）",
      hint: "正数延后，负数提前；如 500 或 -500",
    },
    {
      key: "plainFallback",
      name: "允许无时间轴歌词（可选）",
      hint: "默认允许普通歌词；填写 false 仅显示同步歌词",
    },
  ],

  search: search,
  getLyric: getLyric,
};

return module.exports;
}

// Each run uses fresh, isolated copies of the release plugins. Search rows
// are text only. Never return response bodies, song metadata or media URLs.
const version="1.0.3";
const ax=require("axios"),client=ax.default||ax;
const example={B:"BV1Jy1UziEvn",Y:"aqz-KE-bpKQ"};
const names={B:"B站",Y:"YT",L:"歌词",M:"同曲"};
const qualities={low:"低",standard:"标准",high:"高",super:"超高"};
const inputQuality={"低":"low","标准":"standard","高":"high","超高":"super"};
const labels={
 HTTP401:"HTTP 401 · 需认证",HTTP403:"HTTP 403 · 访问被拒",HTTP412:"HTTP 412 · 请求被拒",HTTP429:"HTTP 429 · 限流",
 OK:"通过",AUDIO:"纯音频预检通过",MP4:"视频音轨预检通过",STREAM:"仅流媒体清单",PARTIAL:"仅分段可读",
 LOGIN_REQUIRED:"需要登录",VERIFICATION_REQUIRED:"需要真人验证",SIGN_IN_PAGE:"跳转登录",CONSENT_REQUIRED:"需确认同意",
 NO_MEDIA_URL:"缺少直链",NO_MATCHING_SOURCE:"未确认同曲",PROTECTED:"受保护或需签名",LIMIT:"限流，稍后再试",
 ACCESS:"访问受限",TIMEOUT:"超时",NETWORK:"网络异常",BAD_PAGE:"页面解析失败",BAD_PART:"分P错误",WRONG_ID:"样片ID不符",
 NO_HIT:"首页未命中",EMPTY:"无结果",NO_LRC:"未匹配",PLAIN:"仅纯文本",BAD_RANGE:"分段校验失败",
 NO_SOURCE:"没有可用音源",FAILED:"检查失败",SKIP:"未请求",COOLDOWN:"请稍后再查",UNPLAYABLE:"平台不可播放"
};
const cooldown=new Map();
let busy=null,sequence=0;
const result=data=>({data,isEnd:true});
function help(invalid){
 const lines=[
 [invalid?"命令有误 · 请参考":"Doctor 使用说明","只看结果，不要点播放"],
 ["check","三项自检 · 标准音质"],
 ["check yt / check bili","单查 YouTube 或 B 站"],
 ["check lrc / check speed","歌词时间轴 / 分段计时"],
 ["check match","模拟缺地址 → 实测 B 站"],
 ["check yt 视频ID high","也可填公开链接"],
 ["check bili BV号 p2 low","分P和音质可省略"],
 ["反馈方法","报告首行 ⋯ → 专辑"]
 ];
 return result(lines.map(([title,artist],i)=>({id:"help-"+i,title,artist})));
}
function parse(raw){
 const words=raw.trim().split(/\s+/);
 if(words.shift().toLowerCase()!=="check")return null;
 let quality="standard";
 const last=(words[words.length-1]||"").toLowerCase();
 if(Object.prototype.hasOwnProperty.call(qualities,last))quality=words.pop().toLowerCase();
 else if(Object.prototype.hasOwnProperty.call(inputQuality,last)){quality=inputQuality[last];words.pop();}
 const job=(words[0]||"").toLowerCase();
 if(!words.length)return {kinds:["B","Y","L"],quality};
 if(["help","speed","lrc","match"].includes(job)){
   if(words.length!==1)return {};
   return {kinds:job==="speed"?["B","Y"]:job==="match"?["M"]:job==="lrc"?["L"]:null,
     help:job==="help",quality,speed:job==="speed"};
 }
 const requested=job==="bili"?"B":job==="yt"?"Y":null;
 if(requested)words.shift();
 if(requested&&!words.length)return {kinds:[requested],quality};
 let token=words.shift()||"",part=null,kind;
 if(words.length){
   if(words.length>1||!/^p[1-9]\d{0,3}$/i.test(words[0]))return {};
   part=Number(words[0].slice(1));
 }
 if(/^https?:\/\//i.test(token)){
   const u=new URL(token);
   if(u.username||u.password||u.port)return {};
   const host=u.hostname.toLowerCase();
   if(/^(?:(?:www|m)\.)?bilibili\.com$/.test(host)){
     const match=/^\/video\/(BV[a-z0-9]{10}|av[1-9]\d{0,17})\/?$/i.exec(u.pathname);
     if(!match)return {};
     token=match[1];kind="B";
     if(u.searchParams.has("p")){
       const pages=u.searchParams.getAll("p");
       if(part||pages.length!==1||!/^[1-9]\d{0,3}$/.test(pages[0]))return {};
       part=Number(pages[0]);
     }
   }else if(/^(?:(?:(?:www|m|music)\.)?youtube\.com|youtu\.be)$/.test(host)){
     kind="Y";
     if(host!=="youtu.be"&&u.pathname==="/watch"){
       const ids=u.searchParams.getAll("v");
       if(ids.length!==1)return {};
       token=ids[0];
     }else{
       const match=(host==="youtu.be"?/^\/([\w-]{11})\/?$/:/^\/(?:shorts|embed|live)\/([\w-]{11})\/?$/).exec(u.pathname);
       if(!match||u.searchParams.has("v"))return {};
       token=match[1];
     }
   }else return {};
 }
 kind=kind||requested||(/^BV[a-z0-9]{10}$/i.test(token)||/^av[1-9]\d+$/i.test(token)?"B":"Y");
 if(requested&&kind!==requested)return {};
 if(kind==="Y"?(part||!/^[\w-]{11}$/.test(token)):!/^(?:BV[a-z0-9]{10}|av[1-9]\d{0,17})$/i.test(token))return {};
 return {kinds:[kind],quality,item:part?{id:token,p:part}:{id:token}};
}

function reason(error,trace){
 const msg=String(error&&error.message||"");
 if(!error)return trace.fault||"FAILED";
 if(["VERIFICATION_REQUIRED","LOGIN_REQUIRED","SIGN_IN_PAGE","CONSENT_REQUIRED","NO_MEDIA_URL","NO_MATCHING_SOURCE"].includes(error.code))return error.code;
 if(trace.block)return trace.block;
 if(/请求频繁|429/.test(msg))return "LIMIT";
 if(/验证|访问受限|受限|AGE_CHECK|CONTENT_CHECK/.test(msg))return "ACCESS";
 if(/UNPLAYABLE/.test(msg))return "UNPLAYABLE";
 if(/受保护|签名|授权/.test(msg))return "PROTECTED";
 if(/分 P|分P/.test(msg))return "BAD_PART";
 if(/没有直接音源|没有可用|没有单文件/.test(msg))return "NO_SOURCE";
 if(/没有匹配/.test(msg))return "NO_LRC";
 if(/分段|文件长度|音源探测失败|预检/.test(msg)&&!trace.fault)return "BAD_RANGE";
 if(trace.fault)return trace.fault;
 if(/timeout|超时/i.test(msg))return "TIMEOUT";
 if(/网络/.test(msg))return "NETWORK";
 if(/页面|读取到搜索|播放器信息|返回格式/.test(msg))return "BAD_PAGE";
 return "FAILED";
}
function blocked(code){
 return ["LOGIN_REQUIRED","VERIFICATION_REQUIRED","CONSENT_REQUIRED","SIGN_IN_PAGE","LIMIT","ACCESS","HTTP401","HTTP403","HTTP412","HTTP429","COOLDOWN"].includes(code);
}
function traceClient(kind,trace,deadline){
 const site=kind==="M"?"B":kind;
 async function send(method,url,body,options){
   if(kind==="M"&&url==="https://www.youtube.com/watch?v=testVid430a"){
     return {data:"var ytInitialPlayerResponse = "+JSON.stringify({
       playabilityStatus:{status:"OK"},videoDetails:{videoId:"testVid430a",author:"Joseph活水",
       title:"Big Buck Bunny 60fps 4K Official Blender Foundation Short Film",lengthSeconds:"635"},
       streamingData:{adaptiveFormats:[{mimeType:"audio/mp4"}]}
     })+";"};
   }
   const remaining=deadline-Date.now();
   if(remaining<=0||trace.closed)throw Error("timeout");
   if(trace.block||cooldown.get(site)>Date.now())throw Object.assign(Error("访问受限"),{cooldown:10000});
   const config=Object.assign({},options,{timeout:Math.min(remaining,options.timeout||5000),withCredentials:false});
   const path=new URL(url).pathname;
   const step=kind==="L"?"lrc":path.endsWith("/spi")?"visitor":path.includes("/search/")||path==="/results"?"search":
     path.endsWith("/pagelist")?"parts":path.endsWith("/playurl")?"source":path==="/watch"?"watch":
     path.endsWith("/player")?"player":method==="head"?"head":"media";
   const start=Date.now();
   let response;
   try{
     response=method==="post"?await client.post(url,body,config):await client[method](url,config);
     return response;
   }catch(error){
     response=error.response;
     if(!response&&error.code!=="ERR_CANCELED"){
       trace.fault=/timeout|ECONNABORTED|ETIMEDOUT/i.test(String(error.code)+" "+error.message)?"TIMEOUT":"NETWORK";
     }
     throw error;
   }finally{
     const status=Number(response&&response.status);
     const httpStatus=Number.isInteger(status)&&status>=100&&status<=599?String(status):"-";
     if(status>=400 && status!==567)trace.fault="HTTP"+httpStatus;
     if([401,403,412,429].includes(status)){
       const after=(response.headers||{})["retry-after"];
       const wait=Number(after)*1000||Date.parse(after)-Date.now();
       trace.block="HTTP"+httpStatus;
       cooldown.set(site,Math.max(cooldown.get(site)||0,Date.now()+(wait>0?wait:status===429?60000:10000)));
     }
     trace.hops.push(step+"."+httpStatus+"."+Math.max(0,Date.now()-start));
   }
 }
 return {
   get:(url,c)=>send("get",url,null,c||{}),head:(url,c)=>send("head",url,null,c||{}),
   post:(url,b,c)=>send("post",url,b,c||{}),CancelToken:client.CancelToken
 };
}
function load(kind,trace,deadline){
 const net=traceClient(kind,trace,deadline);
 const settings={biliFallback:kind==="M"?"true":"off"};
 return ({B:loadB,Y:loadY,L:loadL,M:loadY})[kind]({exports:{}},
   key=>key==="axios"?net:require(key),{getUserVariables:()=>settings});
}
async function inspect(kind,cmd){
 const started=Date.now(),deadline=started+14500;
 const trace={hops:[]},steps=[];
 const plugin=load(kind,trace,deadline);
 const site=kind==="M"?"B":kind;
 async function step(key,title,fn){
   const t=Date.now();
   const entry={key,title,code:"SKIP",ms:0};
   steps.push(entry);
   if(t>=deadline){trace.closed=true;return;}
   if((cooldown.get(site)||0)>t){entry.code=steps.length===1?"COOLDOWN":"SKIP";return;}
   trace.fault="";
   let timer;
   try{
     const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("timeout")),Math.max(0,deadline-t));});
     entry.code=await Promise.race([Promise.resolve().then(()=>fn(entry)),timeout]);
   }catch(e){
     entry.code=reason(e,trace);
     if(e&&e.cooldown>0&&blocked(entry.code)){
       cooldown.set(site,Math.max(cooldown.get(site)||0,Date.now()+Number(e.cooldown)));
     }
   }
   finally{clearTimeout(timer);entry.ms=Math.max(0,Date.now()-t);}
   if(blocked(entry.code))cooldown.set(site,Math.max(cooldown.get(site)||0,Date.now()+10000));
 }
 if(kind==="L"){
   let song;
   await step("find","搜索",async()=>{
     const r=await plugin.search("Adele - Hello | 4:55",1,"lyric");
     song=r.data.find(x=>x.title==="Hello"&&x.artist==="Adele"&&Math.abs(Number(x.duration)-295)<=3);
     return song?"OK":"NO_LRC";
   });
   if(song)await step("sync","时间轴",async()=>{
     const lrc=(await plugin.getLyric(song)).rawLrc;
     const count=(lrc.match(/^\[\d+:\d+\.\d+\]/gm)||[]).length;
     return count>10?"OK":"PLAIN";
   });
 }else{
   if(!cmd.item&&kind!=="M"){
     const query=kind==="B"?"Big Buck Bunny":"Big Buck Bunny 60fps 4K Blender";
     const search=async()=>{
       const data=(await plugin.search(query,1,"music")).data;
       return data.some(x=>x.id===example[kind])?"OK":data.length?"NO_HIT":"EMPTY";
     };
     await step("find","搜索",search);
     if(cmd.speed&&steps[0].code==="OK")await step("again","重复搜",search);
   }
   const item=cmd.item||{id:kind==="M"?"testVid430a":example[kind]};
   const play=async entry=>{
     const src=await plugin.getMediaSource(item,cmd.quality);
     if(!src||!src.url)return "NO_SOURCE";
     if(kind==="M"&&(src.sourcePlatform!=="bilibili"||src.sourceId!==example.B))return "WRONG_ID";
     if(src.streamOnly)return "STREAM";
     if(src.fullLengthChecked===false||src.headers&&src.headers.Range)return "PARTIAL";
     if(!Number.isSafeInteger(src.size)||src.size<=0)return "NO_SOURCE";
     entry.volume=src.size<100000?"<0.1MB":(src.size/1000000).toFixed(1)+"MB";
     const info=src.audioInfo||{};
     if(!info.includesVideo && ["MP3","M4A"].includes(info.format))entry.volume+=" "+info.format;
     if(Number.isFinite(info.bitrate) && info.bitrate>=1000 && info.bitrate<=2000000)
       entry.volume+=" "+Math.round(info.bitrate/1000)+"kbps";
     return info.includesVideo?"MP4":"AUDIO";
   };
   await step("probe",kind==="M"?"模拟匹配":"取源",play);
   if(cmd.speed&&["AUDIO","MP4"].includes(steps[steps.length-1].code))await step("replay","复查",play);
 }
 trace.closed=true;
 return {kind,steps,hops:trace.hops.slice(0,25),core:plugin.version};
}
function rows(cmd,groups){
 const stamp=Date.now(),prefix="doc-"+stamp+"-"+(++sequence);
 const items=[],lines=["MusicFree Doctor "+version+" · "+new Date(stamp).toISOString(),
   (cmd.item?"指定ID"+(cmd.item.p?" p"+cmd.item.p:""):cmd.kinds[0]==="M"?"模拟缺地址":cmd.kinds[0]==="L"?"歌词样本":cmd.speed?"速度样本":"公开样片")+" · "+cmd.quality+" · ms"];
 for(const g of groups){
   lines.push(g.kind+"@"+g.core+" "+g.steps.map(s=>s.key+"="+s.code+"/"+s.ms+(s.volume?" "+s.volume:"")).join(" "));
   if(g.hops.length)lines.push(g.hops.join(" "));
   for(const step of g.steps){
     const label=labels[step.code]||step.code;
     const type=step.code==="OK"?"✓":step.code==="SKIP"?"–":["MP4","AUDIO"].includes(step.code)?"✓":"!";
     items.push({title:type+" "+names[g.kind]+" "+step.title,artist:label+(step.volume?" · "+step.volume:"")+" · "+step.ms+" ms"});
   }
 }
 items.unshift({title:"复制诊断报告",artist:"点右侧 ⋯ → 专辑，勿点播放",album:lines.join("\n")});
 return result(items.map((x,i)=>Object.assign({id:prefix+"-"+i},x)));
}
async function search(raw,page,type){
 if((type&&type!=="music")||Number(page)>1)return result([]);
 let cmd;
 try{cmd=parse(String(raw||""));}catch(_){return help(true);}
 if(!cmd)return result([]);
 if(!cmd.kinds)return help(!cmd.help);
 if(busy)return result([{id:"pending",title:"正在检查，请稍候",artist:"完成后下拉刷新"}]);
 busy=Promise.all(cmd.kinds.map(async kind=>{
   try{return await inspect(kind,cmd);}
   catch(_){return {kind,core:"?",hops:[],steps:[{key:"run",title:"诊断",code:"FAILED",ms:0}]};}
 }));
 try{return rows(cmd,await busy);}
 finally{busy=null;}
}
module.exports={
 platform:"Doctor",version,author:"Johnson Hu",appVersion:">=1.0.0",
 description:"MusicFree Doctor · 单曲搜索 check 或 check help。只读报告，首行 ⋯ → 专辑复制。仅做媒体预检。",
 srcUrl:"https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/plugins/MusicFreeDoctor.js",
 cacheControl:"no-store",primaryKey:["id"],supportedSearchType:["music"],defaultSearchType:"music",search
};
