"use strict";
// Only the pinned upstream .ts modules are loaded. Keep their imports isolated
// from the checkout containing the rest of the Android app.
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { registerHooks } = require("node:module");
const { execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const assert = require("node:assert/strict");
const axios = require("axios");
const { fullFile } = require("../../tests/full-file.cjs");

function prepare(tmp) {
  const sums = fs.readFileSync(path.join(__dirname, "v1.0.0.sha256"), "utf8");
  for (const row of sums.trim().split(/\r?\n/)) {
    const [sha, file] = row.split("  ");
    const data = process.env.MUSICFREE_SRC
      ? fs.readFileSync(path.join(process.env.MUSICFREE_SRC, file))
      : execFileSync("curl", [
          "-fsSL",
          "--retry",
          "2",
          "--max-time",
          "20",
          "https://raw.githubusercontent.com/maotoumao/MusicFree/v1.0.0/src/" + file,
        ]);
    assert.equal(createHash("sha256").update(data).digest("hex"), sha, file);
    const target = path.join(tmp, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
  }
  console.log("upstream-sha256 PASS");
}

function upstream(tmp) {
  const base = pathToFileURL(tmp + path.sep).href;
  const shims = {
    axios:
      'import axios from "' +
      pathToFileURL(require.resolve("axios")).href +
      '";export default axios;export const AxiosHeaders=axios.AxiosHeaders;',
    "@/infra/device": 'export const os="android", appVersion="1.0.0";',
    "react-native-url-polyfill": "export const URL=globalThis.URL;",
    ...Object.fromEntries(
      ["big-integer", "cheerio", "qs", "webdav"].map((k) => [k, "export default undefined;"]),
    ),
  };
  const hooks = registerHooks({
    resolve(id, ctx, next) {
      if (!ctx.parentURL?.startsWith(base)) return next(id, ctx);
      let url;
      if (Object.hasOwn(shims, id)) url = "data:text/javascript," + encodeURIComponent(shims[id]);
      else if (id.startsWith("@/")) url = base + id.slice(2) + ".ts";
      else if (id.startsWith(".")) url = new URL(id + ".ts", ctx.parentURL).href;
      else url = pathToFileURL(require.resolve(id)).href;
      return { url, shortCircuit: true };
    },
  });
  try {
    return Object.assign(
      {},
      ...["plugin/sandbox", "plugin/normalizer", "download/transfer/source", "lyric/parser"].map((f) =>
        require(path.join(tmp, "core", f + ".ts")),
      ),
    );
  } finally {
    hooks.deregister();
  }
}

const yid = "testVid431a",
  bv = "BV1234567890";
const urls = { Youtube: "https://cdn.googlevideo.com/song", bilibili: "https://cdn.bilivideo.com/song" };
const lyric = {
  id: 77,
  trackName: "Song",
  artistName: "Band",
  duration: 25,
  syncedLyrics: "[00:01.00]A\n[00:12.50]B\n[00:21.00]C",
};

function transport(file) {
  return async (config) => {
    const { url, params } = config;
    const ok = (data) => ({ status: 200, data, headers: {}, config });
    const bili = (data) => ok({ code: 0, data });
    if (url.startsWith("https://lrclib.net/")) return ok([lyric]);
    if (url.endsWith("/spi")) return bili({ b_3: "one", b_4: "two" });
    if (url.endsWith("/search/type"))
      return bili({ numPages: 1, result: [{ title: "Song", author: "Band", duration: "0:25", bvid: bv }] });
    if (url.endsWith("/pagelist")) return bili([{ cid: 22, duration: 25 }]);
    if (url.endsWith("/playurl")) {
      assert.equal(Number(params.cid), 22);
      return bili(
        params.fnval === 16
          ? { cid: 22, dash: { audio: [] } }
          : {
              cid: 22,
              quality: params.qn,
              format: "mp4",
              timelength: 25000,
              durl: [{ url: urls.bilibili, size: file.length, length: 25000 }],
            },
      );
    }
    if (url.includes("/results?"))
      return ok(
        "var ytInitialData = " +
          JSON.stringify({
            contents: [
              {
                videoRenderer: {
                  videoId: yid,
                  title: { simpleText: "Song" },
                  ownerText: "Band",
                  lengthText: "0:25",
                },
              },
            ],
          }) +
          ";",
      );
    if (url.includes("/watch?")) {
      assert.equal(new URL(url).searchParams.get("v"), yid);
      return ok(
        "var ytInitialPlayerResponse = " +
          JSON.stringify({
            playabilityStatus: { status: "OK" },
            videoDetails: { videoId: yid, author: "Band", title: "Song", lengthSeconds: "25" },
            streamingData: {
              formats: [{ url: urls.Youtube, mimeType: "audio/mp4", contentLength: String(file.length) }],
            },
          }) +
          ";",
      );
    }
    assert(Object.values(urls).includes(url), "unknown fixture route");
    const headers = {
      "content-length": file.length,
      "content-type": url === urls.Youtube ? "audio/mp4" : "video/mp4",
    };
    if (config.method === "head") return { ...ok(null), headers };
    const range = config.headers.get("Range");
    if (!range) return { ...ok(file), headers };
    const [, a, b] = /^bytes=(\d+)-(\d*)$/.exec(range);
    const end = b ? Math.min(file.length - 1, Number(b)) : file.length - 1;
    const data = file.subarray(Number(a), end + 1);
    return {
      data,
      status: 206,
      config,
      headers: {
        ...headers,
        "content-length": data.length,
        "content-range": "bytes " + a + "-" + end + "/" + file.length,
      },
    };
  };
}

async function drive(tmp) {
  const app = upstream(tmp);
  const target = path.join(tmp, "tone.mp4");
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-nostdin",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:duration=25",
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-movflags",
    "+faststart",
    target,
  ]);
  const tone = fs.readFileSync(target);
  axios.defaults.adapter = transport(tone);
  for (const { name, version, url, author } of require("../../../subscriptions/plugins-5.json").plugins) {
    const plugin = app.compile(
      fs.readFileSync(path.join(__dirname,"../../../plugins",path.basename(new URL(url).pathname)), "utf8"),
      app.createSandboxEnv(() => ({})),
    ).definition;
    assert.equal(plugin.platform, name);
    assert.equal(plugin.version, version);
    assert.equal(plugin.author, author);
    if (name !== "Audiomack") assert.equal(plugin.srcUrl, url);
    if (name === "Doctor" || name === "Audiomack") {
      assert.equal(typeof plugin.search, "function");
      console.log(name + "-load PASS");
      continue;
    }
    const item = (await plugin.search("Band - Song", 1, name === "LRCLIB" ? "lyric" : "music")).data[0];
    assert.equal(item.id, { bilibili: bv, Youtube: yid, LRCLIB: "lrclib2:77" }[name]);
    console.log(name + "-search PASS");
    const song = Object.freeze({ ...item, platform: name });
    if (name === "LRCLIB") {
      const { lines } = app.parseLyric((await plugin.getLyric(song)).rawLrc);
      let index = -1;
      for (const [t, i] of [
        [0, -1],
        [1.5, 0],
        [22, 2],
        [13, 1],
        [2, 0],
      ]) {
        index = app.findActiveLine(lines, t, index).index;
        assert.equal(index, i);
      }
      console.log("lyric-seek PASS");
      continue;
    }
    const play = await plugin.getMediaSource(song, "standard");
    assert.equal(play.url, urls[name]);
    console.log(name + "-source PASS");
    for (const q of ["low", "standard", "high", "super"]) {
      const first = [];
      const methods = {
        getMediaSource: (s, quality) => {
          first.push(quality);
          return plugin.getMediaSource(s, quality);
        },
      };
      const source = await app.resolveDownloadSource({ methods }, song, q, "asc");
      assert.deepEqual(first, [q], "unexpected app fallback");
      assert.equal(source?.url, urls[name]);
      const info = await fullFile(axios, source, 25);
      assert.equal(info.bytes, tone.length);
      assert.equal(info.codec, "aac");
      console.log(
        name + "-" + q + " PASS",
        info.codec,
        Math.round(info.seconds) + "s",
        info.bytes + "B",
        source.resolvedQuality,
      );
    }
  }
}

if (require.main === module)
  drive(process.argv[2]).catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
module.exports = { prepare, upstream };
