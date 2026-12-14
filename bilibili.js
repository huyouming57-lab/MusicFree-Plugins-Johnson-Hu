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
  if (value.code !== 0 || value.data == null) {
    throw new Error(
      "Bilibili " + operation + "：" +
      (value.message || "返回异常") +
      " (" + value.code + ")"
    );
  }

  if (value.data.v_voucher) {
    throw new Error(
      "Bilibili " + operation +
      "：接口要求验证，未返回结果列表"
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

async function searchBase(keyword, page, type) {
  const searchHeaders = {
    origin: "https://search.bilibili.com",
    referer: "https://search.bilibili.com/",
  };

  const end = Date.now()+7500;

  const params = {
    keyword: keyword,
    search_type: type,
    page: page,
    page_size: SIZE,
    order: "totalrank",
    platform: "pc",
    web_location: 1430654,
  };

  // Establish the public visitor once. The public search normally needs
  // no signing metadata, so defer the extra nav request to the fallback.
  const visitorCookie = await shared("visitor",0,()=>cookie(end)).catch(()=>"");
  if (visitorCookie) searchHeaders.cookie = visitorCookie;
  try {
    return searchResult(await get("/x/web-interface/search/type", params, searchHeaders, end));
  } catch (err) {
    if (err.response && [401,403,412,429].includes(err.response.status)) throw err;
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

  const kind = artist ? "bili_user" : "video";
  const result = await shared(JSON.stringify([kind,keyword,page]),60000,
    ()=>searchBase(keyword,page,kind));

  const items = result.result;
  const count = Number(result.numPages);
  const total = Number(result.numResults);

  const isEnd = Number.isFinite(count)
    ? page >= count
    : Number.isFinite(total)
      ? page * SIZE >= total
      : items.length < SIZE;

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
      : ordered(keyword, items.map(media)),
  };
}

function videoParams(item) {
  if (item.bvid) {
    return { bvid: item.bvid };
  }

  if (/^BV[\w]+$/i.test(String(item.id || ""))) {
    return { bvid: item.id };
  }

  if (item.aid) {
    return { aid: item.aid };
  }

  throw new Error(
    "Bilibili：缺少视频编号，请重新搜索该歌曲"
  );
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
    .filter(Boolean)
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
  const info = data(await get("/x/web-interface/view", /^av/i.test(code) ?
    {aid:code.slice(2)} : {bvid:"BV"+code.slice(2)}), "视频详情");
  const item = media(info);
  item.id = info.bvid;
  delete item.cid;
  const p = Number((text.match(/[?&]p=(\d+)/)||[])[1] || 1);
  if (info.pages && info.pages.length > 1 || p !== 1) {
    const part = (info.pages || [])[p-1];
    if (!part) throw new Error("分 P 不存在");
    item.cid = item.id = part.cid;
    item.title = part.part || info.title;
    item.duration = part.duration;
  }
  return item;
}

async function getMediaSource(item, quality) {
  const key = JSON.stringify([videoParams(item),item.cid || null,quality || "standard"]);
  return shared("resolve:"+key,0,()=>resolveAudio(item,quality));
}

async function resolveAudio(item, quality) {
  const end = Date.now()+9000;
  const params = videoParams(item);
  const cid = item.cid || (await pages(item,end))[0].cid;
  if (!cid) throw new Error("Bilibili：没有分 P 编号");
  const args = Object.assign({}, params, {cid,fnval:16,fnver:0,fourk:1});
  const metaKey = "play:"+JSON.stringify(args);
  const result = await shared(metaKey,15000,async () => {
    try {
      return data(await get("/x/player/playurl",args,undefined,end),"播放");
    } catch (e) {
      if (!/\(-403\)|\(-400\)|\(-404\)|404|接口响应异常/.test(e.message)) throw e;
      return data(await get("/x/player/wbi/playurl",await sign(args,end),undefined,end),"播放");
    }
  });
  const target = {low:64000, standard:128000, high:192000, super:320000}[quality] || 128000;
  const audio = (result.dash && result.dash.audio || []).filter(a=>a && audioUrls(a).length)
    .sort((a,b)=> Math.abs(a.bandwidth-target)-Math.abs(b.bandwidth-target));
  const playbackHeaders = {"User-Agent":headers["user-agent"],
    Referer:"https://www.bilibili.com/video/"+(params.bvid || "av"+params.aid)+"/"};
  async function probe(url,token) {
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
          (check.status===206 && cr && !/^bytes 0-/i.test(cr))) return null;
      return url;
    } catch (_) { return null; }
  }
  for (const track of audio) {
    // Prefer the first-party CDN. Some mirrors accept a 512-byte probe
    // but reject open-ended requests. Do not select solely on mirror latency.
    const urls = audioUrls(track).filter(u=>{
      if (!/^https:\/\/[^/]+\//i.test(u) || /\.(m3u8|mpd)(?:\?|$)/i.test(u)) return false;
      const expires=Number((u.match(/[?&]deadline=(\d+)/)||[])[1]);
      return !expires || expires*1000>Date.now()+30000;
    });
    const native = urls.filter(u=>/^https:\/\/(?:[a-z0-9-]+\.)*bilivideo\.com\//i.test(u));
    const other = urls.filter(u=>!native.includes(u));
    for (const group of [native,other]) {
      for (let i=0;i<group.length && Date.now()<end-120;i+=2) {
        const url = await firstUsable(group.slice(i,i+2),probe,axios);
        if (!url) continue;
        // The player needs the full resource, not the probe window.
        return {url,headers:Object.assign({},playbackHeaders,{Range:"bytes=0-"}),maxAge:0};
      }
    }
  }
  recent.delete(metaKey);
  throw new Error("Bilibili：没有可用音频直链，请检查地区、权限或网络");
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
    {key:"autoLyric",name:"自动向 LRCLIB 查询歌词",hint:"默认开启，填 false 关闭插件查询"},
    {key:"offsetMs",name:"歌词延后毫秒数",hint:"例如 500 或 -500"}
  ],
  getLyric: autoLyric,
  platform: "bilibili",
  author: "Johnson Hu",
  version: "3.1.2",
  srcUrl: "https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/bilibili.js",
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
