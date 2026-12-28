# 贡献指南

感谢你愿意改进 `rune-compass`。

## 提交改动

1. 从 `main` 创建分支，分支名使用小写 kebab-case，例如 `feat/...` 或 `fix/...`。
2. 保持改动聚焦，遵循现有代码风格与文件名约定。
3. 涉及 UI 的改动请同时检查浅色与深色主题，并尽量在 Rune 中验证窄窗口与长会话场景。
4. 不要提交凭据、真实会话内容、个人绝对路径或用户数据。

## 开发检查

需要 Node.js 24 或更新版本：

```bash
npm run check
npm test
```

`src/` 中的 TypeScript 由 Rune 直接加载，不需要构建。改动 `plugin.toml` 时请同步检查 `package.json` 的版本、许可证与入口路径。

## 版本管理

Compass 使用日期版本（CalVer），以 `plugin.toml` 的 `version` 为准，`package.json` 同步该值。Rune 接口契约 `contract` 独立维护。

正式定版时按上海时间（`Asia/Shanghai`）取日期，三段依次为两位年份、月 × 100 + 日、当日序号。为兼容 npm，数字段不补前导零。例如 2026 年 12 月 27 日首版为 `26.1227.1`，2027 年 1 月 5 日首版为 `27.105.1`。

每日序号从 1 开始，同日再次定版时取已占用的最大序号加 1。日常开发不升版。原样分发已定版的产物沿用原版本；改动后重新定版须使用新版本号。

## 提交信息

提交信息遵循 [Conventional Commits](https://www.conventionalcommits.org/)，例如：

```text
feat(compass): 新增会话轮次预览
fix(dashboard): 修正折叠分组条目间距
```

## 许可

提交贡献前，请确认你有权提交相关内容，并同意按本仓库的 [MIT + No Capture License 1.1](LICENSE) 授权该贡献。
