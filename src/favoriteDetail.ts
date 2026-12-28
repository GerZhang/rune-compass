import ui from "@opencode/ui"
import { favoriteText } from "./favoriteMessages"

export function createFavoriteDetail({ messages, images, system, toast, openSource, extract }) {
  function attachment(file, index) {
    const key = `attachment-${index}`
    if (file.image) {
      const image = images.Load(file.image)
      if (images.State(image).status !== "failed") {
        return ui.image({ key, image, label: file.name, w: "full", h: 180, fit: "contain", preview: true, shrink: false })
      }
    }
    const hint = file.image || !file.available ? "附件不可用" : "请在原对话查看附件"
    return ui.text(`${file.name} · ${hint}`, { key, size: 12, color: "text-weak", wrap: true })
  }

  function body(entry) {
    const { turn } = entry
    const error = entry.error || entry.history.error
    if (error) return [
      ui.text(error, { size: 13, color: "text-weak", wrap: true }),
      ui.button({ key: "retry", text: "重新读取", icon: "refresh", size: "small", variant: "outline",
        onPress: () => messages.invalidate(entry.serverId, entry.sessionId) }),
    ]
    if (!turn) return [ui.text("正在读取原对话…", { size: 13, color: "text-weak" })]
    return [
      ...(turn.text ? [ui.markdown({ key: "user", w: "full", minW: 0, source: turn.text, selectable: true, size: 14, lineHeight: 22 })] : []),
      ...turn.files.map(attachment),
      ...(!turn.text && !turn.files.length ? [ui.text("无文字消息", { size: 13, color: "text-weak" })] : []),
      ui.divider(),
      ...turn.replies.map(reply => ui.markdown({ key: reply.id, source: reply.text, w: "full", minW: 0, selectable: true, size: 14, lineHeight: 22 })),
      ...(turn.incomplete || !turn.replies.length ? [ui.text(turn.incomplete ? "回复未完成，暂时无法提取待办。" : "该轮暂无可提取的 Agent 回复。",
        { size: 13, color: "text-weak", wrap: true })] : []),
    ]
  }

  function render(entry, remove) {
    messages.ensure(entry, true)
    const { turn, history } = entry
    const session = history.session
    const name = session?.title || "来源会话"
    const label = turn ? `${name} · #${turn.seq}` : name
    const error = entry.error || history.error
    const copy = () => {
      system.CopyText(favoriteText(turn))
      toast.Success("已复制原始对话")
    }
    return {
      tools: [
        ui.text(name, { grow: 1, minW: 0, size: 12, color: "text-weak", help: label, noWrap: true, truncate: true }),
        ...(turn ? [ui.text(`#${turn.seq}`, { size: 12, color: "text-weak", shrink: false, tabular: true })] : []),
        ui.iconButton({ key: "copy", icon: "copy", label: "复制内容", help: "复制内容", variant: "ghost", size: "small",
          disabled: !!error || !turn, onPress: copy }),
        ui.iconButton({ key: "unfavorite", icon: "bookmark", label: "取消收藏", help: "取消收藏", variant: "ghost", size: "small", color: "accent", onPress: remove }),
      ],
      body: body(entry),
      actions: [
        ui.button({ key: "extract", text: "提取待办", icon: "brain", variant: "outline", size: "small",
          disabled: !!error || !session || !turn?.replies.length || turn.incomplete || (turn.last && session.busy),
          onPress: () => extract(session, turn) }),
        ui.spacer(),
        ui.button({ key: "original", text: "原对话", icon: "arrow-up-right", variant: "primary", size: "small", onPress: () => openSource(entry) }),
      ],
    }
  }
  return { render }
}
