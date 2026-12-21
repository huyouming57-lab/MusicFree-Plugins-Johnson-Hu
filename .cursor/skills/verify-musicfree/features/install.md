# 安装与更新

用户可以同步订阅或只安装一个独立插件，也能在导入页打开公开视频。

## Sub-features

- `install-subscription` 核对三个订阅复制入口
- `install-standalone` 核对独立下载
- `install-watch` 清理跟踪参数并打开官方页

## How to get to it (user POV)

- 导入页复制订阅地址，到插件管理的订阅源管理添加并同步。
- 复制单个插件地址后选择从网络地址安装，或下载 JS 后本地安装。
- 粘贴视频链接或 ID 后打开官方页面。

## Driving it with verify-musicfree

Preconditions:

- 五个 JS、plugins.json、plugins-4.json、plugins-5.json 与 docs/index.html 位于同一检出版本。

- **复制和下载**　运行 `node tools/verify.cjs offline`。regression 覆盖源页，installer 在临时生成页触发 #copy、#four、#stable 和每个插件按钮。核对剪贴板目标、显示版本及五个下载文件逐字节一致。
- **打开视频**　运行 `node --test tests/release.test.cjs`。#video 输入长短链接和 ID 后 #openVideo 仅保留官方地址和单个 v 参数。无效输入必须让旧链接失效。
- **确认安装**　运行 `node tools/verify.cjs app`，五个插件均由官方沙箱装入并返回预期平台和版本。真机同步后另核对插件管理清单。

## Gotchas

生成页在临时目录。测试不部署页面，也不检查生产 CDN。缺少真机时保留 Android 安装未验证标记。
