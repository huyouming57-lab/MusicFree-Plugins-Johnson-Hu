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
      String(values.plainFallback || "")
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
  return clean(value)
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

  const result = queue.then(run, run);
  queue = result.catch(function () {});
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

function baseScore(record, ctx) {
  let best = -1000;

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
  let pool = records.map(function (record) {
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
    return ctx.hypotheses.some(function (hypothesis) {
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
    if (rank(records,ctx,config).some(hit=>hit.lrc.valid && hit.score>=125)) break;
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
    const result = lyricText(record, config);

    remember(record);

    return result;
  }

  if (!String(item.alias || item.title || "").trim()) {
    throw new Error("LRCLIB：缺少歌曲名称");
  }

  const ctx = context(
    item.alias || item.title,
    config
  );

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

      return matched && (
        !ctx.duration ||
        Math.abs(
          seconds(candidate.record.duration) - ctx.duration
        ) <= 5
      );
    });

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
  version: "2.1.0",
  srcUrl: "https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/LRCLIB.js",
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
      hint: "默认只显示同步歌词；填写 true 可显示普通歌词",
    },
  ],

  search: search,
  getLyric: getLyric,
};
