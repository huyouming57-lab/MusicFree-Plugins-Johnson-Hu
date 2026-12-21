"use strict";
const assert = require("node:assert/strict");

function compare(rows, baseline) {
  assert.deepEqual(
    rows.map((x) => x.scenario),
    baseline.rows.map((x) => x.scenario),
  );
  return rows.map((r, i) => {
    const ref = baseline.rows[i];
    const deltaMs = r.ms - ref.ms,
      deltaRequests = r.requests - ref.requests;
    assert(Number.isFinite(deltaMs) && Number.isFinite(deltaRequests));
    return { ...r, deltaMs, deltaRequests, regression: deltaMs > 0 || deltaRequests > 0 };
  });
}

// Persist only known, structured events. An earlier real failure still wins
// over a later login gate. A missing source alone doesn't prove a gate.
function live(profile, code, stdout) {
  const events = [];
  let blocked = false,
    failed = false;
  for (const line of stdout.split(/\r?\n/)) {
    if (profile === "youtube") {
      const match =
        /^(search-results|target-in-search|search|player|watch|media|permission|test|(?:resolve|audio-decode|download(?:-resume-decode)?)-(?:low|standard|high|super)|low|standard|high|super) ([A-Z0-9_]{2,45}) (\d+)ms$/.exec(
          line,
        );
      if (!match) continue;
      const [, step, state] = match;
      events.push(line);
      if (!/^(search-results|test|resolve-|audio-decode-|download-)/.test(step)) continue;
      if (
        /^(?:(?:HTTP_)?(?:401|403|429)|LOGIN_REQUIRED|VERIFICATION_REQUIRED|CONSENT_REQUIRED|SIGN_IN_PAGE|PLAYBACK_RESTRICTED)$/.test(
          state,
        )
      )
        blocked = true;
      else if (state !== "PASS" && state !== "BLOCKED_NO_SOURCE") failed = true;
    } else if (profile === "bilibili") {
      const match =
        /^(LRCLIB search and synced text|bilibili search|(?:low|standard|high|super) (?:compatible source|stock GET \+ tail \+ decode)|audio-only switch, standard playback|full audio with Range|seek bytes) (PASS \d+ms|FAILED (?:(?:HTTP )?\d{3}|[A-Z_]{2,32}|unavailable))$/.exec(
          line,
        );
      if (!match) continue;
      events.push(line);
      if (/FAILED (?:HTTP )?(401|403|412|429)$/.test(line)) blocked = true;
      else if (line.includes("FAILED")) failed = true;
    } else if (
      /^simulated-missing-url real-bilibili matched \d+ ms$|^full-file PASS \d+B \d+s$|^mixed-check failed (?:\d{3}|unavailable)$/.test(
        line,
      )
    ) {
      events.push(line);
      if (/failed (401|403|412|429)$/.test(line)) blocked = true;
    }
  }
  const qs = ["low", "standard", "high", "super"];
  const required =
    profile === "youtube"
      ? [
          "search-results",
          ...qs.flatMap((q) => ["resolve-" + q, "audio-decode-" + q, "download-resume-decode-" + q]),
        ]
      : profile === "bilibili"
        ? [
            "LRCLIB search and synced text",
            "bilibili search",
            "audio-only switch, standard playback",
            "full audio with Range",
            "seek bytes",
            ...qs.flatMap((q) => [q + " compatible source", q + " stock GET + tail + decode"]),
          ]
        : [];
  const complete =
    profile === "matched"
      ? events.some((e) => e.startsWith("simulated-")) && events.some((e) => e.startsWith("full-file PASS "))
      : required.every((step) => events.some((e) => e.startsWith(step + " PASS ")));
  const status =
    code === 1 && blocked && !failed
      ? "BLOCKED"
      : code === 0 && complete && !blocked && !failed
        ? "PASS"
        : "FAIL";
  return { status, events };
}

function markdown(r) {
  const lines = [
    "# MusicFree · " + r.mode + " · " + r.status,
    "",
    r.started + " · Node " + r.node,
    "",
    "| 插件 | 版本 | SHA-256 |",
    "|---|---|---|",
    ...r.plugins.map((x) => "| " + x.name + " | " + x.version + " | " + x.sha256 + " |"),
    "",
    "| 检查 | 结果 | 毫秒 | 说明 |",
    "|---|---|---:|---|",
    ...r.steps.map((s) => "| " + [s.name, s.status, s.ms, s.summary || ""].join(" | ") + " |"),
  ];
  if (r.metrics)
    lines.push(
      "",
      "## 固定延迟模拟 · 对比 " + r.baseline.slice(0, 8),
      "",
      "正数表示增加。毫秒只计算模拟网络与定时器等待。",
      "",
      "| 场景 | 毫秒 | 增减 | 请求数 | 增减 |",
      "|---|---:|---:|---:|---:|",
      ...r.metrics.map(
        (x) => "| " + [x.scenario, x.ms, x.deltaMs, x.requests, x.deltaRequests].join(" | ") + " |",
      ),
    );
  for (const s of r.steps)
    if (s.events?.length) lines.push("", "## " + s.name, "", "~~~text", ...s.events, "~~~");
  return lines.join("\n") + "\n";
}
module.exports = { compare, live, markdown };
