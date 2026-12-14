# MusicFree Android v1.0.0 · 预览版验证

2026-12-14 · **尚未完成正式版验收**。对应 [Issue #1](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/issues/1)。

| 版本 | 提交 |
| --- | --- |
| 旧版 | [34ad62a](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/commit/34ad62a38650a9891be5aad8592d832994c72a5b) |
| 受测实现 | [5d807ea](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/commit/5d807eab2d2c66b42a36a3f8258128e23d2a09bc) |
| 独立预览包 | [5a0923a](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/commit/5a0923ac42d8bbbaae1ebc0953a95cb5da3f19d9) 只修改订阅名称与更新地址 |

## 实际结果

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
