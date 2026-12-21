#!/usr/bin/env node
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const assert = require("node:assert/strict");
const { compare, live, markdown } = require("./verification/results.cjs");
const baseline = require("./verification/baseline.json");
const mode = process.argv[2] || "offline";
const online = {
  youtube: "tests/youtube-online.cjs",
  bilibili: "tests/live.cjs",
  matched: "tools/matched-live.cjs",
};
const modes = ["doctor", "offline", "bench", "app", ...Object.keys(online)];
if (!modes.includes(mode) || process.argv.length > 3) {
  console.error("node tools/verify.cjs [" + modes.join("|") + "]");
  process.exit(1);
}
if (process.env.MUSICFREE_SRC) process.env.MUSICFREE_SRC = path.resolve(process.env.MUSICFREE_SRC);
process.chdir(path.join(__dirname, ".."));
const env = { ...process.env, NO_COLOR: "1" };
for (const k of [
  "NODE_OPTIONS",
  "NODE_TEST_CONTEXT",
  "BILI_TEST_FILE",
  "YOUTUBE_TEST_FILE",
  "CORPUS_ROOT",
  "MUSICFREE_PAGE",
  "MUSICFREE_PARSER",
  "FORCE_COLOR",
])
  delete env[k];
const r = {
  mode,
  started: new Date().toISOString(),
  node: process.version,
  baseline: baseline.commit,
  plugins: [],
  steps: [],
};
const doctor = mode === "doctor";
const sha = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
function run(args, extra = {}, network = false) {
  const guard = network ? [] : ["--require", "./tools/verification/no-network.cjs"];
  const result = spawnSync(process.execPath, [...guard, ...args], {
    env: { ...env, ...extra },
    encoding: "utf8",
    timeout: network ? 310000 : 90000,
    maxBuffer: 4 * 1024 * 1024,
  });
  return { code: result.status, out: result.stdout || "", reason: result.error?.code || result.signal || "" };
}
function tools() {
  const required = ["ffmpeg", "ffprobe"];
  if ((doctor || mode === "app") && !process.env.MUSICFREE_SRC) required.push("curl");
  const missing = required.filter(
    (cmd) => spawnSync(cmd, [cmd === "curl" ? "--version" : "-version"], { stdio: "ignore" }).status !== 0,
  );
  for (const [name, v] of Object.entries(require("../package.json").devDependencies)) {
    try {
      assert.equal(require("../node_modules/" + name + "/package.json").version, v);
    } catch {
      missing.push(name + "@" + v);
    }
  }
  return missing;
}
async function step(name, fn) {
  const start = Date.now();
  let result;
  try {
    result = await fn();
  } catch (e) {
    result = { status: "FAIL", summary: e.code || "exception" };
  }
  const item = { name, ms: Date.now() - start, ...result };
  r.steps.push(item);
  console.log(item.status, name, item.summary || "");
  if (item.status !== "PASS" || name === "host" || name === "online")
    for (const e of item.events || []) if (!e.startsWith("ok ")) console.log("  " + e);
  return item.status === "PASS";
}
function command(args, extra = {}) {
  const { code, out, reason } = run(args, extra);
  const check = args.includes("--test");
  const events = check
    ? out
        .split(/\r?\n/)
        .filter(
          (s) =>
            /^(?:not )?ok \d+ - |^# (?:bilibili|Youtube) \{ first: /.test(s) &&
            !/:\/\/|cookie|authorization|token=/i.test(s),
        )
        .map((s) => s.slice(0, 200))
    : [];
  const count = (k) => Number(out.match(new RegExp("^# " + k + " (\\d+)$", "m"))?.[1] ?? -1);
  const pass = count("pass"),
    skip = count("skipped"),
    fail = count("fail");
  const expectedSkip = args.includes(path.join("tests","upgrade.test.cjs")) && !extra.MUSICFREE_PARSER ? 1 : 0;
  const good =
    !check ||
    (pass > 0 &&
      fail === 0 &&
      skip === expectedSkip &&
      count("todo") === 0 &&
      count("cancelled") === 0 &&
      (!expectedSkip || events.some((s) => s.includes("official parser") && s.endsWith("# SKIP"))));
  const summary =
    reason || (check ? pass + " passed, " + fail + " failed, " + skip + " skipped" : "exit " + code);
  return {
    status: code === 0 && good ? "PASS" : "FAIL",
    code,
    summary,
    events,
    command: "node " + args.join(" "),
  };
}
async function main() {
  const ready = await step("identity", () => {
    assert(Number(process.versions.node.split(".")[0]) >= 24);
    const list = require("../../subscriptions/plugins.json").plugins;
    assert.deepEqual(
      list.map((x) => x.name),
      ["bilibili", "Youtube", "LRCLIB"],
    );
    for (const { name, version } of list) {
      assert.match(version, /^\d+\.\d+\.\d+$/);
      r.plugins.push({ name, version, sha256: sha(path.join(__dirname, "../../plugins", name + ".js")) });
    }
    return {
      status: "PASS",
      summary: r.plugins.map((p) => p.name + " " + p.version + " " + p.sha256.slice(0, 8)).join(", "),
    };
  });
  if (!ready) return;
  if (doctor || mode === "app" || Object.hasOwn(online, mode)) {
    const missing = tools();
    if (doctor)
      console.log("App / live dependencies", missing.length ? "missing " + missing.join(", ") : "OK");
    else if (
      !(await step("dependencies", () => ({
        status: missing.length ? "FAIL" : "PASS",
        summary: missing.join(", "),
      })))
    )
      return;
  }
  if (Object.hasOwn(online, mode)) {
    await step("online", () => {
      const file = online[mode],
        { code, out, reason } = run([file], {}, true);
      return { ...live(mode, code, out), code, summary: reason || "exit " + code, command: "node " + file };
    });
    return;
  }
  if (mode !== "bench") {
    await step("sync", () => command(["tools/sync.cjs", "--check"]));
    await step("contracts", () => command(["tests/contracts.cjs"]));
  }
  if (doctor) return;
  await step("benchmark", async () => {
    const { code, out } = run(["tools/verification/bench.cjs"]);
    if (code !== 0) return { status: "FAIL", code, summary: "node tools/verification/bench.cjs" };
    r.metrics = compare(JSON.parse(out), baseline);
    const slow = r.metrics.filter((x) => x.regression);
    return {
      status: slow.length ? "FAIL" : "PASS",
      summary: r.metrics.length + " scenarios, " + slow.length + " regressions",
      events: slow.map((x) => x.scenario + " ms " + x.deltaMs + " requests " + x.deltaRequests),
    };
  });
  if (mode === "bench") return;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "musicfree-check-"));
  try {
    const site = path.join(tmp, "site");
    const flags = ["--test", "--test-reporter=tap"];
    if (await step("build-site", () => command(["tools/site.cjs", site]))) {
      await step("installer", () => {
        assert.equal(sha("../subscriptions/plugins.json"), sha(path.join(site, "plugins.json")));
        return command([...flags, "tests/release.test.cjs"], {
          MUSICFREE_PAGE: path.join(site, "index.html"),
        });
      });
    }
    const extra = {};
    if (mode === "app") {
      const ok = await step("MusicFree-v1.0.0", () => {
        require("./verification/host.cjs").prepare(tmp);
        return { status: "PASS", summary: "8 SHA-256" };
      });
      if (ok) {
        extra.MUSICFREE_PARSER = path.join(tmp, "core/lyric/parser.ts");
        await step("host", () => {
          const { code, out, reason } = run(["tools/verification/host.cjs", tmp]);
          const events = out
            .split(/\r?\n/)
            .filter((s) =>
              /^(?:bilibili|Youtube|LRCLIB|lyric|Doctor|Audiomack)-[a-z]+ PASS(?: aac \d+s \d+B [a-z]+)?$/.test(s),
            );
          return {
            status: code === 0 && events.length === 16 ? "PASS" : "FAIL",
            code,
            events,
            summary: reason || events.length + " checks",
          };
        });
      }
    }
    const specs = (dir) =>
      fs
        .readdirSync(dir)
        .filter((x) => x.endsWith(".test.cjs"))
        .sort()
        .map((x) => path.join(dir, x));
    await step("regression", () => command([...flags, ...specs("tests")], extra));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    assert(!fs.existsSync(tmp));
    r.cleaned = true;
  }
}

main()
  .catch((e) => r.steps.push({ name: "runner", status: "FAIL", summary: e.code || "exception" }))
  .finally(() => {
    r.status = ["FAIL", "BLOCKED"].find((x) => r.steps.some((s) => s.status === x)) || "PASS";
    process.exitCode = { PASS: 0, FAIL: 1, BLOCKED: 2 }[r.status];
    if (doctor) return;
    fs.mkdirSync("artifacts", { recursive: true });
    const dir = fs.mkdtempSync("artifacts/" + mode + "-" + r.started.replace(/[:.]/g, "-") + "-");
    fs.writeFileSync(path.join(dir, "report.json"), JSON.stringify(r, null, 2) + "\n");
    fs.writeFileSync(path.join(dir, "report.md"), markdown(r));
    console.log(r.status, dir + "/report.md");
  });
