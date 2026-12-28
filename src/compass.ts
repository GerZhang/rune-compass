// Linear Compass：横向线性罗盘。刻度按固定透视尺度沿水平方向排列，容器宽度与下方文本宽度一致。
// 刻度统一高度并上下对齐，固定指针位于罗盘水平中心、垂直朝下指向刻度；收藏轮次直接用收藏色显示刻度。
import ui from "@opencode/ui"

export const compassWidth = 316
export const compassHeight = 56
export const compassMaxVisibleRange = 10.5
export const compassMajorEvery = 5
export const compassPageStep = 5
export const compassWheelStep = 28
// 离散鼠标滚轮一格的常见上报量；Windows 一格常为 56/100/120，不能再按 28 像素累计。
export const compassWheelNotch = 120
export const compassWheelMaxBurst = 4
export const compassWheelInterval = 0.06
export const compassWheelQueueLimit = 8

const labelTop = 2
const labelWidth = 16
const labelHeight = 12
const tickTop = 16
const tickLength = 16
const needleSize = 16
const needleCenterY = 45
const tickThickness = 2
const activeThickness = 3
// 固定曲面透视角度；半径按容器宽度反算，使最大可见范围正好铺满容器宽度。
const perspectiveAngle = 0.105

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value))
}

function perspectiveRadiusForWidth(width) {
  const w = width > 0 ? width : compassWidth
  return (w / 2) / Math.sin(compassMaxVisibleRange * perspectiveAngle)
}

export function compassVisibleRangeForWidth(width) {
  const w = width > 0 ? width : compassWidth
  const radius = perspectiveRadiusForWidth(w)
  const ratio = clamp((w / 2) / radius, 0, 1)
  return Math.min(compassMaxVisibleRange, Math.asin(ratio) / perspectiveAngle)
}

// 当前宽度下局部罗盘一次可覆盖的有效轮次数量（连续滚动时可同时容纳的最多整数刻度）。
export function compassVisibleTickCapacity(width) {
  const range = compassVisibleRangeForWidth(width)
  return Math.max(1, Math.floor(range * 2) + 1)
}

// 罗盘有效刻度视觉跨度与容器等宽，供全局轨道对齐左右端点。
export function compassVisualSpan(width) {
  const w = width > 0 ? width : compassWidth
  const range = compassVisibleRangeForWidth(w)
  return Math.max(1, 2 * Math.sin(range * perspectiveAngle) * perspectiveRadiusForWidth(w))
}

export function compassTickX(offset, width = compassWidth) {
  const w = width > 0 ? width : compassWidth
  const delta = Math.sin(offset * perspectiveAngle)
  return w / 2 + delta * perspectiveRadiusForWidth(w)
}

export function compassPixelsPerTurn(width = compassWidth) {
  return perspectiveRadiusForWidth(width) * perspectiveAngle
}

export function compassIndexAtX(x, visualPosition, total, width = compassWidth) {
  if (total <= 0) return 0
  const w = width > 0 ? width : compassWidth
  const clamped = clamp((x - w / 2) / perspectiveRadiusForWidth(w), -1, 1)
  const offset = Math.asin(clamped) / perspectiveAngle
  return clamp(Math.round(visualPosition + offset), 0, total - 1)
}

export function compassTickOpacity(distance, isSelected) {
  if (isSelected) return 1
  // 短会话也使用最大淡出范围，避免本来就很少的有效刻度被过度渐隐。
  return Math.max(0.08, 0.82 - (distance / compassMaxVisibleRange) * 0.66)
}

// 把滚轮事件拆成方向为 ±1 的单步序列，剩余精确滚动量留给下一次事件。
// 非像素精度的鼠标滚轮按物理刻度换算并逐格入队，避免 Windows 一次滚动跳过两个或多个轮次。
export function compassWheelInput(event, accum = 0) {
  const dx = Number(event && event.dx) || 0
  const dy = Number(event && event.dy) || 0
  const delta = Math.abs(dx) >= Math.abs(dy) ? dx : dy
  if (!delta) return { directions: [], accum }
  const direction = delta > 0 ? -1 : 1
  if (!(event && event.precise === true)) {
    const notches = Math.max(1, Math.round(Math.abs(delta) / compassWheelNotch))
    const count = Math.min(compassWheelMaxBurst, notches)
    return { directions: Array.from({ length: count }, () => direction), accum: 0 }
  }
  const next = accum + delta
  const steps = Math.trunc(next / compassWheelStep)
  if (!steps) return { directions: [], accum: next }
  const count = Math.min(compassWheelMaxBurst, Math.abs(steps))
  return {
    directions: Array.from({ length: count }, () => direction),
    accum: next - steps * compassWheelStep,
  }
}

export function renderCompass(ctx) {
  const { rows, selectedIndex, visualPosition, state, todoBySeq, handlers, width, visibleRange } = ctx
  const total = rows.length
  const stageWidth = width > 0 ? width : compassWidth
  const range = visibleRange > 0 ? visibleRange : compassVisibleRangeForWidth(stageWidth)
  const dialChildren = []
  const firstIndex = Math.max(0, Math.floor(visualPosition - range))
  const lastIndex = Math.min(total - 1, Math.ceil(visualPosition + range))

  for (let index = firstIndex; index <= lastIndex; index++) {
    const offset = index - visualPosition
    const distance = Math.abs(offset)
    if (distance > range) continue
    const turn = rows[index]
    if (!turn) continue
    const x = compassTickX(offset, stageWidth)
    const isSelected = index === selectedIndex
    const major = turn.seq % compassMajorEvery === 0
    const tickThicknessNow = isSelected ? activeThickness : tickThickness
    const baseOpacity = compassTickOpacity(distance, isSelected)
    const opacity = turn.favorite && !isSelected ? Math.max(0.62, baseOpacity) : baseOpacity
    const fill = turn.favorite
      ? "accent"
      : todoBySeq.get(turn.seq)
        ? "accent"
        : isSelected
          ? "text-strong"
          : "text-weak"

    dialChildren.push(ui.box({
      key: turn.messageId,
      pin: { left: x - tickThicknessNow / 2, top: tickTop },
      w: tickThicknessNow,
      h: tickLength,
      radius: tickThicknessNow > 2 ? 1.5 : 1,
      fill,
      opacity,
    }))

    if (major) {
      dialChildren.push(ui.text(String(turn.seq), {
        key: `${turn.messageId}:label`,
        pin: { left: x - labelWidth / 2, top: labelTop },
        w: labelWidth,
        h: labelHeight,
        size: 9,
        lineHeight: labelHeight,
        color: isSelected ? "text-strong" : "text-weak",
        tabular: true,
        textAlign: "center",
        noWrap: true,
        opacity: isSelected ? 1 : Math.min(0.86, Math.max(0.14, baseOpacity * 0.92 + 0.06)),
      }))
    }
  }

  return ui.col({
    key: "track",
    w: stageWidth,
    h: compassHeight,
    radius: 6,
    outline: state.keyboardActive ? "accent" : undefined,
    outlineWidth: state.keyboardActive ? 1 : undefined,
  }, [
    ui.box({ key: "dial", w: stageWidth, h: compassHeight, clip: true }, dialChildren),
    ui.box({
      key: "needle",
      pin: { left: (stageWidth - needleSize) / 2, top: needleCenterY - needleSize / 2 },
      w: needleSize,
      h: needleSize,
    }, [
      ui.icon("compass-needle", { key: "icon", size: needleSize, color: "text-strong", rotate: 90 }),
    ]),
    ui.surface({
      key: "track-input",
      pin: { left: 0, top: 0 },
      w: stageWidth,
      h: compassHeight,
      role: "slider",
      focusable: true,
      label: `对话轮次，第 ${total > 0 ? selectedIndex + 1 : 0} 轮，共 ${total} 轮`,
      cursor: state.dragTrack ? "grabbing" : "ew-resize",
      onScroll: handlers.onScroll,
      onKeyDown: handlers.onKeyDown,
      onPointerDown: handlers.onPointerDown,
      onPointerMove: handlers.onPointerMove,
      onPointerUp: handlers.onPointerUp,
    }),
  ])
}
