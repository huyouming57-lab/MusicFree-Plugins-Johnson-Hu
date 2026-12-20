# MusicFree 插件 · Johnson Hu

适用于 [MusicFree Android v1.0.0](https://github.com/maotoumao/MusicFree/releases/tag/v1.0.0) · [更新记录](CHANGELOG.md) · [测试报告](TEST_REPORT.md) · [一键测试与版本对比](VERIFICATION.md)

遇到转圈、跳歌、下载失败或歌词问题，可单独安装 [MusicFree Doctor · 手机自检与反馈](DOCTOR.md)。单曲搜索 `check`，切到 `Doctor`，点首行右侧「⋯」→「专辑」复制报告。它不在三插件订阅内。

## 四款合并订阅

在 [手机导入页](https://johnson-hu-musicfree-plugins.edgyhorse32.chatgpt.site) 点「复制四款订阅地址」，或复制下面的地址，在 MusicFree「插件管理」中选择「添加插件」→「从网络地址安装」。包含原三款插件和原版 [Audiomack 0.1.1](https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/Audiomack_0.1.1_12thNOV2026.js)。已有三款订阅的用户也可以只添加 Audiomack。

```text
https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/plugins-4.json
```

## 主分支订阅 · bilibili 和 Youtube 4.5.0

**先备份歌单。** 已有主分支订阅时，直接同步即可。新装时复制下面的地址，在「插件管理」选「添加插件」→「从网络地址安装」。也可从「订阅源管理」添加地址后同步。

```text
https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/plugins.json
```

| 单独安装 | 版本 | 本次变化 |
| --- | --- | --- |
| [bilibili](https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/bilibili.js) | 4.5.0 | 原生 MP3 优先，其次纯音频 M4A，必要时选小档有声 MP4 |
| [Youtube](https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/Youtube.js) | 4.5.0 | 原生 MP3 优先，其次纯音频 M4A，同曲回退也按此顺序 |
| [LRCLIB](https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/LRCLIB.js) | 3.1.0 | 保持原版，支持自动取词、手动关联和时间偏移 |

[手机导入页](https://johnson-hu-musicfree-plugins.edgyhorse32.chatgpt.site) 沿用原有访问权限。无法打开时可直接使用上面的公开地址，或下载仓库中的 JS 在本地安装。平台名、原始 ID 与分 P 保持不变。其他平台仍需对应插件。

### 更新后怎么用

1. 同步主分支订阅，确认 **Youtube 和 bilibili 都为 4.5.0**。保留现有歌单和已下载文件。
2. 打开「设置」→「下载」→「下载音质」，直接选低、标准、高或超高。**取消之前失败的任务并新建下载**，避免继续使用原先的音质或残留分片。
3. 优先用 Wi-Fi 测试一首。原版播放与下载使用同一个插件接口，四档兼容意味着播放也可能传输视频。音质是全局设置，实际码率取决于原文件。

### 下载格式和大小

两个插件的「节省存储空间」默认开启。分别将 `saveSpace` 留空或填 `true`，并将 Youtube 的 `preferLow` 留空。播放和下载共用以下顺序，旧文件和已解析的排队任务不会自动改变。

1. 先找原生 **MP3**，即使它比另一个格式的文件大。
2. 没有可用的 MP3 时优先选**纯音频 M4A**，再尝试其他纯音频，例如 WebM。
3. 同一格式内按 App 所选音质匹配码率。目标档不可用时尝试其他档。没有可用纯音频时，优先使用较小的有声视频，可能降低音质。

若希望恢复 4.3.2 的音质优先顺序，在相应插件设置中将 `saveSpace` 填为 `false`。

MusicFree v1.0.0 根据文件头识别扩展名。有些 `.m4a` 是纯音频，有些包含画面。文件体积取决于时长和音视频总码率。插件只选择平台提供的音轨，不能从带画面的文件中拆出音轨，也不会转码或重命名。原生 MP3 不一定比 M4A 小。想减小体积，可以先试低档。

[Doctor 1.0.2](DOCTOR.md) 可以预估大小，例如搜索 `check bili BV1Jy1UziEvn standard`。它使用默认设置。结果中 `AUDIO` 代表纯音频，能识别时会显示 MP3 或 M4A 和音频码率。`MP4` 表示有声视频回退。

### 搜索与复播

无需更改设置。两个插件都能复用全角与半角英文字母、数字不同的相同关键词。直接视频 ID 保持大小写，原歌单、四档音质和替代源开关不变。

- B 站复用已经排好序的搜索结果。导入单分 P 链接后，十秒内可复用核对过的分 P 号。纯音频响应较慢时，可能多发一次同分 P 兼容文件的 HEAD 和首段请求，要求最多 8 KiB。复播仍检查文件头和首段，只有强 ETag 等信息一致才复用已验证的音轨索引。
- YouTube 加快了大页面解析。首选纯音频已通过完整长度和媒体探测、有明确过期时间时，同一音质六秒内可复用一次地址信息。仍发起新的 HEAD 与分段验证。遇到访问限制会停止，地址失效则重新读视频页。音乐页较慢时会更早查询同一视频的网页播放器，可能增加一次请求。
- 缓存只在内存中保留。首次联网搜索、取源和手机开始出声所需时间仍受网络、平台和播放器影响。[查看实测和模拟数据](TEST_REPORT.md)

### B 站

先查当前分 P 的纯音频。默认模式下，在时间和请求次数限制内逐一检查其他音质和格式。仍然无法取得可下载音源才尝试下表中的兼容视频文件。关闭节省空间时，低档沿用 4.3.2 直接取兼容文件的行为。

| App 下载音质 | 默认视频候选顺序（qn） | 关闭省空间时 |
| --- | --- | --- |
| 低 | 16 | 16 |
| 标准或高 | 16、64 | 64、16 |
| 超高 | 16、64、80 | 80、64、16 |

[公开样片实测](TEST_REPORT.md)的标准档为 29.79 MB，和 4.4.0 相同。该样片没有 MP3，最低档 5.21 MB 的纯音频要求分段请求，原版 App 整首下载时只能选含画面的文件。qn 表示视频档位，实际文件大小取决于平台返回内容。不同音质可能得到相同文件。

- 若以前将 `mp4Quality` 设成 `off`，清空或改成 `auto` 即可恢复兼容下载。
- 将 `maxMp4MB` 填为 `100` 可排除大于 100 MB 的兼容 MP4，留空不限。所有候选都受此上限约束。若只要纯音频，设置 `mp4Quality` 为 `off`，原版下载可能再次出现 567。
- 插件用音轨平均码率粗分档。低于 96 kbps 为低，96 起为标准，160 起为高，256 起为超高。未知码率保守标为低，DASH 使用平台音频带宽估计。多声道的总音频码率不代表每声道质量。应用可能继续尝试其他档，插件无法在原版中弹出逐曲确认。
- 想先看体积与音轨，可在安装[测试依赖](TEST_REPORT.md#复现)后执行 `node tools/audio-info.cjs BV1Jy1UziEvn high`。支持 BV、av 和视频链接。只读元数据和有限字节，不保存歌曲。链接需要额外访问视频详情，可能受限。

### Youtube 怎么选音源

原视频优先。公开音乐页面缺少媒体地址时，插件会尝试同一视频 ID 的 YouTube Music 页面和网页播放器接口。只有媒体分段通过且长度一致时，临时的 HEAD 服务器错误才允许保留分段播放候选。播放成功仍需以实际出声为准。

**默认开启 bilibili 匹配**。公开页面提供了音轨描述却没有可用地址时，插件会将公开的歌手和歌名发送至 bilibili 搜索。不会上传歌单、账号、播放记录或把 YouTube 请求头转给 bilibili。独立安装 Youtube.js 即可使用。登录验证、访问拒绝或受保护音轨不会被当成普通的缺地址结果。

- 仅在歌名、歌手标注、版本和时长均符合时选用。时长相差最多 2 秒，另查分 P 再核对。多个候选中优先匹配原歌手或频道的上传者，仍有歧义就放弃。元数据相符无法保证录音相同。
- MusicFree 共用播放和下载接口。备用音源也会用于下载，文件可能含视频，歌单仍显示原 Youtube 条目。请仅下载获授权的内容。关闭跨平台匹配请在 Youtube 插件设置中将 `biliFallback` 填为 `false`。
- 建议在「设置 → 播放」关闭「播放失败时尝试更换音源」，避免系统在插件拒绝不确定匹配后，再跨插件模糊选歌。只接受原视频时，两个开关都需要关闭。设置变更只影响新取源，已下载文件和已开始任务不会自动替换。
- 已装的 YTcheck 只用于旧版诊断，可以停用。无需重建歌单或安装源码补丁。需要回退时可下载 [Youtube 4.2.1](https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/cc1f343439cea4af39fefe1aa211c590c47e0b44/Youtube.js)。

### YouTube 登录与下载

公开内容优先使用纯音频。必须回退到有声视频时，优先使用平台给出的文件字节数，缺失时参考总码率与时长。较大视频不会抢先替代仍在预检的小文件。选择高档时保留同一视频的低码率音轨。如果分段探测通过，但文件长度异常、只支持片段或返回了错误网页，会继续检查其他兼容候选。预检不能保证后续完整传输。允许时也可尝试有声 MP4，将 `allowMuxed` 填为 `false` 即可关闭。原版无法保存 HLS 或 DASH 清单。

如果在手机上仍只有低档能下载，可在 **Youtube 插件变量**中将 `preferLow` 填为 `true`。这样只让 Youtube 优先低档，B 站仍按全局设置下载。此选项也影响 Youtube 播放。留空或填 `false` 恢复按 App 音质选择。低档回退不会提升音质。

出现登录或验证提示，打开歌曲更多菜单，复制视频 ID，粘贴到[导入页的 YouTube 入口](https://johnson-hu-musicfree-plugins.edgyhorse32.chatgpt.site/#youtube)，或在官方应用直接打开原视频。验证由 YouTube 处理。外部登录不会同步至插件或 GitHub 测试机。请勿提供账号、密码、验证码或 Cookie。**公开测试机此前遇到身份验证，模拟下载成功不能证明所有视频可用。**

### 回滚与可选补丁

暂停订阅同步，备份后从[上一版 4.4.0](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/tree/3d83e7ee68b4530fc6dd5e98f976fab69987ac07)下载两个音源 JS，以本地安装覆盖。自动更新可能跳过低版本。LRCLIB 没有变动。检查原歌单、收藏与歌词关联后再恢复同步，同步将重新安装新版。

[下载首请求及拖动](MusicFree-v1.0.0-download.patch) · [安全续传与仅清单提前结束](MusicFree-v1.0.0-safe-resume.patch) · [打开 YouTube 原视频](MusicFree-v1.0.0-youtube-open.patch)

三个补丁都适用于官方 v1.0.0 源码，可单选。以原项目 AGPL-3.0 许可提供。安装 JS 不会应用这些补丁。安全续传补丁只对同次任务、未变地址和强 ETag 尝试断点续传，缺少校验依据时从头重下。若响应不一致，停止写入，需重新发起任务。对旧插件保留逐档回退。补丁未构建签名 APK，安装自签名包前须考虑签名冲突和数据备份。原版更改音质或资源后建议取消未完成的任务，再从头下载。

**维护**　歌词解析和简繁数据改 LRCLIB，排序与自动取词改 Youtube。运行 `node tools/sync.cjs` 同步独立安装文件。用 `node tools/site.cjs ../dist` 构建手机导入页。发布测试分支时用 `node tools/preview.cjs ../staging 分支名`，预览通道需单独上传。回归和每周联网检查见 [AGENTS.md](AGENTS.md) 和 [Actions](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/actions)。

## 选版本与校时

- 默认降低翻唱、混音、现场和合集的排序。想听特定版本时，将「现场」「翻唱」或 remix 等写入关键词。结果按页排序，播放始终按原视频 ID 请求。
- 两个音源插件在取词时会向 lrclib.net 发送候选曲名，用时长和歌手等信息在本地筛选。可在各自插件变量将 `autoLyric` 设为 `false` 关闭。应用自身的相似歌词搜索由应用设置控制。手动使用 LRCLIB 时会提交搜索词或歌名与歌手。
- 若视频有片头或版本不同，请在播放页手动关联歌词，按实际时长选版本。单曲用应用内歌词偏移校时。各插件的 `offsetMs` 单位为毫秒，正数延后，负数提前，修改后已缓存的歌词可能需重新获取。没有时间轴的文本无法逐行同步。
- 仅在有权播放和下载时使用。下载取决于平台是否提供可用的媒体直链。YouTube 仅有 HLS 或 DASH 清单时可尝试播放，不能通过 v1.0.0 下载。登录、地区、版权、验证要求、限流、网络或接口变化均可能影响使用。插件不包含登录凭据。
- 上游接口会变动，可通过订阅源更新。离线回归测试可运行 `node test.cjs`，覆盖模拟搜索、音质切换、分 P、备用地址和歌词偏移。测试不代表真机或实时服务可用性。

## 历史记录 · Youtube 3.1.3 · 取源与自动重试

在「插件管理」同步订阅源后，当时版本为 Youtube 3.1.3。原有 bilibili、LRCLIB、歌单、视频 ID 与歌词关联不用迁移。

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
