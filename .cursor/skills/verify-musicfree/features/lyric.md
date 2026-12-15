# 歌词关联与滚动

用户自动获取歌词、手动选择版本并校正逐行同步。

## Sub-features

- `lyric-auto` 自动匹配与关闭
- `lyric-manual` 关联与旧绑定
- `lyric-seek` 前后拖动和时间偏移

## How to get to it (user POV)

- 播放两平台歌曲并进入歌词页。
- 手动关联 LRCLIB，输入歌手和曲名，按时长选版本。
- 调节单曲偏移或 offsetMs，拖动进度条再向前回退。

## Driving it with verify-musicfree

Preconditions:

- 官方解析器检查需 app 模式并通过源码哈希核对。

- **自动与手动**　运行 `node --test tests/upgrade.test.cjs`。错误歌手拒绝，关闭自动取词后不请求，旧绑定保留且偏移只加一次。
- **时间轴**　运行 `node tools/verify.cjs app`。LRCLIB-search、lyric-seek 和 official parser 均需通过。时间 0、1.5、22、13、2 秒依次对应未开始、第 1、3、2、1 行。
- **线上**　使用 `node tools/verify.cjs bilibili`。LRCLIB search and synced text 要匹配歌手、歌名、时长并含多行时间戳。

## Gotchas

纯文本无时间戳时不能声称逐行同步。单跑 upgrade 会跳过官方解析器。UI 滚动动画与音画同步还需真机。
