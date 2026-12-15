<div align="center">

# ⚡ xQcify for Codex

**把一句普通需求，扩写成 xQc 在直播间指挥 AI 干活的长篇口述。**

点一下改写，再点一下换一版。全程本地运行，发不发送由你决定。

[![下载 Windows x64](https://img.shields.io/badge/Download-Windows_x64-ffda45?style=for-the-badge&labelColor=20212a)](https://github.com/wishlessable/xQcify-for-Codex/releases/latest/download/xQcify-Windows-x64.zip)
[![版本](https://img.shields.io/github/v/release/wishlessable/xQcify-for-Codex?style=for-the-badge&color=53576a&labelColor=20212a)](https://github.com/wishlessable/xQcify-for-Codex/releases/latest)
[![MIT](https://img.shields.io/badge/License-MIT-53576a?style=for-the-badge&labelColor=20212a)](LICENSE)

</div>

![Codex 实机演示：输入优化首页速度和按钮动画的需求，点击 xQcify 扩写，再次点击从原稿生成另一版](assets/demo.gif)

<div align="center">

[下载 Windows 版](https://github.com/wishlessable/xQcify-for-Codex/releases/latest/download/xQcify-Windows-x64.zip)　·　[查看发行说明](https://github.com/wishlessable/xQcify-for-Codex/releases/latest)　·　[反馈问题](https://github.com/wishlessable/xQcify-for-Codex/issues)

</div>

## 一句话进去，一场直播出来

写下「帮我优化首页加载速度」，它可能这样吐槽：

> 我点一下，等，等，等，开始怀疑刚才是不是没点上。好，我再点一下，两个一起出来了。兄弟，这个时间差能把人整疯。

写到「不要改动现有接口」，它还会把限制拎出来再强调一遍：

> 重点是「不要改动现有接口」。里头厨师怎么颠锅我不管，外面点菜的人可还拿着原来那份菜单啊。

本地引擎从原稿中识别动作、对象、数字和限制，结合 **23 组中文场景** 生成不同的口语表达。无需模型、API Key 或联网。支持基础英文改写。

## 快速开始

1. **解压** [Windows x64 压缩包](https://github.com/wishlessable/xQcify-for-Codex/releases/latest/download/xQcify-Windows-x64.zip) 到固定目录，双击 `xQcify.exe`。
2. **写下需求**，回到 Codex 桌面版，在输入框里写一段普通文本。
3. **点 ⚡ xQcify**，在原输入框里预览结果。满意后自己发送。

| 想做什么 | 怎么操作 |
| --- | --- |
| 换个说法 | 再点一次按钮，程序会从原稿重新生成。手动编辑后以新文本为原稿 |
| 用键盘改写 | 输入框内按 <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>X</kbd>。冲突时改用 <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>F9</kbd> |
| 撤销改写 | 使用编辑器的 <kbd>Ctrl</kbd> + <kbd>Z</kbd> |
| 退出 | 右键系统托盘中的 xQcify 图标 |

> [!NOTE]
> 适用于 64 位 Windows、.NET Framework 4.8 和 Windows 商店版 Codex。可执行文件未签名，也可自行编译。规则可能误解原意，发送前请检查内容。更长的提示词会增加发送后的输入用量。

## 使用与开发

<details>
<summary><strong>隐私、输入限制与常见问题</strong></summary>

- **草稿存在哪里？** 最近的原稿和改写结果只保存在进程内存中，退出时清空。`%LOCALAPPDATA%\xQcify\tier.status` 记录最近运行状态和窗口位置等诊断信息。
- **能改写代码吗？** 仅建议用于 6000 个 UTF-16 代码单元以内的普通文本。换行和制表符会转为空格。避免使用代码块、富文本或附件引用。
- **按钮没出现？** 切回 Codex，放宽窗口并点击输入框。程序通过 Windows UI Automation 定位 ProseMirror 编辑器，使用独立悬浮窗口，不修改 Codex 安装文件。应用升级可能影响定位。
- **快捷键被占用？** 悬停按钮查看当前快捷键。两个组合键都不可用时仍能点击按钮。
- **提示检查草稿？** 程序核对窗口、焦点与草稿后，用 Ctrl+A 和 Unicode 键盘事件写回。先结束输入法组词，操作中请勿切换窗口。长文本写入时校验可能早于界面更新，请先查看最终草稿。

</details>

<details>
<summary><strong>让按钮跟随 Codex 自动启动和关闭</strong></summary>

在解压目录打开 PowerShell，执行 `.\follow.ps1`。脚本会在当前用户的启动文件夹创建 `xQcify Follow.lnk` 并启动监听程序。每 2 秒检测一次 Codex 主窗口，连续两次未找到就通知按钮程序退出。最小化保留。监听程序保持运行以便下次打开 Codex 时再次启动。

停用时在同一目录执行 `.\follow.ps1 -Disable`，或在 Win+R 输入 `shell:startup`，删除 `xQcify Follow.lnk`。然后从托盘退出按钮程序即可卸载。

</details>

<details>
<summary><strong>从源码构建、测试和排查问题</strong></summary>

在单独的源码目录打开 PowerShell，依次运行 `.\build.ps1` 和 `.\test.ps1`。独立目录可以避免覆盖正在运行的程序。构建使用 .NET Framework 自带的编译器，不需要 NuGet、Python 或独立的 .NET SDK。

`App.cs` 负责按钮和快捷键，`Follow.cs` 管理自动跟随。`FullRewrite.cs` 和 `Scenes.cs` 负责扩写。`VoiceData.cs` 随源码提供，只有重新导入语料时才需要本机的 xQc Vibe Coding Skill。

运行 `Start-Process .\xQcify.exe -ArgumentList probe -Wait` 后查看 `probe.txt`，可检查工具栏位置和编辑器。快捷键探测应在退出原实例后运行，88 代表 X，120 代表 F9。此检测不写入输入框。

</details>

---

[MIT License](LICENSE) · 这是独立的社区趣味项目，未获 xQc 或 OpenAI 官方背书。示例为程序生成的风格化文本。
