# 四档下载与续传

用户从歌曲菜单新建下载并可在断网后复播。

## Sub-features

- `download-quality` 低、标准、高、超高
- `download-resume` 完整性与尾段一致
- `download-audio` 纯音频开关

## How to get to it (user POV)

- 设置 → 下载 → 下载音质，逐档选定后从歌曲菜单新建任务。
- 用默认设置和 `saveSpace=false` 分别新建任务，比较同曲同档大小与音频码率。再关闭视频回退测试。
- 在已下载列表复播并拖动进度。

## Driving it with verify-musicfree

Preconditions:

- app 模式使用本地生成的 25 秒 AAC 和 2 秒 MP3、M4A。在线模式需要足够流量。

- **选择四档**　运行 `node tools/verify.cjs app`。核对 host 的 bilibili 和 Youtube 各有 low、standard、high、super 四行，所选档位首次就有源，实际档位单列。
- **下载和续传**　运行 `node tools/verify.cjs bilibili` 和 `node tools/verify.cjs youtube`。首次不带 Range，核对 200、长度、尾段 206 和字节、全程解码。检查每档 stock GET 或 download-resume-decode。
- **格式顺序**　执行 `node --test tests/audio-format.test.cjs`。核对原生 MP3 即使较大也优先、地址失效后选择纯音频 M4A、同格式按音质排序。app 模式还需核对官方选源和两个格式的完整解码。
- **纯音频**　执行 `node --test tests/download.test.cjs tests/youtube-download.test.cjs`。核对回退开关和低档可用性。B 站在线报告还须有 full audio with Range、seek bytes。

## Gotchas

文件名以 m4a 结尾也可能含画面。用 ffprobe 检查音轨、视频轨、时长和大小，禁止仅按后缀判定格式。目标档位可能高于实际码率。流媒体片段不足以证明完整下载。系统排队、文件落盘与断网复播需要独立设备，已存在任务不会自动采用新设置。
