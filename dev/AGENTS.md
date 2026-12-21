# MusicFree plugin regression checks

Start with the [verify-musicfree skill](../.cursor/skills/verify-musicfree/SKILL.md) and its feature map.
Run all commands from `dev/`. Run `node tools/verify.cjs doctor` then `npm test` with Node 24. Before release, run
`node tools/verify.cjs app` and the relevant online profiles per [VERIFICATION.md](../docs/VERIFICATION.md).
Keep each report and distinguish access blocks from verified media and failed checks.
Use the underlying checks below for focused diagnosis in this directory.

```sh
node tools/sync.cjs --check && node tests/contracts.cjs && node --test tests/*.test.cjs
```

| Rule | Enforcement |
| --- | --- |
| Start playback from the requested public watch page. Preserve in-page playable streams, current WEB configuration and the optional MP4 audio track fallback. | Youtube.js functions readPlayer, candidates, webConfig and tests/youtube-player.test.cjs |
| Prioritize audio. Reject unrelated videos, foreign hosts, silent video and protected formats. | tests/youtube-player.test.cjs and tests/contracts.cjs |
| Retry temporary failures within one playback action. Drop failed metadata, bound the attempt count and respect login and rate limits across qualities. | Youtube.js functions player, getMediaSource and tests/youtube-retry.test.cjs |
| Keep the platform, author, version and update URL consistent with ../subscriptions/plugins.json. | tests/contracts.cjs |
| Use empty settings for low, standard, high and super. Check no-Range GET, actual audio rate, complete length and matching resumed bytes. Exercise mp4Quality=off separately. | tests/download.test.cjs and tests/live.cjs |
| Preserve the working lower-rate audio if higher direct files fail the whole-file check. Do not retry an access refusal. | tests/youtube-download.test.cjs and tests/youtube-online.cjs |
| Enforce YouTube login decisions across import, direct search and playback. A watch link is navigation only. | tests/youtube-access.test.cjs |
| Distinguish a search hit, access prompt, verified stream and complete download. | tests/youtube-online.cjs and tests/full-file.cjs verify the stock first request, resumed bytes and full decode. |
| Never label video qn or total file bandwidth as audio quality. Reject silent, oversized and mismatched files. | tests/download.test.cjs and tests/live.cjs |
| Reuse only verified manifest-only results for at most two seconds. Preserve alternate direct qualities and respect Retry-After. | tests/manifest.test.cjs |
| Check same-ID music responses before considering mirrors. Keep validated partial playback separate from whole-file evidence. | tests/youtube-recovery.test.cjs |
| Reject alternate recording ambiguity, artist, edition, duration and part mismatches. Sync the embedded Bilibili transport from bilibili.js. | tests/youtube-match.test.cjs and node tools/sync.cjs --check |
| Overlap independent checks only. Verify reused file descriptions again, expire the one-use import handoff and preserve refusals. | tests/latency.test.cjs |
| Keep the hosted installer and all raw links aligned with main. Keep separate recording IDs across pages. | tests/release.test.cjs and tests/search.test.cjs |

For a live check, run `node tests/youtube-online.cjs` separately with axios 1.21.1 and FFmpeg installed. Report any blocked stage. Never log signed playback URLs, account data, raw responses or personal library contents.
