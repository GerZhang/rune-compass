# Compass · 会话罗盘

**简体中文** · [English](README.en.md)

Compass 是一款 OpenCode Rune 桌面插件。沿着罗盘刻度回看长对话，收藏关键问答，把 AI 回复中的行动项整理成项目待办。

![会话罗盘停在第 35 轮，预览数据库迁移的回退方案](docs/compass.png)

*会话罗盘示意图，使用模拟数据。*

## 安装

需要支持 [GUI 插件契约 1.22](https://opencode.ai/docs/build/plugins/gui) 的 OpenCode Rune。桌面端直接加载源码，无需构建。

将仓库克隆到 OpenCode 的插件目录。以 macOS 默认配置为例：

```sh
git clone https://github.com/GerZhang/rune-compass.git "$HOME/.config/opencode/plugins/rune-compass"
```

在 **设置 → 扩展 → 插件** 中启用 `compass`。打开已有会话，点击顶部显示对话轮数和待办数的入口。

## 从一段讨论开始

你和 AI 讨论了好几种数据库迁移方案。几十轮之后，你想找回当时约定的回退条件，顺手把演练加进待办。

1. **找到那轮对话。** 拖动罗盘上方的全局轨道，定位到大致范围。沿刻度浏览问答预览，点击预览即可跳回原文。
2. **收藏方案。** 点击预览右侧的书签，或右键点击 AI 回复，选择 **收藏对话**。罗盘会高亮收藏过的轮次。
3. **提取待办。** 右键点击包含执行计划的 AI 回复，选择 **提取待办**。模型会参考此前的讨论，从选中的回复里提取任务。
4. **跟进任务。** 点击罗盘右上角的 **工作台**，按项目浏览或搜索收藏和待办。你可以编辑任务、标记完成，也可以从待办新建会话，单独讨论回退演练。

在插件设置中可以自定义提取提示词。用 `{{message}}` 指定目标回复的插入位置；省略时，Compass 会把回复追加到提示词末尾。

## 权限与数据

Compass 申请 `server-write` 权限，用于通过 OpenCode 提取待办和创建讨论会话。提取待办时，目标回复及相关上下文会交给配置的模型处理。使用远程模型时，这些内容可能发送给模型服务商。

待办、偏好和收藏引用保存在 Rune 本地。收藏只记录消息位置和收藏时间，查看或搜索时再读取原文。删除原会话后，收藏可能无法显示对应内容。

## 反馈与贡献

欢迎通过 [GitHub Issues](https://github.com/GerZhang/rune-compass/issues) 提交建议或报告问题。请先移除截图和日志中的私密对话、凭据及本地路径。

开发检查需要 Node.js 24 或更新版本。在仓库根目录运行 `npm run check` 和 `npm test`。提交改动前请阅读[贡献指南](CONTRIBUTING.md)。

## 许可证

Copyright © 2026 GerZhang。本项目采用 [MIT + No Capture License 1.1](LICENSE)（MITNC-1.1）。源码公开，符合条款的使用者可修改、分发和商用。排除范围和再分发要求见许可证全文。
