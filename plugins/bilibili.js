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
