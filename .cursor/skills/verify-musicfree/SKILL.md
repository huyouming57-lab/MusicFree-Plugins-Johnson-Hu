---
name: verify-musicfree
description: 验证 MusicFree Android 插件的公开 JS 接口和订阅安装页。修改搜索、播放、下载、歌单兼容、歌词、响应速度或发布文件时使用，在离线回归、官方 v1.0.0 源码集成与在线测试之间选择证据。
---

# 验证 MusicFree 插件

先读 [功能地图](features/README.md)。按涉及的入口逐一验收。仓库交付的是五款插件、三种订阅清单和安装页。这里驱动它们的公开接口，Android 设备检查单独记录。

## Launch

使用 Node.js 24。从仓库根目录执行 `cd dev`，此技能和功能地图中的命令均在 `dev/` 执行。发布文件位于根目录的 `plugins/` 和 `subscriptions/`。无常驻服务、端口、账号或种子数据库。空目录检出后即可运行 `node tools/verify.cjs offline`。首次运行会创建独立的报告目录。每个进程重新装入 JS、空设置与合成样本。无须启动手机或导入备份。

若要验证官方选源和歌词滚动，先安装 FFmpeg（包括 ffprobe）、curl，执行 `npm ci --ignore-scripts --no-audit --no-fund`。依赖装好后再启动检查，不要和同一目录的测试并行安装。已备好官方源码时，将 `MUSICFREE_SRC` 指向 v1.0.0 的 src 目录。未指定时 app 模式通过 curl 获取八份文件，逐份验 SHA-256。只有校验通过才加载。

## Doctor

运行只读的 `node tools/verify.cjs doctor`。退出 0 且 identity、sync 和 contracts 都是 PASS，表示清单、独立文件与基本插件调用可用。把三个版本和摘要前缀与目标构建核对。App / live dependencies 缺失时仍可跑离线检查，扩展检查需先补齐。源码哈希和远端访问在对应模式单独验证。出现异常先重跑 doctor，禁止自动修复后冒充原版本。

## Drive

- 用 `node tools/verify.cjs offline` 检查全部离线用例、源页面、实际构建页和性能。官方解析器在此模式明确 SKIP。
- 用 `node tools/verify.cjs app` 跑上述检查、官方源码和 25 秒合成音频。要求回归零跳过，并检查 host 下两平台各四个档位、三个搜索结果、两个播放源、一次歌词拖动。
- 用 `node tools/verify.cjs bench` 单独对比固定网络延迟，按场景记录时间和请求数变化。优化前后各保留一份报告。任何增加都会触发 FAIL，先评估原因再决定是否接纳。基线变更需单独审阅。
- 按地图选择 `node tools/verify.cjs youtube`、`node tools/verify.cjs bilibili`、`node tools/verify.cjs matched`。这些命令联网且会传输完整文件。出现登录、限流或真人验证时保留受阻证据，停止重复请求。不传登录信息或个人歌单。
- 失败时根据 JSON 的 command 或下方地图的命令在本地复现。不要发布未筛选的日志。基线、升级流程和 CI 入口见 [测试说明](../../../docs/VERIFICATION.md)。

## Evidence

每次记录命令、退出码、入口 ID、版本和报告目录。保留 `artifacts/<本次目录>/report.md`、`report.json`。检查 steps、events、metrics 和 cleaned。0 表示所选范围通过，1 表示失败，2 表示外部访问受阻。某项已失败时，后续受阻不能覆盖它。未运行的范围保持未验证。

证明动作和结果。安装页需要点击与文件字节一致，搜索需要核对返回 ID，下载需要完整 GET、续传字节一致与 FFmpeg 完整解码，歌词需要前后跳转后的行号。仅有搜索成功、网页通过或 HEAD 200 不足以证明可播放。离线检查只在已有 HTTP 边界注入样本。检查离线性时，Linux 可在独立临时目录设置 TMPDIR，用 `strace -f -e trace=network -o /tmp/musicfree-$$.trace node tools/verify.cjs offline` 核对无 AF_INET/AF_INET6 连接，同时检查 git 状态和临时目录。

Node 集成以固定 Android 版本字段、Node URL 和未用库占位替代设备依赖，使用 Axios 适配器与合成音频。安装页用模拟 DOM。未启动 APK、真实浏览器、原生网络栈、播放器和系统下载队列。需要声明真机通过时，在独立测试设备或模拟器中走相应入口，留存去隐私的操作前后截图、版本、经过时间与下载文件复播结果。无设备或前置条件缺失时，列出未完成入口和原因。

## Cleanup

命令自行退出。offline 和 app 在 finally 删除各自的临时站点、上游拷贝和合成音频，检查报告 cleaned 为 true。在线媒体只在内存处理。可并排运行不同检查，各自的报告目录带随机后缀。不要同时控制同一台手机。意外中断时只停止本次 PID，并仅移除可确认属于本次的临时目录。保留 artifacts，清理后重新打开两份报告核对。禁止清空用户歌单、应用数据或按进程名批量终止。

## Helpers

唯一入口为可执行的 `./tools/verify.cjs`，上面的 `node tools/verify.cjs` 写法也适用于 Windows。内部模块在 `tools/verification/`。新增或改变用户入口时一起更新功能地图与验收证据。
