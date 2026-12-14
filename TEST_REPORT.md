# MusicFree Android v1.0.0 · 预览版验证

2026-12-14 · **尚未完成正式版验收**。对应 [Issue #1](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/issues/1)。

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

[音源选择](https://github.com/maotoumao/MusicFree/blob/v1.0.0/src/core/download/transfer/source.ts) 排除 HLS 和 DASH 清单。[原生下载器](https://github.com/maotoumao/MusicFree/blob/v1.0.0/android/app/src/main/java/fun/upup/musicfree/download/DownloadEngine.kt) 在首次下载时移除调用方的 Range，仅续传时自己设置。预览插件不能覆盖原生逻辑。仓库现有[可选补丁](MusicFree-v1.0.0-download.patch)通过对 v1.0.0 源码的 git apply --check，尚未编译和真机验证。测试中没有修改官方 APK。

## 复现

在仓库根目录使用 Node 24，指定官方 v1.0.0 歌词解析器的本地绝对路径。未提供时跳过该项。CI 会检查解析器哈希。

```sh
node tools/sync.cjs --check
node test.cjs
MUSICFREE_PARSER=/path/to/MusicFree/src/core/lyric/parser.ts node --test youtube-player.test.cjs youtube-retry.test.cjs tests/*.test.cjs
```

网络测试需要 FFmpeg、FFprobe 和下列测试依赖。两个脚本分开执行。失败返回非零退出码，保持失败状态便于定位。请勿在工单中附带凭据、签名链接或私人歌单。

```sh
npm install --ignore-scripts --no-save --no-audit --no-fund axios@1.21.1 dayjs@1.11.23 he@1.2.0 crypto-js@4.2.0
node youtube-online.cjs
node tests/live.cjs
```

正式发布前，在备份的曲库副本上对比升级前后歌曲顺序、数量、平台、ID、收藏与歌词绑定。两个音源各选有权限的样本，测试暂停恢复、前后拖动、重新取源、中断续传、断网重启及开头中段结尾播放，再按说明回滚并重新核对曲库。记录设备、系统、网络、日期和失败阶段。周检配置合入默认分支后才会按计划运行。
