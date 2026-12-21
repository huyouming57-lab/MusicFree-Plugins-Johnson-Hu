"use strict";
// Advance to the next simulated network response or plugin timeout only
// after draining the microtask queue. No wall-clock thresholds.
const fs = require("node:fs");
const assert = require("node:assert/strict");
const id = "testVid431a",
  bv = "BV1234567890";
const track = { title: "Song", artist: "Band", duration: 182 };
const record = {
  trackName: "Song",
  artistName: "Band",
  duration: 182,
  id: 77,
  syncedLyrics: "[00:04.25]B\n[00:01.00]A",
};
const sources = { Youtube: "https://cdn.googlevideo.com/song", bilibili: "https://cdn.bilivideo.com/song" };
const wrap = (data) => ({ data: { code: 0, data } });
function box(type, ...parts) {
  const buf = Buffer.concat(parts),
    head = Buffer.alloc(8);
  head.writeUInt32BE(buf.length + 8);
  head.write(type, 4);
  return Buffer.concat([head, buf]);
}
const media = Buffer.concat([
  box("ftyp", Buffer.from("isom")),
  box("moov", box("trak", box("mdia", box("hdlr", Buffer.alloc(8), Buffer.from("soun"))))),
  box("mdat", Buffer.alloc(1000)),
]);

function session(name, mode) {
  const direct = sources[name] + (mode === "expiry" ? "?expire=1900000400" : "");
  let now = 1900000000000;
  const timers = new Set(),
    calls = [];
  class Clock extends Date {
    static now() {
      return now;
    }
  }
  function timer(fn, ms = 0) {
    const job = { at: now + ms, fn };
    timers.add(job);
    return job;
  }
  function delay(kind, ms) {
    calls.push(kind);
    return new Promise((r) => timer(r, ms));
  }
  const headers = {
    "content-length": media.length,
    "content-type": name === "Youtube" ? "audio/mp4" : "video/mp4",
  };
  const player = {
    videoDetails: {
      videoId: id,
      author: mode === "music" ? "Band - Topic" : "Band",
      lengthSeconds: "182",
      title: "Song",
    },
    playabilityStatus: { status: "OK" },
    streamingData: { formats: [{ url: direct, mimeType: "audio/mp4" }] },
  };
  const http = {
    async post(url, body) {
      assert.equal(mode, "music");
      assert.equal(body.videoId, id);
      await delay("web", 450);
      return { data: player };
    },
    async get(url, c) {
      if (url.endsWith("/spi")) {
        await delay("init", 50);
        return wrap({ b_3: "a", b_4: "b" });
      }
      if (url.endsWith("/search/type")) {
        await delay("search", 200);
        return wrap({ numPages: 1, result: [{ title: "Song", author: "Band", bvid: bv, duration: "3:02" }] });
      }
      if (url.includes("/results?")) {
        await delay("search", 200);
        return {
          data:
            "var ytInitialData = " +
            JSON.stringify({
              contents: [
                {
                  videoRenderer: {
                    videoId: id,
                    title: { simpleText: "Song" },
                    ownerText: "Band",
                    lengthText: "3:02",
                  },
                },
              ],
            }) +
            ";",
        };
      }
      if (url.startsWith("https://lrclib.net/")) {
        await delay("lyric", 200);
        return { data: [record] };
      }
      if (url.endsWith("/view")) {
        await delay("view", 200);
        return wrap({ bvid: bv, cid: 22, pages: [{ cid: 22, page: 1 }], title: "Song", duration: 182 });
      }
      if (url.endsWith("/pagelist")) {
        await delay("parts", 200);
        return wrap([{ cid: 22, page: 1 }]);
      }
      if (url.startsWith("https://music.youtube.com/")) {
        await delay("music", 500);
        return { data: "<html></html>" };
      }
      if (url.includes("/watch?")) {
        await delay("watch", 250);
        const page =
          mode === "music" ? { ...player, streamingData: { formats: [{ mimeType: "audio/mp4" }] } } : player;
        return {
          data:
            '"INNERTUBE_CLIENT_VERSION":"1.0";var ytInitialPlayerResponse = ' + JSON.stringify(page) + ";",
        };
      }
      if (url.endsWith("/playurl")) {
        if (c.params.fnval === 16) {
          await delay("audio", 400);
          return wrap({
            dash: { audio: [{ baseUrl: "https://cdn.bilivideo.com/audio", bandwidth: 128000 }] },
          });
        }
        await delay("mp4", 240);
        return wrap({
          cid: 22,
          quality: c.params.qn,
          format: "mp4",
          timelength: 182000,
          durl: [{ url: sources.bilibili, size: media.length, length: 182000 }],
        });
      }
      await delay("bytes", 150);
      assert.equal(url, direct);
      return {
        data: media,
        status: 206,
        headers: { ...headers, "content-range": "bytes 0-" + (media.length - 1) + "/" + media.length },
      };
    },
    async head(url) {
      await delay("head", 100);
      if (url.endsWith("/audio")) throw Object.assign(Error(), { response: { status: 567 } });
      assert.equal(url, direct);
      return { status: 200, headers };
    },
  };
  const mod = { exports: {} },
    libs = { axios: http, he: { decode: (x) => x }, "crypto-js": {}, dayjs: {} };
  Function(
    "require",
    "module",
    "env",
    "Date",
    "setTimeout",
    "clearTimeout",
    fs.readFileSync(require("node:path").join(__dirname, "../../../plugins", name + ".js"), "utf8"),
  )(
    (key) => libs[key],
    mod,
    { getUserVariables: () => ({}) },
    Clock,
    timer,
    (job) => timers.delete(job),
  );
  return async (label, action) => {
    const start = now,
      count = calls.length;
    let done = false,
      error;
    action(mod.exports).then(
      () => (done = true),
      (e) => {
        error = e;
        done = true;
      },
    );
    for (let i = 0; i < 100; i++) {
      await new Promise((resolve) => setImmediate(resolve));
      if (done) break;
      assert(timers.size > 0, "stalled " + label);
      const next = [...timers].sort((a, b) => a.at - b.at)[0];
      timers.delete(next);
      now = next.at;
      next.fn();
    }
    if (error) throw error;
    assert(done, "timer budget " + label);
    return {
      scenario: name + "-" + label,
      ms: now - start,
      requests: calls.length - count,
      trace: calls.slice(count),
    };
  };
}

async function measure() {
  const rows = [];
  for (const name of ["bilibili", "Youtube", "LRCLIB"]) {
    const search = session(name);
    const query = async (p) => {
      const result = await p.search("Band - Song", 1, name === "LRCLIB" ? "lyric" : "music");
      assert.equal(result.data[0]?.id, { bilibili: bv, Youtube: id, LRCLIB: "lrclib2:77" }[name]);
    };
    rows.push(await search("search", query), await search("repeat", query));
    if (name === "LRCLIB") continue;
    const play = session(name);
    const open = async (p) => {
      const item = name === "Youtube" ? { id } : { id: bv, cid: 22 };
      const source = await p.getMediaSource(item, "standard");
      assert.equal(source.url, sources[name]);
    };
    rows.push(await play("play", open), await play("replay", open));
    if (name === "Youtube")
      rows.push(
        await session(name)("import-play", async (p) => {
          const item = await p.importMusicItem(id);
          assert.equal((await p.getMediaSource(item, "standard")).url, sources[name]);
        }),
      );
    rows.push(
      await session(name)("lyrics", async (p) => {
        assert((await p.getLyric(track)).rawLrc.includes("[00:04.25]B"));
      }),
    );
  }
  // Keep the original thirteen cases in order. New comparisons are also
  // measured on the unchanged 4.3.1 files, without rewriting older results.
  for (const name of ["bilibili", "Youtube"]) {
    const read = session(name);
    const query = (q) => async (p) => {
      const result = await p.search(q, 1, "music");
      assert.equal(result.data[0]?.id, name === "Youtube" ? id : bv);
    };
    await read("seed", query("Band - Song"));
    rows.push(await read("width-repeat", query("ＢＡＮＤ　-　Ｓｏｎｇ")));
  }
  rows.push(
    await session("bilibili")("link-play", async (p) => {
      const item = await p.importMusicItem(bv);
      assert.equal((await p.getMediaSource(item, "standard")).url, sources.bilibili);
    }),
  );
  const again = session("Youtube", "expiry");
  const check = async (p) => {
    const audio = await p.getMediaSource({ id }, "standard");
    assert.equal(audio.url, sources.Youtube + "?expire=1900000400");
    assert(audio.fullLengthChecked);
  };
  await again("seed", check);
  rows.push(await again("verified-replay", check));
  rows.push(
    await session("Youtube", "music")("music-recovery", async (p) => {
      assert.equal((await p.getMediaSource({ id }, "standard")).url, sources.Youtube);
    }),
  );
  return rows;
}
module.exports = { measure };
if (require.main === module)
  measure()
    .then((rows) => console.log(JSON.stringify(rows)))
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    });
