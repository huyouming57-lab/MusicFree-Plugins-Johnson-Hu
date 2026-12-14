# MusicFree 插件 · Johnson Hu

适用于 [MusicFree Android v1.0.0](https://github.com/maotoumao/MusicFree/releases/tag/v1.0.0) · [更新记录](CHANGELOG.md) · [测试报告](TEST_REPORT.md)

## 4.1.1 / 3.1.0 预览版

**预览版会替换同名插件。请先备份歌单。** B 站兼容下载已完成网络测试，YouTube 仍受登录限制。Android 真机尚未验收。

**B 站**　进入「设置」→「下载」→「下载音质」选「低音质」。播放音质保持「标准」。这是全局下载设置，会影响其他平台。插件无法直接区分播放和下载，默认将低音质档用于兼容 MP4，选该档播放也会下载视频数据。兼容文件保留视频轨，可能显示为 m4a，体积较大。想保留低音质纯音频可将插件变量 mp4Quality 设为 off，或指定 standard、high、super 中的另一档用于 MP4。若平台不提供单文件或拒绝访问，兼容档仍可能失败。

**YouTube**　登录仅由官方应用或浏览器处理。原版 MusicFree 可在歌曲更多菜单点 ID 复制，然后在 YouTube 打开原视频。有源码构建条件的用户可应用[可选跳转补丁](MusicFree-v1.0.0-youtube-open.patch)，为具有标准 ID 的 Youtube 歌曲增加外部播放菜单。补丁需重新构建，不随插件安装。该入口不授予 MusicFree 音频下载权限。

复制这一整行，在「插件管理」选择「添加插件」→「从网络地址安装」。持续更新可在「订阅源管理」添加地址并同步。

```text
https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/preview-410/plugins.json
```

| 单项导入 | 版本 | 主要改动 |
| --- | --- | --- |
| [bilibili](https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/preview-410/bilibili.js) | 4.1.1 | 旧分 P、节点筛选、重试 |
| [Youtube](https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/preview-410/Youtube.js) | 4.1.1 | 视频身份校验、跨页去重、访问限制处理 |
| [LRCLIB](https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/preview-410/LRCLIB.js) | 3.1.0 | 歌名与歌手联合检索、同步词和普通歌词 |

**恢复旧版**　移除预览订阅，备份后从[固定基线](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/tree/34ad62a38650a9891be5aad8592d832994c72a5b)下载三个 JS，通过本地文件安装覆盖。仅同步订阅可能跳过较低版本。避免同时订阅两个通道。

**维护**　歌词解析与简繁数据改 LRCLIB，排序与自动取词改 Youtube，然后运行 `node tools/sync.cjs` 同步独立安装文件。用 `node tools/preview.cjs ../staging` 在单独目录生成预览版。静态导入页部署时把预览版三个 JS 与 docs/index.html 放在同一目录。

## 原有 main 订阅与历史说明


复制下面一整行，在 MusicFree 的「插件管理」中选「添加插件」→「从网络地址安装」。也可以在「订阅源管理」添加同一地址，再执行「同步订阅源」以便后续更新。

```text
https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/plugins.json
```

| 单独安装（复制链接） | 版本 | 用法 |
| --- | --- | --- |
| [bilibili](https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/bilibili.js) | 3.1.2 | 搜歌名和歌手，或输入 BV 号、av 号、含分 P 的视频链接 |
| [Youtube](https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/Youtube.js) | 3.1.3 | 搜歌名和歌手，或粘贴 YouTube 视频链接 |
| [LRCLIB](https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/LRCLIB.js) | 2.1.0 | 搜索并关联同步歌词，例 `Adele - Hello \| 4:55` |

GitHub Raw 无法访问时，可从仓库下载三个 JS 文件，逐个选「从本地文件安装」。安装前请备份。保留原平台名和歌曲 ID，不会重写已有歌单。其他平台的歌曲仍需对应插件。

## 选版本与校时

- 默认降低翻唱、混音、现场和合集的排序。想听特定版本时，将「现场」「翻唱」或 remix 等写入关键词。结果按页排序，播放始终按原视频 ID 请求。
- 两个音源插件在取词时会向 lrclib.net 发送候选曲名，用时长和歌手等信息在本地筛选。可在各自插件变量将 `autoLyric` 设为 `false` 关闭。应用自身的相似歌词搜索由应用设置控制。手动使用 LRCLIB 时会提交搜索词或歌名与歌手。
- 若视频有片头或版本不同，请在播放页手动关联歌词，按实际时长选版本。单曲用应用内歌词偏移校时。各插件的 `offsetMs` 单位为毫秒，正数延后，负数提前，修改后已缓存的歌词可能需重新获取。没有时间轴的文本无法逐行同步。
- 仅在有权播放和下载时使用。下载取决于平台是否提供可用的媒体直链。YouTube 仅有 HLS 或 DASH 清单时可尝试播放，不能通过 v1.0.0 下载。登录、地区、版权、验证要求、限流、网络或接口变化均可能影响使用。插件不包含登录凭据。
- 上游接口会变动，可通过订阅源更新。离线回归测试可运行 `node test.cjs`，覆盖模拟搜索、音质切换、分 P、备用地址和歌词偏移。测试不代表真机或实时服务可用性。

## Youtube 3.1.3 · 取源与自动重试

在「插件管理」同步订阅源，确认 Youtube 显示 3.1.3 即可。原有 bilibili、LRCLIB、歌单、视频 ID 与歌词关联不用迁移。

- 恢复 0.2.1 的视频页优先策略。先读取当前视频的公开播放器数据，必要时使用页面提供的 WEB 配置。保留 3.1.2 的搜索排序、重复请求合并和 LRCLIB 自动取词。
- 临时返回空音源、提示重新加载、超时或服务暂时异常时，插件会重新取源。一次调用至多 3 轮，额外等待 250 和 650 毫秒，目标总时限 9 秒。重试不复用上次的空响应。明确的登录要求、访问拒绝或限流会停止本轮请求。插件不会代为登录。
- 优先纯音频。没有可用纯音频时，默认尝试含音轨的 MP4，也支持符合 MusicFree 格式的 HLS、DASH 清单。MP4 可能额外消耗视频流量，下载可能保存视频。如需关闭 MP4 视频回退，在 Youtube 插件变量中将 `allowMuxed` 填为 `false`。此开关仅控制直连的 MP4 视频，不限制流媒体清单的流量。
- 验证命令和回归规则见 [AGENTS.md](AGENTS.md)。模拟测试验证重试与选源。在线结果只代表测试当时的网络和视频，不能保证其他设备可以播放。
- [3.1.3 在线测试](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/actions/runs/49249663315) GitHub Actions 回归测试通过。公开视频搜索命中，视频页返回 HTTP 200，播放器要求登录（LOGIN_REQUIRED），未取得可解码的音频。

## 3.1.2 搜索和取源提速（历史版本）

- bilibili 优先使用公开搜索接口。访客信息按需获取，同一关键词、类型、页码的结果在内存保留 60 秒。优先检测 B 站音频节点，减少等待备用节点的时间。重复取源仍会检测媒体响应。
- Youtube 合并同时发出的相同搜索，首选音频地址失败或超过 350 毫秒未响应时尝试备用地址。收到登录要求后，同一视频短时间内不再重复申请不同音质。此版本不采集账号、密码或浏览器 Cookie。
- [YouTube 在线测试记录](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/actions/runs/49247514219) 使用 Blender Foundation 的 Big Buck Bunny。搜索命中，播放器响应为 `LOGIN_REQUIRED`，未取得音频，因此在线播放和下载未通过验证。不同网络、视频和设备的结果可能不同。
- [在线测试脚本](youtube-online.cjs) 可在安装 Node.js、FFmpeg 与 axios 1.21.1 的环境运行 `node youtube-online.cjs`。脚本使用固定的公开视频，无定时任务。成功需取得音源并解码音频，登录限制或网络错误会报告失败。音频只在内存中处理。

## 3.1.1 播放与下载修正（保留）

- 两个音源插件将直接音频的首次请求设为 `Range: bytes=0-`，不把 512 字节的预检范围交给播放器。HLS 清单不附加这个请求头。播放前检查音频响应。
- 在测试网络上，同一条 B 站音源不带 Range 时返回 HTTP 567，带上后返回 206，完整读取及解码成功。以上结果不代替 Android 真机验证。
- **官方 Android v1.0.0 的下载器会移除插件传入的 Range**。需要此请求头的音源可能仍会下载失败。部分设备拖动时还可能发出重复的范围请求。订阅只能更新插件，不能更改应用原生代码。

### 可选 Android 源码补丁

[下载补丁](MusicFree-v1.0.0-download.patch) · [MusicFree v1.0.0 源码](https://github.com/maotoumao/MusicFree/tree/v1.0.0) · [上游 AGPL-3.0 许可](https://github.com/maotoumao/MusicFree/blob/v1.0.0/LICENSE)

补丁按上游 AGPL-3.0 许可提供。仅适用于 v1.0.0。将补丁保存在源码目录外，在干净的该版本源码根目录执行以下命令，按实际路径替换文件名。

```sh
git apply --check ../MusicFree-v1.0.0-download.patch
git apply ../MusicFree-v1.0.0-download.patch
```

随后按上游 Android 构建流程重新编译。补丁只放行完整的 `bytes=0-` 初次下载请求，续传仍由引擎指定真实偏移。播放器若同时收到初始范围与 Media3 的拖动范围，仅保留后者。其他请求不变。补丁不能导入插件管理器，不能解除平台访问限制。自签名 APK 通常不能覆盖官方签名版本，操作前请另行备份，不要为测试直接卸载原应用。
