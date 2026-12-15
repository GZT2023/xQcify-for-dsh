# ⚡ xQcify for Codex

**给 Windows 版 Codex 加一个按钮，把普通需求扩写成 xQc 风格的即兴口述。**

A local, one-click prompt rewriter for the Windows Codex desktop app. Chinese-first, with basic English support.

[下载 Windows x64 版](https://github.com/wishlessable/xQcify-for-Codex/releases/latest) · [反馈问题](https://github.com/wishlessable/xQcify-for-Codex/issues) · [MIT License](LICENSE)

**输入**　打开仓库后装备栏消失了，先别改代码。

**一次实际扩写**

> Okay, look，来，咱们就说这件事，打开仓库后装备栏消失了，先别改代码。我跟你演一遍啊，第一步，打开仓库。第二步？没有第二步了，装备栏消失了。Chat，我这操作有这么大威力吗？听清楚啊，「先别改代码」。现在你是坐在解说席上跟我看回放的，别一激动自己冲下场了。Lock in.

## 快速开始

下载并解压 `xQcify-Windows-x64.zip` 到固定目录。需要 64 位 Windows、.NET Framework 4.8 和 Windows 商店版 Codex 桌面应用。可执行文件未签名，也可以从源码构建。

双击 xQcify.exe 启动。Codex 在前台且工具栏空位足够时会显示 ⚡ xQcify。点击按钮任意位置即可扩写。输入框获得焦点后优先注册 Ctrl+Shift+X，被占用时自动尝试 Ctrl+Shift+F9。鼠标悬停可查看可用快捷键。两者均不可用时仍能点击按钮。再次点击从最近的原稿重新生成。手动编辑后将按新文本处理。原稿和最近的结果只保存在进程内存中。托盘图标右键可退出。

本地引擎固定使用长篇口述风格，按原稿里的动作、对象、数字和限制生成场景吐槽。Scenes.cs 收录 23 组中文场景，另有触发动作与故障、替换前后值等规则。没有匹配时会使用较通用的口述。新增口语不带括号，原稿自带的括号照常保留。尽量保留原文，换行和制表符会转为空格。不会自动发送，发出前请核对语义和限制。扩写阶段不调用模型，发送后较长的正文会增加输入用量。

语料来自 xQc Vibe Coding 和本地编写的插话模板。更新 Skill 后可以运行 python import_voice.py 再编译。日常使用不需要 Python。

只处理 6000 个 UTF-16 代码单元以内的普通文本。请勿用于富文本、附件引用或代码块。输出通过 Ctrl+A 和 Unicode 键盘事件写回，改写时请勿切换输入框。Tests.cs 可与 FullRewrite.cs、Scenes.cs、VoiceData.cs 一起编译为控制台程序测试性能。

使用 Windows UI Automation 定位 ProseMirror 编辑器，独立悬浮窗口不会修改 Codex 安装文件。应用更新可能影响定位。`%LOCALAPPDATA%\xQcify\tier.status` 只记录最近运行状态和窗口位置等诊断信息。

## 自动跟随（可选）

在解压目录打开 PowerShell，执行 `.\follow.ps1`。脚本会在当前用户的启动文件夹创建 `xQcify Follow.lnk` 并启动监听程序。每 2 秒检测一次 Codex 主窗口，连续两次未找到就通知按钮程序退出。最小化保留。监听程序保持运行以便下次打开 Codex 时再次启动。

停用时在同一目录执行 `.\follow.ps1 -Disable`，或在 Win+R 输入 `shell:startup`，删除 `xQcify Follow.lnk`。然后从托盘退出按钮程序即可卸载。

## 构建和测试

在单独的源码目录打开 PowerShell，依次运行 `.\build.ps1` 和 `.\test.ps1`。独立目录可以避免覆盖正在运行的程序。构建使用 .NET Framework 自带的编译器，不需要 NuGet、Python 或独立的 .NET SDK。

`App.cs` 负责按钮和快捷键，`Follow.cs` 管理自动跟随。`FullRewrite.cs` 和 `Scenes.cs` 负责扩写。`VoiceData.cs` 随源码提供，只有重新导入语料时才需要本机的 xQc Vibe Coding Skill。

运行 `Start-Process .\xQcify.exe -ArgumentList probe -Wait` 后查看 `probe.txt`，可检查工具栏位置和编辑器。快捷键探测应在退出原实例后运行，88 代表 X，120 代表 F9。此检测不写入输入框。

这是独立的社区趣味项目，未获 xQc 或 OpenAI 官方背书。示例为程序生成的风格化文本。
