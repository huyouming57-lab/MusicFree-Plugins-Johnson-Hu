# MusicFree 插件 · Johnson Hu

适用于 [MusicFree Android v1.0.0](https://github.com/maotoumao/MusicFree/releases/tag/v1.0.0) · [更新记录](CHANGELOG.md) · [测试报告](TEST_REPORT.md)

## 主分支订阅 · 4.2.0 / 3.1.0

**先备份歌单。** 已有主分支订阅时，直接同步即可。新装时复制下面的地址，在「插件管理」选「添加插件」→「从网络地址安装」。也可从「订阅源管理」添加地址后同步。

```text
https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/plugins.json
```

| 单独安装 | 版本 | 本次变化 |
| --- | --- | --- |
| [bilibili](https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/bilibili.js) | 4.2.0 | 低档兼容下载，另可选高码率 MP4 和体积上限 |
| [Youtube](https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/Youtube.js) | 4.2.0 | 合并仅清单请求，区分登录、验证与同意页。公开测试机仍受限 |
| [LRCLIB](https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/LRCLIB.js) | 3.1.0 | 保持原版，支持自动取词、手动关联和时间偏移 |

[手机导入页](https://johnson-hu-musicfree-plugins.edgyhorse32.chatgpt.site) 沿用原有访问权限。无法打开时可直接使用上面的公开地址，或下载仓库中的 JS 在本地安装。平台名、原始 ID 与分 P 保持不变。其他平台仍需对应插件。

### B 站怎么选

| 想要的结果 | bilibili 插件变量 `mp4Quality` | MusicFree 下载音质 | 播放音质 |
| --- | --- | --- | --- |
| 保留原来可用的低档 | 留空或 `low` | 低 | 标准 |
| 试用更高码率，推荐 Wi-Fi | `high` | 高 | 标准 |
| 尝试平台最高可用候选 | `super` | 超高 | 标准 |
| 标准档也走兼容路径 | `standard` | 标准 | 标准播放可能包含视频 |
| 仅纯音频 | `off` | 任意，原版可能返回 567 | 任意 |

在插件管理里改变量，再到「设置」→「下载」调整全局下载音质。**改档后新建任务**，旧任务可能记住原档。标准播放默认是纯音频。官方 v1.0.0 对播放与下载调用同一接口，选中兼容档播放也可能传输视频。除 `off` 外均保留低档兼容路径。下载音质全局生效，其他平台也会受影响。

- 首选符合要求的完整纯音频候选。兼容低档沿用已验证的单文件 MP4 路径。标准、高档请求 qn 64，最高档请求 qn 80。qn 是视频清晰度参数。平台可能给出同一文件、降档或不提供完整媒体。
- 样本一由 64 kbps、29.8 MB 升至 185 kbps、87.9 MB，约 2.95 倍流量。文件可能显示为 m4a 但保留视频轨。可把 `maxMp4MB` 填为 `100`，让插件拒绝超过 100 MB 的兼容 MP4。留空不限。此设置不限制纯音频或应用自动换档。
- 插件用音轨平均码率粗分档。低于 96 kbps 为低，96 起为标准，160 起为高，256 起为超高。未知码率保守标为低，DASH 使用平台音频带宽估计。多声道的总音频码率不代表每声道质量。应用可能继续尝试其他档，插件无法在原版中弹出逐曲确认。
- 想先看体积与音轨，可在安装[测试依赖](TEST_REPORT.md#复现)后执行 `node tools/audio-info.cjs BV1Jy1UziEvn high`。支持 BV、av 和视频链接。只读元数据和有限字节，不保存歌曲。链接需要额外访问视频详情，可能受限。

### YouTube 登录与下载

公开可播放内容优先选纯音频。没有可用纯音频时可使用含声音的 MP4，将 `allowMuxed` 填为 `false` 即可关闭该回退。只有 HLS 或 DASH 清单时，原版不能下载。直链仍需经过完整请求验证。

出现登录或验证提示，打开歌曲更多菜单，复制视频 ID，粘贴到[导入页的 YouTube 入口](https://johnson-hu-musicfree-plugins.edgyhorse32.chatgpt.site/#youtube)，或在官方应用直接打开原视频。验证由 YouTube 处理。外部登录不会同步至插件或 GitHub 测试机。请勿提供账号、密码、验证码或 Cookie。**公开样本本次遇到身份验证，应用内播放和下载尚未通过在线验证。**

### 回滚与可选补丁

暂停订阅同步，备份后从[固定基线 4.1.1](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/tree/1fd883419b22fb7f28e4e8742456d891a01512d9)下载两个音源 JS，以本地安装覆盖。自动更新可能跳过低版本。LRCLIB 没有变动。检查原歌单、收藏与歌词关联后再恢复同步，同步将重新安装新版。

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
