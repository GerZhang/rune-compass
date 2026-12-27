// Popover 标题栏：显示 Compass 标识、当前轮次/总轮次，右上角按钮直接打开罗盘面板。
import ui from "@opencode/ui"
import { headerHeight } from "./layout"

export function renderPopoverHeader(ctx) {
  const { currentSeq, total, onOpenPanel } = ctx
  return ui.row({
    key: "compass-header",
    w: "full",
    h: headerHeight,
    shrink: false,
    px: 10,
    gap: 6,
    align: "center",
  }, [
    ui.icon("compass", { key: "icon", size: 15, color: "icon-base" }),
    ui.text("Compass", { key: "title", size: 13, weight: "medium", color: "text-strong", noWrap: true }),
    ui.text(`${currentSeq} / ${total}`, {
      key: "turns",
      size: 11,
      color: "text-weak",
      tabular: true,
      noWrap: true,
      ml: 1,
    }),
    ui.spacer(),
    ui.button({
      key: "compass-panel",
      text: "工作台",
      label: "打开 Compass 工作台",
      variant: "ghost",
      size: "small",
      shrink: false,
      onPress: onOpenPanel,
    }),
  ])
}
