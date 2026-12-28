# 安全策略

## 报告漏洞

如果你发现安全问题，请通过 GitHub Security Advisories 私下报告：

<https://github.com/GerZhang/rune-compass/security/advisories/new>

请勿在公开 Issue 中披露漏洞细节、真实会话内容或凭据。报告中请尽量包含：

- 受影响的版本或提交；
- 复现步骤与预期影响；
- 相关日志或截图（请先移除敏感信息）。

## 权限范围

插件声明 `server-write` 能力，仅用于：

- 读取当前 OpenCode 服务器上的会话消息以构建罗盘与收藏原文；
- 调用文本生成接口提取待办；
- 为待办创建新的讨论会话。

所有待办、偏好与收藏引用存储在 Rune 本地 Store 中。
