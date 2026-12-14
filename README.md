# MusicFree-Plugins-Johnson-Hu

适用于 [MusicFree Android v1.0.0](https://github.com/maotoumao/MusicFree/releases/tag/v1.0.0) · Johnson Hu

## 批量导入

复制下面一整行，在 MusicFree 的「插件管理」中选「添加插件」→「从网络地址安装」。也可以在「订阅源管理」添加同一地址，再执行「同步订阅源」以便后续更新。

```text
https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/plugins.json
```

| 单独安装（复制链接） | 版本 | 用法 |
| --- | --- | --- |
| [bilibili](https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/bilibili.js) | 3.1.0 | 搜歌名和歌手，或输入 BV 号、av 号、含分 P 的视频链接 |
| [Youtube](https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/Youtube.js) | 3.1.0 | 搜歌名和歌手，或粘贴 YouTube 视频链接 |
| [LRCLIB](https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/LRCLIB.js) | 2.1.0 | 搜索并关联同步歌词，例 `Adele - Hello \| 4:55` |

GitHub Raw 无法访问时，可从仓库下载三个 JS 文件，逐个选「从本地文件安装」。安装前请备份。保留原平台名和歌曲 ID，不会重写已有歌单。其他平台的歌曲仍需对应插件。

## 选版本与校时

- 默认降低翻唱、混音、现场和合集的排序。想听特定版本时，将「现场」「翻唱」或 remix 等写入关键词。结果按页排序，播放始终按原视频 ID 请求。
- 两个音源插件在取词时会向 lrclib.net 发送候选曲名，用时长和歌手等信息在本地筛选。可在各自插件变量将 `autoLyric` 设为 `false` 关闭。应用自身的相似歌词搜索由应用设置控制。手动使用 LRCLIB 时会提交搜索词或歌名与歌手。
- 若视频有片头或版本不同，请在播放页手动关联歌词，按实际时长选版本。单曲用应用内歌词偏移校时。各插件的 `offsetMs` 单位为毫秒，正数延后，负数提前，修改后已缓存的歌词可能需重新获取。没有时间轴的文本无法逐行同步。
- 仅在有权播放和下载时使用。下载取决于平台是否提供可用的媒体直链。YouTube 仅有 HLS 时可尝试播放，不能通过 v1.0.0 下载。登录、地区、版权、验证要求、限流、网络或接口变化均可能影响使用。插件不包含登录凭据。
- 上游接口会变动，可通过订阅源更新。离线回归测试可运行 `node test.cjs`，覆盖模拟搜索、音质切换、分 P、备用地址和歌词偏移。测试不代表真机或实时服务可用性。
