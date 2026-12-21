"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { compare, live } = require("../tools/verification/results.cjs");

test("benchmark fails on either extra latency or requests, or missing coverage", () => {
  const base = { rows: [{ scenario: "play", ms: 400, requests: 3 }] };
  const check = (ms, requests) => compare([{ scenario: "play", ms, requests }], base)[0].regression;
  assert.equal(check(400, 3), false);
  assert.equal(check(380, 3), false);
  assert.equal(check(401, 2), true);
  assert.equal(check(100, 4), true);
  assert.throws(() => compare([], base));
});

test("verification gates are separate from empty sources, failures and timeouts", () => {
  const gate =
    "search-results PASS 5ms\nresolve-standard VERIFICATION_REQUIRED 130ms\naudio-decode-standard BLOCKED_NO_SOURCE 131ms";
  assert.equal(live("youtube", 1, gate).status, "BLOCKED");
  for (const denial of ["NO_DIRECT_SOURCE", "FAILED", "PROBE_FAILED", "CHECK_AUDIO_DECODE"]) {
    assert.equal(live("youtube", 1, gate.replace("VERIFICATION_REQUIRED", denial)).status, "FAIL");
  }
  assert.equal(live("youtube", 1, "search-results CHECK_EMPTY_SEARCH 5ms\n" + gate).status, "FAIL");
  assert.equal(live("youtube", null, gate).status, "FAIL");
  assert.equal(live("bilibili", 1, "bilibili search FAILED 412").status, "BLOCKED");
  assert.equal(
    live("bilibili", 1, "low compatible source FAILED 403\nseek bytes FAILED ERR_ASSERTION").status,
    "FAIL",
  );
  assert.equal(live("matched", 1, "mixed-check failed 429").status, "BLOCKED");
});

test("live proof needs four complete files, strips private output and rejects partial success", () => {
  const transcript = ["search-results PASS 80ms"];
  for (const q of ["low", "standard", "high", "super"]) {
    for (const step of ["resolve", "audio-decode", "download-resume-decode"])
      transcript.push(step + "-" + q + " PASS 100ms");
  }
  const lines = transcript.join("\n");
  assert.equal(live("youtube", 0, lines).status, "PASS");
  assert.equal(live("youtube", 0, transcript.slice(0, -1).join("\n")).status, "FAIL");
  const noise = "\nCookie: sample\nhttps://example.invalid/audio?key=sample\nwatch HTTP_200 10ms sample";
  assert.deepEqual(live("youtube", 0, lines + noise).events, transcript);
  assert.deepEqual(live("bilibili", 1, noise).events, []);
  assert.deepEqual(live("matched", 1, noise).events, []);
});

test("stock and alternate downloads cannot be marked successful by a bare exit code", () => {
  for (const name of ["youtube", "bilibili", "matched"]) assert.equal(live(name, 0, "").status, "FAIL");
  const hybrid = "simulated-missing-url real-bilibili matched 450 ms";
  assert.equal(live("matched", 0, hybrid).status, "FAIL");
  assert.equal(live("matched", 0, hybrid + "\nfull-file PASS 87452367B 635s").status, "PASS");
  const rows = [
    "LRCLIB search and synced text",
    "bilibili search",
    "audio-only switch, standard playback",
    "full audio with Range",
    "seek bytes",
  ];
  for (const q of ["low", "standard", "high", "super"])
    rows.push(q + " compatible source", q + " stock GET + tail + decode");
  const proof = rows.map((k) => k + " PASS 100ms").join("\n");
  assert.equal(live("bilibili", 0, proof).status, "PASS");
  assert.equal(live("bilibili", 0, proof.replace("seek bytes", "no seek")).status, "FAIL");
});
