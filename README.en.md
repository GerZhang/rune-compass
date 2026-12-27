# Compass for OpenCode Rune

[简体中文](README.md) · **English**

Compass is a desktop plugin for OpenCode Rune. Scan a long conversation one turn at a time, bookmark key answers, and turn action items from AI replies into project tasks.

![Compass at turn 35 of 72, previewing a database migration rollback plan](docs/compass.png)

*Illustration of the conversation dial with sample data.*

## Install

Use a version of OpenCode Rune that supports [GUI plugin contract 1.22](https://opencode.ai/docs/build/plugins/gui). The desktop app loads the source directly. No build step is required.

Clone the repository into your OpenCode plugins directory. For example, with the default configuration on macOS:

```sh
git clone https://github.com/GerZhang/rune-compass.git "$HOME/.config/opencode/plugins/rune-compass"
```

Enable `compass` under **Settings → Extensions → Plugins**. Open an existing session and click the turn and task counts in the header.

## Try it in a conversation

You discussed a few database migration plans with your AI assistant. Dozens of turns later, you want to find the rollback criteria you agreed on and add a rehearsal to your task list.

1. **Find the discussion.** Drag the overview above the dial to narrow down the range. Browse the ticks to preview each exchange, then click the preview to jump to the original message.
2. **Bookmark the plan.** Click the bookmark in the preview or right-click the AI reply and choose **收藏对话** (Bookmark conversation). The dial highlights bookmarked turns.
3. **Extract tasks.** Right-click the reply containing the plan and choose **提取待办** (Extract tasks). The model uses earlier messages as context and extracts tasks from the selected reply.
4. **Follow up.** Click **工作台** (Workspace) in the top right of the dial to browse or search bookmarks and tasks by project. Edit a task, mark it complete, or start a separate session to plan the rollback rehearsal.

Customize the extraction prompt in the plugin settings. Use `{{message}}` to position the selected reply in your prompt. If you omit it, Compass appends the reply to the end.

## Permissions and data

Compass requests `server-write` to extract tasks and create discussion sessions through OpenCode. Task extraction sends the selected reply and relevant context to your configured model. If you use a remote model, its provider may receive this content.

Rune stores tasks, preferences, and bookmark references locally. Each bookmark saves only a message reference and a timestamp. Compass retrieves the original text when you view or search bookmarks. Deleting the original session may make the text unavailable.

## Feedback and contributions

Share ideas or report bugs via [GitHub Issues](https://github.com/GerZhang/rune-compass/issues). Remove private conversations, credentials, and local paths from screenshots and logs first.

Development checks require Node.js 24 or later. Run `npm run check` and `npm test` from the repository root. See the [contribution guide](CONTRIBUTING.md) before submitting changes.

## License

Copyright © 2026 GerZhang. Compass is available under the [MIT + No Capture License 1.1](LICENSE) (MITNC-1.1). This source-available license permits modification, redistribution, and commercial use subject to its terms. See the full license for exclusions and redistribution requirements.
