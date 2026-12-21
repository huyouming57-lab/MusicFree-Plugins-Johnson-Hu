# MusicFree Android v1.0.0 · bilibili 和 Youtube 4.5.0

> 这里保留各版本的实测记录。目录调整后，复现脚本和 npm 命令均从仓库的 `dev/` 目录运行。新地址见[安装说明](../README.md)。

## 4.5.0 格式与下载验证

默认先尝试原生 MP3，再选纯音频 M4A、其他纯音频，最后尝试较小的有声视频。可用格式取决于每次请求的结果。

| 检查 | 结果 | 验证范围 |
| --- | --- | --- |
| 两个音源的 MP3 与 M4A 顺序 | MP3 较大时仍优先。MP3 地址失效时选 M4A | 官方 v1.0.0 插件沙箱和下载选源代码，模拟 HTTP，实际编码的 2 秒测试音 |
| 音轨验证 | 文件逐字节一致，ffprobe 确认只有一条 MP3 或 AAC 音轨，FFmpeg 完整解码 | 使用本地生成的 192 kbps MP3 和 64 kbps AAC 测试文件，无用户音频 |
| B 站公开样片 BV1Jy1UziEvn | 三条 AAC 音轨，约 66、107、187 kbps，无原生 MP3 | 检查同一分 P 的 DASH 音频元数据 |
| 最低档纯音频 | 带 `Range: bytes=0-` 返回 206，5,212,102 字节，634.624 秒，只有 AAC。去掉 Range 返回 567 | [官方 Android 下载器](https://github.com/maotoumao/MusicFree/blob/v1.0.0/android/app/src/main/java/fun/upup/musicfree/download/DownloadEngine.kt) 首次请求会移除 Range |
| B 站默认四档 | 整首下载、尾段比对、解码通过。标准档仍为 29,794,370 字节，含视频，与 4.4.0 一样大 | Doctor 1.0.2 预检显示 `MP4`、`29.8MB`、`64kbps` |
| 跨站同曲 | 模拟 YouTube 缺地址，真实 B 站匹配并下载，解码约 635 秒 | 仅验证跨站路径 |

复现格式排序和异常响应可运行 `node --test tests/audio-format.test.cjs`。使用 `node tools/verify.cjs app` 增加官方选源与实际编码测试。线上检查分别运行 `node tools/verify.cjs bilibili`、`node tools/verify.cjs matched`。YouTube 原站的状态单独见 [GitHub Actions](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/actions)。模拟响应不能证明平台提供 MP3。未验证 Android 真机落盘、复播。

## 4.4.0 存储占用测试（历史）

公开样片 Big Buck Bunny（BV1Jy1UziEvn），同一分 P，时长约 635 秒。1 MB 按 1,000,000 字节计。测试没有转码。

| 标准档 | 文件字节数 | 音频码率 | 文件类型 |
| --- | ---: | ---: | --- |
| 4.3.2 | 87,852,504 | 约 185 kbps | 含画面的 MP4 |
| 4.4.0 默认 | 29,794,370 | 约 64 kbps | 含画面的 MP4 |

此次节省 66.1%，代价是降低音质。其他歌曲的可用音源不同，不能保证同等收益。用 ffprobe 检查旧版样片，确认有 912 kbps 的 H.264 视频和 AAC 音频。将两档样片文件头和纯音频对照交给 [v1.0.0 官方 ContainerSniffer](https://github.com/maotoumao/MusicFree/blob/v1.0.0/android/app/src/main/java/fun/upup/musicfree/download/ContainerSniffer.kt) 的 Kotlin 实现，三者都返回 m4a。[下载器调用插件的代码](https://github.com/maotoumao/MusicFree/blob/v1.0.0/src/core/download/transfer/source.ts) 接收网址、请求头和实际音质，未提供输出转码选项。

- `node tools/verify.cjs bilibili` 在该样片的低、标准、高、超高档均通过整文件下载、尾段比对与解码。默认都命中 qn 16。
- `node tools/verify.cjs matched` 模拟 YouTube 缺少地址，用真实 B 站网络匹配并下载同一样片，得到 29,794,370 字节，解码约 635 秒。这不代表 YouTube 原站下载成功。
- `node --test tests/download.test.cjs tests/youtube-download.test.cjs` 覆盖纯音频备选、小文件优先、音质优先、音频码率、大小上限、原生 MP3 和访问拒绝。YouTube 相关选源使用模拟 HTTP 响应。原站实测状态见 [GitHub Actions](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/actions)。未验证 Android 真机落盘和复播。
- Doctor 1.0.1 的 `check bili BV1Jy1UziEvn standard` 返回 `MP4` 和 `29.8MB`，为媒体长度预检。保存时写入的标签和封面可能影响最终大小。

## 4.3.2 历史测速

B 站立即复播的两轮实测都更快。首次搜索、首次取源波动较大，暂不判断稳定提速。YouTube 原站访问受限，下面的 YouTube 数字来自本地模拟。计时到插件交还音源为止，未测 Android 播放器首次出声。

## 公开样片对照

在相同环境下调用插件搜索 Big Buck Bunny，选择 BV1Jy1UziEvn，标准档，获得同一大小的 87,852,504 字节文件。第一轮先跑 4.3.1，第二轮先跑新版。单位为毫秒。此表为开发阶段的两轮对照，发布前又补充了对不同强 ETag 的拒绝和首段请求的取消保护。

| 场景 | 4.3.1 两轮 | 4.3.2 两轮 |
|---|---|---|
| B 站首次搜索 | 1537、1089 | 1241、1311 |
| B 站首次取源 | 3349、2296 | 2421、2460 |
| B 站立即复播 | 1284、1455 | 333、677 |

这个样片的音轨索引不在首段内。旧版复播每次用三个媒体请求，新版在文件头和首段都确认相同强 ETag 后只用两个。无标识、弱标识、过期均重新读取索引。两次请求返回的强标识互相矛盾时拒绝拼接。

## 固定条件对照

运行 `node tools/verify.cjs bench`。以原 4.3.1 的三个发布文件为对照，先核对 SHA-256，保留原 13 项数据，追加 5 项。虚拟时钟只计模拟网络和定时器等待。18 个场景中 6 项缩短，其余持平。请求数按场景计，不代表所有网络条件。

| 场景 | 4.3.1 → 4.3.2 毫秒 | 请求次数 |
|---|---|---|
| 两个平台分别用全角英数重复搜同一关键词 | 200 → 0 | 各 1 → 0 |
| B 站常规取源，纯音频 HEAD 返回 567 | 650 → 610 | 5 → 5 |
| B 站导入单分 P 链接再取源 | 1050 → 810 | 7 → 6 |
| YouTube 有明确过期时间的已验证纯音频，六秒内复播一次 | 400 → 150 | 3 → 2 |
| YouTube 缺地址，同 ID 音乐页未返回音频，网页播放器可用 | 1070 → 950 | 5 → 5 |
| YouTube 普通首次直连 | 400 → 400 | 3 → 3 |

另用 Node.js 24、合成的 20 条搜索结果测量本地处理。每轮预热 10 次，两轮交替先后顺序。YouTube 单条赋值脚本约 560 KB，65 个不同查询的中位数分别由 2.09、1.87 降至 0.33、0.33 毫秒。B 站每轮重复 800 次的中位数由 0.043、0.043 降至 0.006、0.006 毫秒。实际搜索通常仍以网络耗时为主。

## 验证与边界

- `node tools/verify.cjs app` 的 89 项回归、14 项官方源码集成和 3 项生成安装页检查通过。12 项新用例在旧版中复现了 11 项差异。复杂页面兼容用例在两版都通过。
- 混合测试曾因同一片名存在不同上传者而拒绝意外的视频 ID。原模拟输入在片名中使用了歌手分隔符。修改模拟标题并单独提供署名后，仍要求精确命中原 BV 号，公开样片已通过完整文件、续传与 635 秒解码。未放宽插件匹配规则。
- 本地云端访问 YouTube 搜索返回 HTTP 403。公开运行器的分平台结果见 [GitHub Actions](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/actions/workflows/musicfree.yml)。验证码、授权或限流不能计为播放通过。使用 [验证说明](VERIFICATION.md) 复测。

---

# MusicFree Android v1.0.0 · bilibili 和 Youtube 4.3.1

## 播放前等待

下面是两轮同环境对照。第一轮先跑旧版，第二轮先跑新版。单位为毫秒。用 Node 调用安装版插件，标准音质，从发起取源到返回音源，不含 Android 播放器缓冲、解码和首次出声。旧版是 bilibili 4.2.1 与 Youtube 4.3.0。样本量较小，网络波动会影响差值。

| 场景 | 旧版两轮 | 新版两轮 | 平均耗时变化 |
| --- | --- | --- | --- |
| bilibili 首次取源 | 4019、3006 | 2413、2034 | 约减少 37% |
| bilibili 立即复播 | 2501、3741 | 1161、730 | 约减少 70% |
| Youtube 缺地址后匹配 bilibili | 5815、4731 | 3776、3536 | 约减少 31% |
| 同一匹配立即复播 | 4016、2639 | 861、391 | 约减少 81% |

- 两条路径使用同一公开测试片 Big Buck Bunny（BV1Jy1UziEvn）。直接路径从 bilibili 搜索结果选择，混合路径使用模拟的 YouTube 缺地址页面，其余为实际 bilibili 网络请求。四组均选择同一大小的 87,852,504 字节文件。可用 `node tools/matched-live.cjs` 单独测混合路径并验证完整文件。
- bilibili 首次搜索旧版 2085、1230 毫秒，新版 1799、1334 毫秒。两轮结果方向不一致，暂不判断冷搜索有稳定改善。去掉访客初始化的原型遇到 HTTP 412，保留了访客初始化。多次相同关键词使用内存结果。
- YouTube 原站的云端测试曾因真人验证停止。另用相同延时模拟页面、分段和文件头请求各 300 毫秒。直连取源 911 → 605 毫秒，已导入 ID 后首次取源 907 → 304 毫秒。加入 650 毫秒无结果音乐页和 450 毫秒播放器接口后，2009 → 1275 毫秒。模拟只用于检查请求顺序，不能用于预测手机实测速度。
- 运行 `node --test tests/latency.test.cjs` 核对并行验证、缓存失效、访问限制和重复搜索。8 个新增检查中 7 个可在旧版复现差异，另一个保证访问拒绝仍会停止重试。

---

# MusicFree Android v1.0.0 · Youtube 4.3.0

## 验证范围

- 在修改前的 Youtube 4.2.1 上运行两组新增测试，9 项中 8 项失败。新版 65 项回归通过，包括相同 ID 的音乐页、接口参数、HEAD 503、换源禁用、同名歧义、错歌手、翻唱、现场版、时长偏差、多分 P 和限流。
- 混合测试使用 MusicFree v1.0.0 的 JS 插件沙箱。模拟公开页面列出音轨但没有 URL。其后真实请求 bilibili，以 Blender 的公开测试片 Big Buck Bunny 验证。第一次返回两个同名同时长的候选，拒绝选曲。加入上传者核对后，唯一符合上传者条件的样本 BV1Jy1UziEvn 在标准档 5.403 秒完成取源。整文件 GET 用时 112.429 秒，87,852,504 字节。末尾 1 MiB 续传与原文件一致。FFmpeg 完整解码出 634.624 秒 AAC 双声道，约 185 kbps。包含视频。
- 以上只证明该备用路径在公开测试片上可用。真实 YouTube 原站、其他歌曲和 Android 真机播放仍需各自验证。独立的原站测试关闭 bilibili 匹配，不能用备用结果代替原站验证。

安装下文的测试依赖后，可运行 `node tools/matched-live.cjs` 复查混合测试。下载约 88 MB，不落盘。公开搜索结果随时可能变化。

---

# MusicFree Android v1.0.0 · 4.2.1 下载验证

2026-12-14 · bilibili 4.2.1、Youtube 4.2.1、LRCLIB 3.1.0 · [插件实现](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/tree/a4e1404c31dbdb439475cbb5ca899e5b449fb868) · [安装和回滚](../README.md) · [联网复测](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/actions/workflows/musicfree.yml)

**复现条件**　使用 Node 运行官方 v1.0.0 的 resolveDownloadSource，访客网络，未设置插件变量。模拟官方原生下载器移除初始 Range。旧版测试曾把 mp4Quality 手动设为 high，只验证了指定档位。4.2.1 的自动检查改为默认设置验证四档，单独测试关闭视频的行为。

## B 站 · 公网逐档对照

样本 BV1Jy1UziEvn，第一分 P。每行一次，4.2.0 只读首请求响应头，4.2.1 每档均实际读取完整文件。取源和传输分开计时，网络波动明显。

| App 选择 | 4.2.0 首请求 | 4.2.1 首请求 | 新版取源 | 整体 GET | AAC 双声道 | 文件字节 |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| 低 | 200 | 200 | 5,262 ms | 3,617 ms | 64,000 bps | 29,794,370 |
| 标准 | 567 | 200 | 4,852 ms | 11,890 ms | 185,042 bps | 87,852,504 |
| 高 | 567 | 200 | 4,951 ms | 10,591 ms | 185,042 bps | 87,852,504 |
| 超高 | 567 | 200 | 4,101 ms | 111,334 ms | 185,042 bps | 87,852,504 |

4/4 完成长度检查、续传末尾 1 MiB 比对及 FFmpeg 全段解码，每段 634.624 秒，未依靠宿主改档。超高请求 qn 80，平台实际返回 qn 64。标准、高、超高获得相同码率，均报告实际档位 high。兼容 MP4 可能额外传输视频。仅一条公开样本，不推断其他视频或其他网络成功率。

## YouTube · 分开记录模拟和联网

本地使用官方 JS 下载取源代码，模拟视频页与媒体服务器，生成真实的 5 秒 AAC 文件。四档都可用时，低、标准、高、超高分别选到对应的输入文件。高档只能读分段而无 Range 请求返回 567 时，四档均选到低档并报告 low。两组共 8/8 完成全文件长度、续传比对和 FFmpeg 解码。此处 567 是构造的故障，无法据此确定用户设备上 YouTube 的实际失败原因。

YouTube 接口没有官方账号会话。访客要求登录或身份验证时停止继续请求。仅当 Actions 的对应音质出现 download-resume-decode 通过时，该样本才算完成线上下载验证。上版公开测试机要求验证，此处没有将模拟测试计入线上通过数。

## 回归范围

- 本地运行同步检查、test.cjs 和全部 56 个 Node 测试，含 v1.0.0 官方歌词解析器。另测托管安装页的复制地址、本地 JS 文件和原视频链接。
- 未连接 Android 真机。尚未完成实体设备断网重启重播、实际暂停续传和不同网络的视频样本验证。已有下载未改写。需在取消原失败任务后用新任务测试。
- 测试方法与依赖见下方「复现」。历史记录仅代表当时的代码与设置。

---

## 历史报告 · 4.2.0

2026-12-14 · bilibili 4.2.0、Youtube 4.2.0、LRCLIB 3.1.0 · Johnson Hu

**部分通过。** B 站样本的高档下载已经取得更高码率的完整音轨。YouTube 访客请求在验证阶段停止。尚未完成官方 APK 真机、断网重启或大规模真实曲库验收。[Issue #3](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/issues/3) 继续跟踪。

[上版基线](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/tree/1fd883419b22fb7f28e4e8742456d891a01512d9) · [本次插件源码](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/tree/bad95759883acb9576fd138a0557de49efe09326) · [独立验证任务](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/actions/runs/49307872618) · [订阅、单装、导入页与回滚](../README.md)

## 公开样本实测

测试端为 Linux 云环境和 GitHub 托管 Ubuntu，均以访客身份运行。样本为 Blender Foundation 的 Big Buck Bunny。仅使用公开 ID。下表 B 站耗时来自 [GitHub 作业](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/actions/runs/49307872618/job/151717126261)，每行一次，标准播放另列。下载计时包含完整 GET，不含取源、续传和解码。

| BV1Jy1UziEvn 第一分 P | qn 请求及返回 | 封装 | FFprobe AAC 双声道 | 字节 | 取源 | 整体 GET |
| --- | --- | --- | --- | ---: | ---: | ---: |
| 低档 | 16 → 16 | mp4 | 64,000 bps | 29,794,370 | 903 ms | 15,696 ms |
| 高档兼容 | 64 → 64 | mp4720 | 185,042 bps | 87,852,504 | 2,317 ms | 5,109 ms |

- 两个兼容档分别通过原版无 Range 首请求、长度校验、末尾 1 MiB 的 206 续传和逐字节比对，FFmpeg 严格解码 634.624 秒。额外流量约 2.95 倍。云环境又两次验证高档，下载分别为 159,921 和 43,602 ms。网络波动明显，不据此判断高档更快。
- 标准播放仍为纯音频，带 Range 完整解码并核对拖动分段。GitHub 取源 668 ms。云环境 FFprobe 实测 AAC 87,053 bps，8,471,917 字节。接口音频带宽估计为 106,776 bps。带宽含开销。此结果只证明可读音频，不证明原版无 Range 下载可用。完整文件能力检查仍曾返回 567。
- 云端候选对照中，样本一 qn 32 返回 16，80 返回 64。第二个样本 BV144411v7qb 第一分 P 请求 16、32、64、80 均返回 qn 80，大小相同。插件读到 AAC 160,024 bps、六声道、约 634.2 秒、244,604,252 字节。只做有界索引检查，未下载整段。预检工具直接读取 BV 成功，另一次视频详情请求出现 412，链接导入仍可能受限。
- [YouTube 作业](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/actions/runs/49307872618/job/151717126575) 使用 aqz-KE-bpKQ。搜索命中用时 632 ms，播放页 HTTP 200 用时 644 ms，取源在 647 ms 报 VERIFICATION_REQUIRED。没有媒体字节，解码和下载均受阻。整次工作流保留失败状态。未尝试获取个人登录数据。云端浏览器也未连通登录页。官方应用外部登录和内播是独立的验证项。
- LRCLIB 在线搜索并读取 Adele 的 Hello 同步歌词成功，476 ms。没有人工逐行标注集，无法验证真实匹配率或时间误差中位数。

## 对照与回归

| 验收项 | 结论与边界 |
| --- | --- |
| 旧版对照 | 新增的 B 站下载与 YouTube 清单测试分别在 4.1.1 复现 4 项失败。新插件通过。官方解析器文件经 SHA-256 校验。独立验证分支 Node 测试 45/45，追加导入页与错误文件测试后本地 48/48，原 test.cjs 也通过。 |
| 仅清单 | 用官方 v1.0.0 下载取源代码模拟四档。4.1.1 共 8 次联网，4.2.0 共 2 次，都是不可下载。两秒内只共享已验证且无可用直链候选的清单。过期、探测失败或有直链候选的结果不会被拿来替代其他档。可选补丁将调用次数从 4 降至 1，网络请求仍为 2。另有直链时两种宿主均能继续回退。 |
| 延迟 | HLS 四档下载失败的模拟耗时，每组 10 次冷启动，中位数和最近秩 P95。每请求延迟 5 ms 时，旧 44.5/50 ms，新 11/14 ms。每请求延迟 80 ms 时，旧 645.5/659 ms，新 161/175 ms。各组均为 10/10 正确拒绝，下载成功 0/10。未测真机首帧、首字节或热启动分位数。 |
| 搜索与身份 | 两平台各 100 个中英日韩模拟查询，各 100/100 首位与前三位命中，0/800 重复。另测分 P、跨页、历史 ID 与冲突。缺少各 100 首独立人工标注的在线样本，无法外推真实命中率。 |
| 旧歌单与歌词 | 用 v1.0.0 的 JS 沙箱编译逻辑在 Node 中加载两版和回滚版，原生依赖用替身。只在本地校验历史标识、顺序及已有歌词关联。模拟测试覆盖同名歌曲、版本、纯文本、手动绑定、关闭自动取词、时间偏移、前后跳转。没有在真机写回或迁移曲库。 |
| 导入与回滚 | Node 运行导入页脚本，校验 5 个复制目标、3 个独立文件、4 个有效和 5 个无效 YouTube 输入。未做实体手机剪贴板、自动覆盖安装与卸载验证。 |
| 原生下载 | 官方下载器不校验资源版本。可选补丁仅在强 ETag、原地址、长度和偏移均可信时续传。三个补丁均通过 git apply --check，另编译并运行了抽出的 Kotlin 续传判定逻辑。未构建 APK。未在手机上验证中断重下及断网重启。 |

### 复测 4.2.0

按下方「复现」安装依赖和运行回归。可运行 `node tools/site.cjs ../dist` 和 `MUSICFREE_PAGE=../dist/index.html node --test tests/release.test.cjs` 检查独立安装包。用 `node tools/audio-info.cjs BV1Jy1UziEvn high` 预检高档。在官方 APK 中另测按原订阅升级、同曲不同音质、播放暂停与前后拖动。下载完成后重启并断网，核对开头、中段和尾声，再按 README 回滚验证。每周 Actions 各自记录平台结果，单次失败不代表所有用户均失败。

---

## 4.1.1 对照验证

[实现 f0e8e80](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/commit/f0e8e80c0e34537697614626ca04030056ff325d) · [预览包 31d2bcb](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/commit/31d2bcb36c09f7e10ae001f971ee61af13da0f64) · [GitHub 验证日志](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/actions/runs/49293614118)

使用相同公开样本、同一云网络与访客状态对照。没有访问私人歌单。以下数据无法反推其他设备、视频或日期的历史网络结果。

| 样本 | 旧版本 | 4.1.0 | 4.1.1 |
| --- | --- | --- | --- |
| B 站 BV1Jy1UziEvn | 2.0.0 以 HEAD 选源，两个节点分别返回 567 和 403。存在独立音轨时不会请求整段 MP4。 | 字节预检 206，去掉 Range 后 567。 | 低音质档请求单文件 MP4，标准档保留音频。模拟原版首请求取得 29,794,370 字节，FFmpeg 解码 AAC 634.62 秒，续传末尾 1 MiB 与全文件一致。标准音频 8,471,917 字节，时长相同。 |
| YouTube aqz-KE-bpKQ | 0.2.2 直接请求播放器，云端 403。 | 网页请求云端 403，GitHub 搜索命中后播放器要求登录。 | GitHub 搜索命中，播放器仍要求登录。未取得媒体，不能声明内播或下载成功。 |

**关键约束**　纯音频响应能通过分段探测，并不保证能下载。2.0.0 仅在没有独立音轨时使用 durl。4.1.1 主动请求单文件，并排除缺音轨、截断或多段结果。原版应用按容器头识别文件，扩展名不证明文件已去掉视频。YouTube 旧版使用访客请求，未提供登录能力。官方 App 会话与 GitHub 测试机隔离，MusicFree 的插件 Cookie 管理接口为空实现。外部播放链接只用于跳转。

**回归证据**　下载测试在 3.1.2 和 4.1.0 上均有两项失败，登录跨入口测试在 3.1.3 和 4.1.0 上也均有两项失败。4.1.1 两个安装通道通过原测试脚本和全部 33 项 Node 测试。插件包与 GitHub Raw 逐字节一致。导入页验证 4 个尺寸、5 个复制入口、3 个下载文件、3 个合法和 4 个错误的 YouTube 输入。Android 跳转补丁只验证了 git apply --check，尚未构建 APK 或完成真机测试。

## 4.1.0 基线

| 版本 | 提交 |
| --- | --- |
| 旧版 | [34ad62a](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/commit/34ad62a38650a9891be5aad8592d832994c72a5b) |
| 受测实现 | [5d807ea](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/commit/5d807eab2d2c66b42a36a3f8258128e23d2a09bc) |
| 独立预览包 | [5a0923a](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/commit/5a0923ac42d8bbbaae1ebc0953a95cb5da3f19d9) 只修改订阅名称与更新地址 |

## 4.1.0 历史结果

[GitHub Actions 运行记录](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/actions/runs/49290985056) 中 regression 通过，live 失败。云端 Linux 和 GitHub 托管 Ubuntu 都使用访客网络，未使用个人凭据。

| 项目 | 证据与局限 |
| --- | --- |
| 插件加载 | 原回归脚本通过。Node 24 测试 28 项通过，含原版歌词解析器。预览订阅与三个 JS 均返回 HTTP 200，逐字节比对一致。 |
| 搜索排序 | 每个平台 100 个中英日韩模拟查询，各有 100/100 首位命中、100/100 前三命中，重复 0/800。旧版在同一组样本也达到相同分数。另测简体输入、繁体结果。模拟数据不代表真实平台检索率；真实 100 首标注集仍未完成。 |
| B 站 | 公开样本 Big Buck Bunny（BV1Jy1UziEvn）搜索、取源通过。Range 从 0 开始时，FFmpeg 完整解码 8,471,917 字节 AAC，时长 634.62 秒。另取 524288 至 528383 字节与全文件一致。 |
| B 站官方版下载 | **失败**。用相同来源移除 Range 模拟首请求，返回 HTTP 567。实测可用节点均未给出无 Range 的完整文件。HEAD 筛选仅在有兼容节点时有效。节点选择的模拟用例通过。 |
| YouTube | 公开样本 Big Buck Bunny（aqz-KE-bpKQ）在本地云网络搜索页和播放页均返回 403。GitHub 环境搜索命中，播放页 HTTP 200，播放器 LOGIN_REQUIRED。未取得音轨，下载、跳转及授权环境未验证。 |
| 歌词 | 在线检索 Adele 的 Hello 返回同步文本。模拟同名异人、普通文本、关闭查询、旧关联、毫秒偏移通过。使用官方解析器验证了原词偏移、前后跳转及重复定位。缺少人工标注集，尚未验证 95% 匹配率和 500 毫秒中位误差。 |
| 旧歌单 | 脱离个人数据的模拟旧字段测试通过，包括数字分 P、AV、旧视频 ID、两种歌词 ID 与身份冲突。未取得用户历史歌单，不能声称全部兼容。 |
| 导入页 | 在本地 Chromium 检查了 320、390、768、1280 像素宽度无横向溢出，5 个剪贴板目标和 3 个下载文件均比对通过。 |
| Android | 没有连接设备或 Android 模拟器。尚待官方 APK 导入、订阅升级、真机播放、下载续传、断网重启、滚动高亮与回滚实测。 |

### 官方版下载限制

[音源选择](https://github.com/maotoumao/MusicFree/blob/v1.0.0/src/core/download/transfer/source.ts) 排除 HLS 和 DASH 清单。[原生下载器](https://github.com/maotoumao/MusicFree/blob/v1.0.0/android/app/src/main/java/fun/upup/musicfree/download/DownloadEngine.kt) 在首次下载时移除调用方的 Range，仅续传时自己设置。预览插件不能覆盖原生逻辑。仓库现有[可选补丁](../patches/MusicFree-v1.0.0-download.patch)通过对 v1.0.0 源码的 git apply --check，尚未编译和真机验证。测试中没有修改官方 APK。

## 复现

在仓库的 `dev/` 目录使用 Node 24，指定官方 v1.0.0 歌词解析器的本地绝对路径。未提供时跳过该项。CI 会检查解析器哈希。

```sh
node tools/sync.cjs --check
node tests/contracts.cjs
MUSICFREE_PARSER=/path/to/MusicFree/src/core/lyric/parser.ts node --test tests/*.test.cjs
```

网络测试需要 FFmpeg、FFprobe 和下列测试依赖。两个脚本分开执行。失败返回非零退出码，保持失败状态便于定位。请勿在工单中附带凭据、签名链接或私人歌单。

```sh
npm install --ignore-scripts --no-save --no-audit --no-fund axios@1.21.1 dayjs@1.11.23 he@1.2.0 crypto-js@4.2.0
node tests/youtube-online.cjs
node tests/live.cjs
```

正式发布前，在备份的曲库副本上对比升级前后歌曲顺序、数量、平台、ID、收藏与歌词绑定。两个音源各选有权限的样本，测试暂停恢复、前后拖动、重新取源、中断续传、断网重启及开头中段结尾播放，再按说明回滚并重新核对曲库。记录设备、系统、网络、日期和失败阶段。周检配置合入默认分支后才会按计划运行。
