// 当前对话预览：垂直居中展示当前轮次，固定问题一行、回答三行。
import ui from "@opencode/ui"

const questionLineHeight = 19
const answerLineHeight = 17
const previewGap = 8

export function renderTurnPreview(ctx) {
  const { turn, favorited, onJump, onToggleFavorite } = ctx
  return ui.col({
    key: "turn-preview",
    grow: 1,
    minW: 0,
    w: "full",
    minH: 0,
    justify: "start",
    pt: 6,
    px: 12,
    clip: true,
    role: "button",
    focusable: true,
    label: `跳转到对话 #${turn.seq}`,
    onPress: onJump,
  }, [
    ui.col({ key: `preview-${turn.messageId}`, w: "full", minW: 0, gap: previewGap, enter: "fade spring:0.32:0.12" }, [
      ui.row({ key: "preview-question", w: "full", h: 20, gap: 8, align: "center", minW: 0 }, [
        ui.text(`#${turn.seq}`, {
          key: "seq",
          shrink: false,
          size: 11,
          mono: true,
          tabular: true,
          color: "text-weak",
          noWrap: true,
        }),
        ui.text(turn.userPlain || "未命名问题", {
          key: "user",
          grow: 1,
          minW: 0,
          size: 13,
          weight: "medium",
          color: "text-strong",
          lineHeight: questionLineHeight,
          wrap: true,
          maxLines: 1,
          truncate: true,
        }),
        ui.box({
          key: "favorite",
          w: 20,
          h: 18,
          shrink: false,
          radius: 4,
          center: true,
          hover: "surface-hover",
          press: "surface-press",
          role: "button",
          focusable: true,
          label: favorited ? "取消收藏对话" : "收藏对话",
          onPress: onToggleFavorite,
        }, [
          ui.icon(favorited ? "bookmark" : "bookmark-outline", {
            key: "icon",
            size: 14,
            color: favorited ? "accent" : "icon-weak",
          }),
        ]),
      ]),
      ui.text(turn.answerPlain || "暂无回答摘要", {
        key: "answer",
        w: "full",
        minW: 0,
        size: 12,
        color: "text-weak",
        lineHeight: answerLineHeight,
        wrap: true,
        maxLines: 3,
        truncate: true,
      }),
    ]),
  ])
}
