# 播放与替代音源

用户可从搜索、链接或歌单播放、再次播放，并在缺地址时选择严格匹配的替代曲目。

## Sub-features

- `play-start` 首播与复播
- `play-access` 拒绝和限流
- `play-alternate` 缺地址与关闭开关

## How to get to it (user POV)

- 打开搜索结果或未下载的歌单项，点击播放，再次播放。
- 导入 YouTube 链接后点播放。
- 在 Youtube 插件设置切换 biliFallback，重新播放缺地址的歌曲。

## Driving it with verify-musicfree

Preconditions:

- 合成同名、同版本和冲突录音。在线验证需扩展依赖。

- **首播和复播**　运行 `node tools/verify.cjs bench`，核对 play、replay、import-play 的请求数和用时差异。运行 `node --test tests/latency.test.cjs tests/manifest.test.cjs` 确认缓存没有掩盖拒绝或过期。
- **短时复播**　运行 `node --test tests/response.test.cjs`。核对 B 站相同强 ETag 才可复用索引，YouTube 仅复查一次满足条件的音频，遇到拒绝后立即停止。
- **重试和访问**　运行 `node --test tests/youtube-player.test.cjs tests/youtube-retry.test.cjs tests/youtube-access.test.cjs tests/youtube-recovery.test.cjs`。确认音频优先、暂时失败可重试、受限后停止。
- **替代源**　运行 `node --test tests/youtube-match.test.cjs`。同一首歌保留原 ID，版本、歌手、时长、分 P、候选冲突或关闭开关时拒绝替换。`node tools/verify.cjs matched` 在模拟缺地址后要求实际 B 站样片完整解码。
- **原站**　运行 `node tools/verify.cjs youtube`，按档核对 resolve 和 audio-decode。B 站执行 `node tools/verify.cjs bilibili`，核对音频和 seek bytes。

## Gotchas

matched 只证明混合路径。验证要求、限流、未获得地址和媒体解码失败需分开记录。真机首声延迟需设备单独测量。
