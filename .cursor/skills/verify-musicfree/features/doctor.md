# 手机 Doctor

## Sub-features

- 单曲搜索命令、样本自检、指定视频和分 P、速度、模拟同曲匹配。
- 准入受限时停止、响应脱敏、复制报告。

## How to get to it (user POV)

按 [手机自检说明](../../../../docs/DOCTOR.md) 单独安装 MusicFreeDoctor.js，单曲搜索 `check`，切换到 Doctor，点首行右侧「⋯」→「专辑」。核对粘贴时间和三组状态。下拉刷新检查时间更新。

## Driving it with verify-musicfree

1. 用 Node 24 运行 `node tools/verify.cjs doctor`，核对生成文件。命令行的 doctor 检查仓库环境。
2. `node --test tests/doctor.test.cjs` 检查命令解析、固定样本与报告的隐私边界。再跑 `npm test`。
3. `node tools/verify.cjs app` 应出现 MusicFree v1 sandbox preserves Doctor report in album。使用官方沙箱与搜索结果规范化代码，HTTP 由样本提供。
4. 公开样本在线检查可用 `node -e 'require("./MusicFreeDoctor.js").search("check",1,"music").then(r=>console.log(r.data[0].album))'`。只记录脱敏状态和耗时。另行记录真机操作结果。

## Gotchas

预检成功只表明本次取源和有限媒体检查通过。单独检查来源、是否跳过、是否只读了分段或清单。模拟缺地址只在固定样本上使用真实 B 站网络。遇到访问限制时停止重复请求。禁止上传用户历史、原始媒体地址或令牌。
