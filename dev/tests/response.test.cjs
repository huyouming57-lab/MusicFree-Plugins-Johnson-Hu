"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const bv = "BV1234567890",
  id = "demoSong432";
const wrap = (data) => ({ data: { code: 0, data } });
function load(name, http, settings = {}) {
  const mod = { exports: {} };
  const lib = { axios: http, he: { decode: (s) => s }, "crypto-js": {}, dayjs: {} };
  let now = 1900000000000;
  class Clock extends Date {
    static now() {
      return now;
    }
  }
  const code = fs.readFileSync(path.join(__dirname,"../../plugins", name + ".js"), "utf8");
  Function(
    "require",
    "module",
    "env",
    "Date",
    code,
  )((n) => lib[n], mod, { getUserVariables: () => settings }, Clock);
  return { ...mod.exports, advance: (t) => (now += t) };
}
for (const name of ["bilibili", "Youtube"])
  test(name + " merges keyword widths but keeps rows and tags isolated", async () => {
    let sends = 0;
    const plugin = load(name, {
      async get(url) {
        if (url.endsWith("/spi")) return wrap({ b_3: "one", b_4: "two" });
        sends++;
        if (name === "Youtube")
          return {
            data:
              '<script>var ytInitialData = {"contents":[{"videoRenderer":{"videoId":"' +
              id +
              '","title":{"simpleText":"Song 1"},"ownerText":"Band","lengthText":"3:15"}}]};</script>',
          };
        return wrap({
          numPages: 1,
          result: [{ title: "Song 1", author: "Band", bvid: bv, duration: "3:15", tag: "Pop,Band" }],
        });
      },
    });
    const read = (q) => plugin.search(q, 1, "music");
    const [a, b] = await Promise.all([read("Ｂａｎｄ　Ｓｏｎｇ １"), read("band song 1")]);
    assert.equal(sends, 1);
    a.data[0].title = "mutated";
    a.data[0].tags?.push("changed");
    assert.equal(b.data[0].title, "Song 1");
    if (name === "bilibili") assert.deepEqual((await read("Band Song 1")).data[0].tags, ["Pop", "Band"]);
    await read("Band Song 2");
    assert.equal(sends, 2);
  });
test("Youtube handles scripts with trailing statements, braces and a continuation", async () => {
  let n = 0;
  const row = (videoId) => ({
    videoRenderer: { videoId, title: { simpleText: 'S}"; {ong' }, lengthText: "1:28" },
  });
  const json = JSON.stringify({
    contents: [
      row(id),
      {
        continuationItemRenderer: {
          continuationEndpoint: {
            continuationCommand: { token: "page-two" },
          },
        },
      },
    ],
  });
  const plugin = load("Youtube", {
    async get() {
      return {
        data:
          "<script>var ytInitialData = " + json + ';var other = {};</script>"INNERTUBE_CLIENT_VERSION":"1.0"',
      };
    },
    async post(url, data) {
      n++;
      assert.equal(data.continuation, "page-two");
      return { data: { contents: [row(id), row("demoSong433")] } };
    },
  });
  const a = await plugin.search("Song", 1, "music");
  assert.equal(a.data[0].title, 'S}"; {ong');
  assert.equal((await plugin.search("Song", 2, "music")).data[0].id, "demoSong433");
  assert.equal(n, 1);
});
test("Bilibili single-part imports use validated view data once available and expire it", async () => {
  let views = 0,
    lists = 0,
    conflict = false;
  const b = load(
    "bilibili",
    {
      async get(u, c) {
        if (u.endsWith("/view")) {
          views++;
          return wrap({ title: "Song", bvid: bv, cid: 22, pages: [{ page: 1, cid: conflict ? 21 : 22 }] });
        }
        if (u.endsWith("/pagelist")) {
          lists++;
          return wrap([{ cid: 22 }]);
        }
        if (u.endsWith("/playurl")) {
          assert.equal(c.params.cid, 22);
          return wrap({
            dash: { audio: [{ baseUrl: "https://cdn.bilivideo.com/audio", bandwidth: 128000 }] },
          });
        }
        return { status: 206, headers: { "content-type": "audio/mp4" }, data: Buffer.alloc(512) };
      },
    },
    { mp4Quality: "off" },
  );
  const [item] = await Promise.all([b.importMusicItem(bv), b.search(bv, 1, "music")]);
  assert.equal(item.id, bv);
  assert.equal(item.cid, undefined);
  await b.getMediaSource(item, "standard");
  assert.deepEqual([views, lists], [1, 0]);
  b.advance(10001);
  conflict = true;
  await b.getMediaSource(await b.importMusicItem(bv), "standard");
  assert.equal(lists, 1);
});
function youtube() {
  const stats = { pages: 0, probes: 0, heads: 0 },
    opt = {},
    settings = {};
  const y = load(
    "Youtube",
    {
      async get(u) {
        if (u.includes("/watch?")) {
          stats.pages++;
          return {
            data:
              "<script>var ytInitialPlayerResponse = " +
              JSON.stringify({
                playabilityStatus: { status: opt.gate ? "LOGIN_REQUIRED" : "OK" },
                videoDetails: { videoId: id },
                streamingData: {
                  formats: [
                    {
                      url: "https://cdn.googlevideo.com/" + stats.pages + "?expire=1900000400",
                      mimeType: "audio/mp4",
                      bitrate: 128000,
                      contentLength: "9000",
                    },
                  ],
                },
              }) +
              ";</script>",
          };
        }
        stats.probes++;
        if (opt.stale && u.includes("/1?")) throw Error("stale");
        return {
          data: Buffer.alloc(512),
          status: 206,
          headers: { "content-type": "audio/mp4", "content-range": "bytes 0-511/9000" },
        };
      },
      async head() {
        stats.heads++;
        if (opt.deny) throw Object.assign(Error(), { response: { status: 429 } });
        return { status: 200, headers: { "content-length": 9000, "content-type": "audio/mp4" } };
      },
    },
    settings,
  );
  return { stats, opt, settings, y, run: (q = "standard") => y.getMediaSource({ id }, q) };
}
test("Youtube verified expiring audio gets one immediate recheck with fresh headers", async () => {
  const { stats, run } = youtube();
  const first = await run();
  first.headers.Range = "wrong";
  const replay = await run();
  assert.equal(replay.headers.Range, undefined);
  assert.deepEqual(stats, { pages: 1, probes: 2, heads: 2 });
  assert.equal(replay.url, first.url);
  assert.notEqual((await run()).url, first.url);
  assert.equal(stats.pages, 2);
});
test("Youtube discards stale hints, changes in quality, settings, new imports and expired windows", async () => {
  for (const mode of ["stale", "quality", "settings", "expiry", "import"]) {
    const { y, stats, opt, run, settings } = youtube();
    await run();
    if (mode === "stale") opt.stale = true;
    if (mode === "settings") settings.allowMuxed = "false";
    if (mode === "expiry") y.advance(6001);
    if (mode === "import") await y.importMusicItem(id);
    assert.match((await run(mode === "quality" ? "high" : "standard")).url, /\/2\?/);
    assert.equal(stats.pages, 2);
    assert.equal(stats.probes, mode === "stale" ? 3 : 2);
  }
});
test("Youtube replay refusal stops before refresh and blocks other qualities", async () => {
  const { stats, opt, run } = youtube();
  await run();
  opt.deny = true;
  await assert.rejects(run(), /429/);
  await assert.rejects(run("high"), /429/);
  assert.deepEqual(stats, { pages: 1, probes: 2, heads: 2 });
});
function box(name, ...parts) {
  const b = Buffer.concat(parts),
    header = Buffer.alloc(8);
  header.writeUInt32BE(b.length + 8);
  header.write(name, 4);
  return Buffer.concat([header, b]);
}
function mp4() {
  const url = "https://cdn.bilivideo.com/file";
  const file = Buffer.concat([
    box("ftyp", Buffer.from("isom")),
    box("free", Buffer.alloc(10000)),
    box("moov", box("trak", box("mdia", box("hdlr", Buffer.alloc(8), Buffer.from("soun"))))),
  ]);
  const seen = [],
    opt = { head: '"v1"', range: '"v1"' };
  const b = load("bilibili", {
    async head(u) {
      if (u !== url) {
        seen.push("audio");
        if (opt.slow) await opt.slow;
        if (opt.gate) throw Object.assign(Error(), { response: { status: 403 } });
        if (opt.timeout) throw Object.assign(Error("timeout"), { code: "ECONNABORTED" });
        return { status: 567, headers: {} };
      }
      seen.push("head");
      return {
        status: 200,
        headers: { "content-length": file.length, "content-type": "video/mp4", etag: opt.head },
      };
    },
    async get(u, c) {
      if (u.endsWith("/playurl")) {
        if (c.params.fnval === 16) {
          if (opt.dash) await opt.dash;
          return wrap({
            dash: { audio: [{ baseUrl: "https://cdn.bilivideo.com/track", bandwidth: 128000 }] },
          });
        }
        seen.push("mp4");
        return wrap({
          cid: 22,
          quality: 64,
          format: "mp4",
          timelength: 60000,
          durl: [{ url, size: file.length, length: 60000 }],
        });
      }
      assert.equal(u, url);
      const [, start, last] = c.headers.Range.match(/bytes=(\d+)-(\d+)/).map(Number);
      seen.push(start ? "index" : "first");
      const data = Buffer.from(file.subarray(start, last + 1));
      if (opt.corrupt && !start) data.write("xxxx", 4);
      return {
        status: 206,
        headers: { "content-range": "bytes " + start + "-" + last + "/" + file.length, etag: opt.range },
        data,
      };
    },
  });
  return { run: () => b.getMediaSource({ id: bv, cid: 22 }, "standard"), opt, seen, b };
}
test("Bilibili only skips a distant index on matching strong file and range validators", async () => {
  for (const mode of ["same", "weak", "absent", "changed", "disagree", "invalid-header", "expired"]) {
    const { opt, run, seen, b } = mp4();
    if (mode === "weak") opt.head = opt.range = 'W/"v1"';
    if (mode === "absent") opt.head = opt.range = null;
    const first = await run();
    assert(seen.includes("index"));
    seen.length = 0;
    if (mode === "changed") opt.head = opt.range = '"v2"';
    if (mode === "disagree") opt.range = null;
    if (mode === "expired") b.advance(16001);
    if (mode === "invalid-header") {
      opt.corrupt = true;
      await assert.rejects(run());
      continue;
    }
    const replay = await run();
    assert.deepEqual(replay, first);
    assert.equal(seen.includes("index"), mode !== "same");
    assert(seen.includes("first") && seen.includes("head"));
  }
});
test("Bilibili limits timeout reuse to three seconds after a verified complete file", async () => {
  const { opt, run, seen, b } = mp4();
  opt.timeout = true;
  await run();
  seen.length = 0;
  await run();
  assert(!seen.includes("audio"));
  b.advance(3001);
  await run();
  assert(seen.includes("audio"));
});
test("slow audio check allows one bounded first block but an access refusal prevents further reads", async () => {
  const { opt, run, seen } = mp4();
  const hold = () => {
    let release;
    const promise = new Promise((r) => (release = r));
    return { promise, release };
  };
  const dash = hold(),
    audio = hold();
  opt.dash = dash.promise;
  opt.slow = audio.promise;
  opt.gate = true;
  const start = run();
  const until = async (item) => {
    for (let i = 0; i < 100 && !seen.includes(item); i++) await new Promise((r) => setTimeout(r, 10));
  };
  await until("mp4");
  const early = seen.slice();
  dash.release();
  await until("first");
  const preview = seen.slice();
  audio.release();
  await assert.rejects(start, /403/);
  assert.deepEqual(early, ["mp4"]);
  assert.deepEqual(preview, ["mp4", "audio", "head", "first"]);
  assert(!seen.includes("index"));
});
test("Youtube does not accept a late music result after a parallel login decision", async () => {
  let requests = 0,
    probes = 0,
    release;
  const settled = new Promise((resolve) => {
    release = resolve;
  });
  const html = (formats) => ({
    data:
      '"INNERTUBE_CLIENT_VERSION":"1.0";var ytInitialPlayerResponse = ' +
      JSON.stringify({
        playabilityStatus: { status: "OK" },
        videoDetails: { videoId: id, author: "Band - Topic", lengthSeconds: "200", title: "Song" },
        streamingData: { formats },
      }) +
      ";",
  });
  const y = load("Youtube", {
    async get(url) {
      if (url.startsWith("https://www.youtube.com/")) return html([{ mimeType: "audio/mp4" }]);
      if (url.startsWith("https://music.youtube.com/")) {
        await settled;
        await new Promise((resolve) => setImmediate(resolve));
        return html([{ mimeType: "audio/mp4", url: "https://cdn.googlevideo.com/song" }]);
      }
      probes++;
      return { data: Buffer.alloc(512), status: 206, headers: { "content-type": "audio/mp4" } };
    },
    async post() {
      requests++;
      release();
      return { data: { playabilityStatus: { status: "LOGIN_REQUIRED" } } };
    },
  });
  for (const q of ["standard", "low"]) await assert.rejects(y.getMediaSource({ id }, q), /LOGIN_REQUIRED/);
  assert.deepEqual([requests, probes], [1, 0]);
});
test("Bilibili never reuses or combines contradictory strong validators", async () => {
  const { opt, run } = mp4();
  await run();
  opt.range = '"v2"';
  await assert.rejects(run());
});
