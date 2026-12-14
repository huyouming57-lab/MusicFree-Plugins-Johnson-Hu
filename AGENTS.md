# MusicFree plugin regression checks

Run these checks at the repository root before publishing an update.

```sh
node tools/sync.cjs --check && node test.cjs && node --test youtube-player.test.cjs youtube-retry.test.cjs tests/*.test.cjs
```

| Rule | Enforcement |
| --- | --- |
| Start playback from the requested public watch page. Preserve in-page playable streams, current WEB configuration and the optional MP4 audio track fallback. | Youtube.js functions readPlayer, candidates, webConfig and youtube-player.test.cjs |
| Prioritize audio. Reject unrelated videos, foreign hosts, silent video and protected formats. | youtube-player.test.cjs and test.cjs |
| Retry temporary failures within one playback action. Drop failed metadata, bound the attempt count and respect login and rate limits across qualities. | Youtube.js functions player, getMediaSource and youtube-retry.test.cjs |
| Keep the platform, author, version and update URL consistent with plugins.json. | test.cjs |
| Verify a default low-quality Bilibili download with no initial Range, full length, an audio track and matching resumed bytes. Keep standard playback audio-only. | tests/download.test.cjs and tests/live.cjs |
| Enforce YouTube login decisions across import, direct search and playback. A watch link is navigation only. | tests/youtube-access.test.cjs |
| Distinguish a search hit, access prompt, verified stream and complete download. | youtube-online.cjs and tests/full-file.cjs verify the stock first request, resumed bytes and full decode. |
| Never label video qn or total file bandwidth as audio quality. Reject silent, oversized and mismatched files. | tests/download.test.cjs and tests/live.cjs |
| Reuse only verified manifest-only results for at most two seconds. Preserve alternate direct qualities and respect Retry-After. | tests/manifest.test.cjs |
| Keep the hosted installer and all raw links aligned with main. Keep separate recording IDs across pages. | tests/release.test.cjs and tests/search.test.cjs |

For a live check, run `node youtube-online.cjs` separately with axios 1.21.1 and FFmpeg installed. Report any blocked stage. Never log signed playback URLs, account data, raw responses or personal library contents.
