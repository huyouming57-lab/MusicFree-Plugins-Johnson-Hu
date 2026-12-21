# MusicFree 插件测试环境

使用 MusicFree v1.0.0 官方沙箱加载五款插件，并检查 bilibili、Youtube 和 LRCLIB 的搜索、下载选源与歌词同步。测试不更新订阅，不写入手机，也不需要登录。性能对比基线为 [8b28073e](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/tree/8b28073ee61fdd9563354e2d0559e345d9145800) 的 **4.3.1 / 4.3.1 / 3.1.0**。只改测试环境无需重装插件。

## 在网页上运行

进入 [Actions → MusicFree](https://github.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/actions/workflows/musicfree.yml)，点 **Run workflow**，选择要验证的分支和范围，再点运行。默认 `standard` 检查离线回归与官方源码。打开这一次运行的 **Summary**，按任务查看结果，在 **Artifacts** 下载 Markdown 与 JSON，保留 14 天。只有仓库写入者能手动启动。

| 范围 | 能确认什么 | 网络和资源 |
|---|---|---|
| offline | 插件清单、安装页、搜索、歌单兼容、取源、下载规则、歌词和性能 | 纯 Node.js，跳过官方歌词解析器 1 项 |
| bench | 固定条件下 18 个场景的等待时间和请求次数 | 无网络 |
| app | offline 全部项目、官方 v1.0.0 插件沙箱、下载选源与歌词解析器，合成音频完整解码 | 首次准备依赖和官方源码，无平台请求 |
| youtube | 原站搜索、四档取源、音频解码、整曲与续传，关闭跨平台回退 | 公开样片，可能遇到真人验证 |
| bilibili | 搜索、四档整曲、尾段比对、纯音频开关、定位和 LRCLIB 时间戳 | 公开样片和 Adele 的 Hello，可能数百 MB |
| matched | 模拟 YouTube 缺地址，实际匹配 B 站样片并完整解码 | 仅证明替代源路径 |
| all | standard、两个原站和 matched | 建议不限流量网络 |

PR 跑 standard。主分支推送、每周检查还会独立跑两个原站。各项互不取消。平台受限也可能让整个 Actions 运行显示红色，请点开对应任务查看状态和最后阶段。

## 在本地运行

使用 Node.js 24。从仓库根目录执行 `cd dev` 后再运行本文命令。报告保存在 `dev/artifacts/`。日常只需第一组命令，不必安装 npm 依赖。

```sh
node tools/verify.cjs doctor
npm test
node tools/verify.cjs bench
```

做发布前检查时，安装 FFmpeg（含 ffprobe）和 curl，执行下列命令。若已有 [MusicFree v1.0.0](https://github.com/maotoumao/MusicFree/tree/v1.0.0) 源码，可以先把环境变量 `MUSICFREE_SRC` 设为该版本的 src 目录绝对路径。否则 app 模式自动获取八份上游文件，逐份验证 [SHA-256](../dev/tools/verification/v1.0.0.sha256)，校验失败会停止相应集成检查。

```sh
npm ci --ignore-scripts --no-audit --no-fund
node tools/verify.cjs app
```

独立在线检查分别运行 `node tools/verify.cjs youtube`、`node tools/verify.cjs bilibili`、`node tools/verify.cjs matched`。公开样片为 Blender Foundation 的 Big Buck Bunny。无需提供 Cookie、密码、歌单文件或签名地址。在线报告仅保留规定格式的阶段、状态、计时和文件统计。测试只运行可信代码，Node 网络拦截用于防止意外请求，不提供安全隔离。

## 看懂报告

每次检查结束打印独立的 `artifacts/…/report.md` 路径，同目录的 `report.json` 可供后续对比。doctor 只读。报告保存版本、JS 摘要、逐项结果和耗时。JSON 中的 steps 可定位具体失败项目，metrics 中的 trace 显示模拟请求顺序。仅本次运行生成的临时安装页、上游拷贝、音频会被清理。

| 退出码 | 含义 | 接下来查什么 |
|---|---|---|
| 0 PASS | 所选范围通过 | 检查范围和跳过项，确认本次是否覆盖了要修的问题 |
| 1 FAIL | 断言、性能、依赖、源码校验或网络检查失败 | 看失败阶段和用例名，按[功能地图](../.cursor/skills/verify-musicfree/features/README.md)复现 |
| 2 BLOCKED | 明确遇到登录、真人验证、权限或限流等访问限制 | 保留阶段，受限后未执行的检查保持未验证，不连续重试 |

搜索通过并不能确认有音源。YouTube 要分别看 resolve、audio-decode 和 download-resume-decode。B 站要看每档 compatible source 和 stock GET + tail + decode。app 的 host 行依次列出请求档位、格式、时长、字节数和实际档位。源文件只有一种码率时，选择四档会得到相同文件。

## 日后如何比较

1. 在动手前跑一次对应模式并保存报告。在独立分支修改代码，保持测试输入相同。独立文件有共享逻辑时按 [AGENTS.md](../dev/AGENTS.md) 同步，正式检查只读校验同步状态。
2. 重跑同一模式，对照耗时、请求数、失败阶段和返回质量。性能表的增减值相对 [baseline.json](../dev/tools/verification/baseline.json)。任何场景变慢或请求数增加都会报警，即使别的场景变快。计时用虚拟时钟和固定 HTTP 延迟，包含插件等待策略，不反映手机首声时间或实际网速。
3. 新 bug 先加一个能在旧代码失败的 `tests/*.test.cjs` 用例，修复后确认它通过。新用户路径同步写入[验证技能](../.cursor/skills/verify-musicfree/SKILL.md)的地图。不要提交个人样本或复制带密钥的日志。
4. 性能基线不会自动覆盖。确需更新时，从已经验收的提交重新取三个 JS 和清单，用同一套 `node tools/verification/bench.cjs` 生成 rows，记录提交 SHA、版本与文件 SHA-256。逐项审阅变化，同时保留旧版对照。升级 App 时另核对上游源码差异和哈希。

## 证据边界

集成检查在 Node 中加载原版 TypeScript，提供 Android 版本字段、Node URL 和未用库占位，在 Axios 适配器处提供固定响应。测试调用实际插件搜索、取源和歌词接口，用官方选源器处理四档，模拟原版首次无 Range 的请求和尾段续传，用 FFmpeg 解码 25 秒合成音频。安装页检查通过模拟 DOM 执行实际页面脚本。

发布前的真机验收仍需在独立测试设备完成。同步订阅后核对版本，从搜索和旧歌单各播一首未下载的歌，逐档新建下载后断网复播，再前后拖动歌词。记录设备、网络、首声耗时、下载结果和歌词行。不要删除用户已下载的文件。
