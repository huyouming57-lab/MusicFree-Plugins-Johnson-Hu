# MusicFree Doctor 1.0.3 · 手机自检

适用于 MusicFree Android v1.0.0。作者 Johnson Hu。已有 bilibili、Youtube 和 LRCLIB 可照常使用。[五款订阅](https://johnson-hu-musicfree-plugins.edgyhorse32.chatgpt.site)已包含 Doctor。三款和四款订阅不会自动添加它，可按下面步骤单独安装。

## 安装和复制报告

1. 打开「插件管理」→「添加插件」→「从网络地址安装」，粘贴以下整行地址并启用 **Doctor**。如果手机连不上 GitHub Raw，可先下载 [MusicFreeDoctor.js](../plugins/MusicFreeDoctor.js)，再从本地安装。

```text
https://raw.githubusercontent.com/huyouming57-lab/MusicFree-Plugins-Johnson-Hu/main/plugins/MusicFreeDoctor.js
```

2. 打开搜索，输入 `check` 并提交。在「单曲」下方的来源栏左右滑动，点 **Doctor**。网络正常时通常几秒出结果，每个平台的诊断预算约 15 秒。找不到来源时检查插件是否启用。搜索 `check help` 可查看用法。
3. 在 **复制诊断报告** 这一行，点右侧 **⋯**，在信息区点 **专辑**，即可复制完整报告。每行都是文字，点播放会失败。重复测试同一命令时在 Doctor 结果页下拉刷新，核对首行时间是否更新。
4. 将报告粘贴进聊天。如果只有某一首失败，再测一次该曲的公开 ID，把两份结果一起发来。无法复制时，截图保留 Doctor 的状态和耗时，遮住无关信息。

## 选一条命令

| 想检查什么 | 在「单曲」里输入 |
|---|---|
| 三个平台的固定公开样本 | `check` |
| 只查一个平台 | `check bili`、`check yt` 或 `check lrc` |
| 首次搜索、重复搜索、首次取源、再次取源 | `check speed` |
| 指定 YouTube 视频，高音质 | `check yt aqz-KE-bpKQ high` |
| 指定 B 站视频，第 1 P，标准音质 | `check bili BV1Jy1UziEvn p1 standard` |
| 只用公开 ID 或常规视频链接 | `check aqz-KE-bpKQ` 或 `check https://www.bilibili.com/video/BV1Jy1UziEvn` |
| 模拟 YouTube 缺地址，再实测 B 站同曲匹配 | `check match` |

把示例换成出问题的公开 ID。YouTube 取网址中 `v=` 后的 11 位，遇到 `&` 即止。B 站取 BV 号，分 P 用 `p2` 等，旧歌单中的纯数字可能是分 P 编号，请用实际视频 BV 号。请先展开 b23 短链。音质放最后，低、标准、高、超高分别为 `low`、`standard`、`high`、`super`，省略时为标准。选出问题的那一档。

## 怎么读

- 报告中的时间为 UTC。B、Y、L、M 分别代表 B 站、YouTube、LRCLIB 和模拟同曲匹配。`@` 后为内置代码版本。`find` 是搜索，`again` 是重复搜索，`probe` 是取源和媒体预检，`replay` 是再次预检，`sync` 是歌词时间戳检查。斜线后为毫秒。各请求可能并行，耗时不宜相加。
- `find=OK` 表示首页找到样本。`NO_HIT` 也可能是排名变化。指定视频会直接取源，跳过搜索。`media.206.350` 表示媒体请求返回 HTTP 206，耗时 350 毫秒。
- `AUDIO` 或 `MP4` 表示纯音频或含音轨 MP4 通过预检。成功预检后可查看预计媒体大小和已知的音轨码率。纯音频能识别时另标 `MP3` 或 `M4A`。例如 `MP4/4602 29.8MB 64kbps` 表示耗时 4602 毫秒，文件约 29.8 MB，其中音轨约 64 kbps，文件可能还带画面。文件大小按 1 MB 等于 1,000,000 字节计算。数值不含应用另写的标签、封面。若此时实际下载仍失败，请附下载器原提示和音质。`PARTIAL` 只确认分段可读，`STREAM` 只确认流媒体清单。`NO_MEDIA_URL` 表示本次未取得可直接使用的媒体地址。
- `HTTP403` 表示访问被拒，单凭它无法判断拒绝来自网络还是平台。`LOGIN_REQUIRED`、`VERIFICATION_REQUIRED` 分别表示平台要求登录或真人验证。遇到这类提示请停止重试，可在官方页面确认同一视频的访问情况。Doctor 不会代为登录。`HTTP429` 是限流，`COOLDOWN` 表示仍需等待，`SKIP` 表示该步骤未请求。
- 固定视频为 Big Buck Bunny。歌词样本为 Adele 的 Hello，检查匹配和多行时间戳。某首歌词偏移时，请另外说明歌名、歌手、歌曲时长、哪一句提前或滞后多少秒。
- Doctor 内置 bilibili、Youtube 4.5.1 和 LRCLIB 3.1.1，使用独立默认设置。YouTube 原站诊断关闭跨站回退，`check match` 单独测试固定样本。它无法读取你安装的插件版本、设置、缓存或历史故障。它会联网读取元数据和部分媒体，不启动播放器、不创建下载任务，也不能证明全曲下载或真机歌词滚动成功。

## 发给我的内容

```text
请根据 Doctor 报告排查。
发生时间和网络（Wi-Fi 或移动数据）：
MusicFree 版本和出问题的插件版本：
操作（搜索、播放、下载或歌词），音质：
现象、等待秒数和原报错：
范围（全部或个别，旧歌单或新搜索，已下载能否播放）：
可选的公开视频 ID 和分 P，改过的相关开关：
粘贴 check 报告：
粘贴单曲报告或 check speed 报告：
```

报告不含原始网址、视频 ID、账号、Cookie、响应正文或歌单，不会自动上传。诊断会连接相应平台。搜索框可能留历史，其他已加载的音源也可能收到查询。请只输入公开 ID，勿输入私密链接、登录信息、签名播放地址或个人歌单备份。无需公开提交报告。

## 维护

源码入口为 [dev/tools/doctor-core.js](../dev/tools/doctor-core.js)。更新内置插件后同步修改 Doctor 版本和本文说明，从仓库根目录运行 `node dev/tools/sync.cjs` 生成独立 JS，再按[验收步骤](../.cursor/skills/verify-musicfree/features/doctor.md)检查。手机端在「插件管理」中单独更新 Doctor。
