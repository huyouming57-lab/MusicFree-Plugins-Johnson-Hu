"use strict";

const pkg = require("axios"), http = pkg.default || pkg;
const ROOT = "https://www.youtube.com";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15";
const HEADERS = {
  "user-agent": UA,
  referer: ROOT + "/",
  origin: ROOT
};
const CLIENT = {
  clientName: "VISIONOS",
  clientVersion: "1.02",
  deviceMake: "Apple",
  deviceModel: "RealityDevice17,1",
  osName: "visionOS",
  osVersion: "26.5.23O471",
  userAgent: UA,
  hl: "en",
  gl: "US"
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
    throw fail(e.response
      ? "HTTP " + e.response.status + "，网络或音源访问被拒绝"
      : "网络请求失败或超时");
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

// MusicFree may retry each quality after an access refusal. A brief per-video
// cooldown prevents repeating the same request for every quality.
function rememberBlock(id, error) {
  if (restrictions.size >= 24) restrictions.delete(restrictions.keys().next().value);
  restrictions.set(id, { error, until: Date.now() + (/HTTP 429/.test(error.message) ? 60000 : 10000) });
  return error;
}

async function player(id) {
  const block = restrictions.get(id);
  if (block && block.until > Date.now()) throw block.error;
  restrictions.delete(id);
  return shared("player:" + id, 15000, async function() {
    let r;
    try {
      r = await request(
        ROOT + "/youtubei/v1/player?prettyPrint=false",
        { videoId: id, context: { client: CLIENT } },
        {
          timeout: 4200,
          headers: Object.assign({}, HEADERS, {
            "content-type": "application/json",
            "x-youtube-client-name": "101",
            "x-youtube-client-version": "1.02"
          })
        }
      );
    } catch (e) {
      if (/HTTP (401|403|429)/.test(e.message)) throw rememberBlock(id,e);
    }
    // Public watch page fallback when the API schema or client version changes.
    if (!r || !r.playabilityStatus || (r.playabilityStatus.status==="OK" && !r.streamingData)) {
      const html = await request(ROOT+"/watch?v="+encodeURIComponent(id),null,{timeout:2800});
      r = json(String(html),"ytInitialPlayerResponse");
    }
    if (!r || typeof r !== "object") throw fail("播放器返回格式异常");
    const status = r.playabilityStatus || {};
    if (status.status && status.status !== "OK") {
      throw rememberBlock(id,fail(status.status + " " + (status.reason || "视频需要登录或当前无法播放")));
    }
    if (r.videoDetails && r.videoDetails.videoId !== id) {
      throw fail("返回的视频与原歌曲不一致");
    }
    return r;
  });
}

async function getMediaSource(item, quality) {
  const id = idOf(item && item.id) || idOf(item && item.videoId) || idOf(item && item.url);
  if (!id) throw fail("歌曲 ID 无效");

  // Do not cache a resolved URL across native retries.
  return shared("source:" + id + ":" + quality, 0, async function() {
    const end = Date.now()+9000;
    const r = await player(id), stream = r.streamingData || {}, list = [];
    const target = quality === "low" ? 64000 :
      quality === "high" || quality === "super" ? 256000 : 128000;

    (stream.adaptiveFormats || []).concat(stream.formats || []).forEach(function(f) {
      if (f.drmFamilies || !/^audio\//.test(f.mimeType || "")) return;
      try {
        const cipher = new URL(
          "https://invalid.local/?" + (f.signatureCipher || f.cipher || "")
        ).searchParams;
        if (cipher.get("s")) return;
        const u = new URL(f.url || cipher.get("url"));

        if (cipher.get("sig") || cipher.get("signature")) {
          u.searchParams.set(
            cipher.get("sp") || "signature",
            cipher.get("sig") || cipher.get("signature")
          );
        }
        list.push({
          url: u.toString(),
          rank: /^audio\/mp4/.test(f.mimeType) ? 0 : 1,
          score: Math.abs((Number(f.bitrate) || 0) - target)
        });
      } catch (_) {}
    });

    if (stream.hlsManifestUrl) {
      list.push({
        url: stream.hlsManifestUrl,
        rank: 2,
        score: 0,
        hls: true
      });
    }

    const valid = list.filter(function(f) {
      try {
        const u = new URL(f.url);
        const exp = Number(
          u.searchParams.get("expire") ||
          (u.pathname.match(/\/expire\/(\d+)/) || [])[1]
        );
        return u.protocol === "https:" &&
          /(?:^|\.)googlevideo\.com$/.test(u.hostname) &&
          !u.username && !u.password && !u.port &&

          u.searchParams.get("sabr") !== "1" &&
          (!exp || exp * 1000 > Date.now() + 45000) &&
          (!f.hls || /\.m3u8$/.test(u.pathname));
      } catch (_) {
        return false;
      }
    }).sort(function(a, b) {
      return a.rank - b.rank || a.score - b.score;
    });

    if (!valid.length) {
      throw fail("没有直接音源；此视频可能要求签名、播放令牌或登录验证");
    }

    // A second bitrate of the same codec can still be healthy. Keep the
    // requested quality first, and only try HLS after direct audio.
    const direct = valid.filter((f,i,all) => !f.hls && all.findIndex(g=>g.url===f.url)===i);
    const choices = direct.slice(0,2);
    const alternative = direct.find(f=>!choices.includes(f) && f.rank!==direct[0].rank);
    if (alternative) choices.push(alternative);
    let last;
    async function probe(f, cancel) {
      const left = end - Date.now();
      if (left < 150) return null;
      try {
        const check = await http.get(f.url, {
          headers: f.hls ? HEADERS : Object.assign({}, HEADERS, {Range:"bytes=0-511","Accept-Encoding":"identity"}),
          timeout: Math.min(2100,left),
          responseType: f.hls ? "text" : "arraybuffer",
          cancelToken: cancel && cancel.token,
          maxContentLength: 65536,
          onDownloadProgress: function(e) {
            if (e.loaded > 65536 && cancel) cancel.cancel("probe-limit");
          }
        });
        const mime = String(check.headers && check.headers["content-type"] || "").toLowerCase();
        const cr = check.headers && check.headers["content-range"];
        if (![200,206].includes(check.status) || (f.hls
          ? !/^\s*#EXTM3U/.test(String(check.data))
          : !check.data || !check.data.byteLength ||
            !/^(audio\/|video\/|application\/(?:octet-stream|mp4))/.test(mime) ||
            (cr && !/^bytes 0-/i.test(cr)))) {
          throw fail("音源返回非媒体内容或分段错误");
        }
        // Never attach Range to a manifest or its child requests.
        const playback = f.hls ? HEADERS : Object.assign({},HEADERS,{Range:"bytes=0-"});
        return { url:f.url, headers:playback, maxAge:0 };
      } catch (e) {
        last = e.response ? fail("音源 HTTP " + e.response.status) : fail("音源检测失败或超时");
        return null;
      }
    }
    for (let i=0; i<choices.length && Date.now()<end; i+=2) {
      const ok = await firstUsable(choices.slice(i,i+2),probe,http);
      if (ok) return ok;
    }
    const manifest = valid.find(f=>f.hls);
    if (manifest && Date.now()<end) {
      const ok = await firstUsable([manifest],probe,http);
      if (ok) return ok;
    }
    recent.delete("player:"+id);
    throw last || fail("音源解析超时");
  });
}

async function importMusicItem(value) {
  const id = idOf(value);
  if (!id) throw fail("请输入 YouTube 视频链接或 ID");
  const r = await player(id), v = r.videoDetails;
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

        const version = (
          html.match(/"INNERTUBE_CLIENT_VERSION"\s*:\s*"([^"]+)"/) || []
        )[1];
        const visitor = (
          html.match(/"VISITOR_DATA"\s*:\s*"([^"]+)"/) || []
        )[1];

        s.client = {
          clientName: "WEB",
          clientVersion: version,
          visitorData: visitor,
          hl: "en",
          gl: "US"
        };

        result = json(html, "ytInitialData");
        if (!result) throw fail("没有读取到搜索结果，可能需要网站访问验证");
      } else {
        const token = previous.next;
        if (!s.client.clientVersion) throw fail("未取得搜索分页参数，请重新搜索");

        result = await request(
          ROOT + "/youtubei/v1/search?prettyPrint=false",
          { context: { client: s.client }, continuation: token },
          {
            headers: Object.assign({}, HEADERS, {
              "content-type": "application/json",
              "x-youtube-client-name": "1",
              "x-youtube-client-version": s.client.clientVersion
            }, s.client.visitorData
              ? { "x-goog-visitor-id": s.client.visitorData }
              : {})
          }
        );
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
    {key:"autoLyric",name:"自动向 LRCLIB 查询歌词",hint:"默认开启，填 false 关闭插件查询"},
    {key:"offsetMs",name:"歌词延后毫秒数",hint:"例如 500 或 -500"}
  ],
  getLyric: autoLyric,
  platform: "Youtube",
  author: "Johnson Hu",
  version: "3.1.2",
  srcUrl: "https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/Youtube.js",
  appVersion: ">=1.0.0",
  cacheControl: "no-store",
  primaryKey: ["id"],
  supportedSearchType: ["music"],
  search: search,
  getMediaSource: getMediaSource,
  importMusicItem: importMusicItem
};
