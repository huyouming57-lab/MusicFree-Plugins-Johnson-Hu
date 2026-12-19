# 搜索与旧歌单

通过关键词、链接或之前保存的歌曲进入同一录音。

## Sub-features

- `search-rank` 搜索排序与翻页
- `search-link` 直接导入
- `search-legacy` 旧视频 ID 和分 P

## How to get to it (user POV)

- 切换平台，输入歌曲名和歌手，翻到下一页。
- 在 Youtube 输入视频链接或导入单曲，再点播放。
- 在原歌单选择一首未下载的分 P 或旧 ID 歌曲。

## Driving it with verify-musicfree

Preconditions:

- 使用合成旧歌单项，原始数据冻结。

- **等价输入**　运行 `node --test tests/response.test.cjs`。确认全角和半角关键词只发一次搜索，编辑结果不会修改下一次返回的标签，复杂页面仍可翻页。
- **搜索和翻页**　运行 `node --test tests/search.test.cjs`。核对每个平台 first、top3、dup 指标，跨页相同 ID 不重复，另一个分 P 保留。
- **导入**　运行 `node --test tests/latency.test.cjs tests/youtube-access.test.cjs`。链接导入后首次播放复用同一页，过期重新验证，登录要求生效。
- **旧歌单**　运行 `node --test tests/upgrade.test.cjs`，BV、AV、分 P、videoId 指向正确条目，冲突 ID 必须拒绝。运行 `node tools/verify.cjs app`，两平台搜索首项可直接取源。

## Gotchas

合成记录覆盖格式兼容性。旧歌单里的本地缓存可能掩盖远端问题。真机应选择未下载歌曲，禁止删除用户缓存来制造条件。
