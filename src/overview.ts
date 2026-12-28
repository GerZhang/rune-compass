// Overview Track：横向罗盘下方的全局会话轨道，仅在局部罗盘无法覆盖全部轮次时显示。
// 轨道把真实轮次范围线性映射到与罗盘刻度对齐的视觉跨度；默认轻量，悬浮、聚焦或拖动时展开完整轨道与可视范围。
import ui from "@opencode/ui"

export const overviewHeight = 14
export const overviewInset = 0
export const overviewFavoriteSize = 3.5
export const overviewFavoriteHit = 6
export const overviewMinViewportLength = 8

const railThickness = 1
const viewportThickness = 6
const indicatorWidth = 2
const indicatorHeight = 6
const minMarkerGap = 5
const railRestOpacity = 0.08
const railActiveOpacity = 0.26
const viewportOpacity = 0.24
const revealTransition = 0.13

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value))
}

export function overviewFraction(index, total) {
  if (!(total > 0)) return 0
  if (total <= 1) return 0.5
  return clamp(index, 0, total - 1) / (total - 1)
}

export function overviewX(fraction, width) {
  const span = Math.max(1, width - overviewInset * 2)
  return overviewInset + clamp(fraction, 0, 1) * span
}

export function overviewFractionAtX(x, width) {
  const span = Math.max(1, width - overviewInset * 2)
  return clamp((x - overviewInset) / span, 0, 1)
}

export function overviewVisualPositionAtX(x, total, width) {
  if (!(total > 1)) return 0
  return overviewFractionAtX(x, width) * (total - 1)
}

export function overviewIndexAtX(x, total, width) {
  if (!(total > 0)) return -1
  return clamp(Math.round(overviewVisualPositionAtX(x, total, width)), 0, total - 1)
}

export function overviewNearestFavorite(x, favoriteIndices, total, width, threshold = overviewFavoriteHit) {
  if (!favoriteIndices || favoriteIndices.length === 0 || !(total > 0)) return -1
  let best = -1
  let bestDistance = threshold + 0.0001
  for (const index of favoriteIndices) {
    const markerX = overviewX(overviewFraction(index, total), width)
    const distance = Math.abs(markerX - x)
    if (distance < bestDistance) {
      bestDistance = distance
      best = index
    }
  }
  return best
}

export function overviewViewportRect(visualPosition, visibleRange, total, width) {
  if (!(total > 0)) return null
  const railSpan = Math.max(1, width - overviewInset * 2)
  if (total <= 1) return { left: overviewInset, width: railSpan }
  const center = overviewFraction(visualPosition, total)
  const start = clamp(overviewFraction(Math.min(total - 1, Math.max(0, visualPosition - visibleRange)), total), 0, 1)
  const end = clamp(overviewFraction(Math.min(total - 1, Math.max(0, visualPosition + visibleRange)), total), 0, 1)
  let left = overviewX(Math.min(start, end), width)
  let right = overviewX(Math.max(start, end), width)
  let viewportWidth = right - left
  if (viewportWidth < overviewMinViewportLength) {
    const centerX = overviewX(center, width)
    left = clamp(centerX - overviewMinViewportLength / 2, overviewInset, width - overviewInset - overviewMinViewportLength)
    viewportWidth = Math.min(overviewMinViewportLength, railSpan)
  }
  return { left, width: Math.max(1, viewportWidth) }
}

// 把相邻过近的收藏合并成单个节点，避免大量收藏时产生视觉噪声。
export function overviewFavoriteMarkers(favoriteIndices, total, width) {
  if (!favoriteIndices || favoriteIndices.length === 0 || !(total > 0)) return []
  let ordered = favoriteIndices
  let sorted = true
  for (let i = 1; i < favoriteIndices.length; i++) {
    if (favoriteIndices[i] < favoriteIndices[i - 1]) {
      sorted = false
      break
    }
  }
  if (!sorted) ordered = favoriteIndices.slice().sort((a, b) => a - b)

  const markers = []
  for (const index of ordered) {
    const x = overviewX(overviewFraction(index, total), width)
    const last = markers[markers.length - 1]
    if (last && x - last.anchor < minMarkerGap) {
      last.favorites.push(index)
    } else {
      markers.push({ x, anchor: x, favorites: [index] })
    }
  }
  return markers.map((marker) => ({ x: marker.x, favorites: marker.favorites }))
}

export function renderOverviewTrack(ctx) {
  const { total, visualPosition, selectedIndex, favoriteIndices, state, width, visibleRange, handlers } = ctx
  if (!(total > 0)) {
    return ui.box({ key: "overview-track-empty", w: width || 1, h: overviewHeight })
  }
  const dragging = !!state.dragOverview
  const centerY = overviewHeight / 2
  const children = []
  const railLeft = overviewInset
  const railWidth = Math.max(1, width - overviewInset * 2)
  const railCommon = {
    pin: { left: railLeft, top: centerY - railThickness / 2 },
    w: railWidth,
    h: railThickness,
    radius: 0.5,
    fill: "text-strong",
  }

  // 默认只保留极低对比度的底线；交互时叠加一条更清晰的轨道并淡入。
  children.push(ui.box({ ...railCommon, key: "rail", opacity: railRestOpacity }))
  children.push(ui.box({
    ...railCommon,
    key: "rail-active",
    opacity: railActiveOpacity,
    ...(dragging ? {} : { revealOnHover: true }),
  }))

  const viewport = overviewViewportRect(visualPosition, visibleRange, total, width)
  if (viewport) {
    children.push(ui.box({
      key: "viewport",
      pin: { left: viewport.left, top: centerY - viewportThickness / 2 },
      w: viewport.width,
      h: viewportThickness,
      radius: viewportThickness / 2,
      fill: "text-weak",
      opacity: viewportOpacity,
      ...(dragging ? {} : { revealOnHover: true }),
    }))
  }

  const markers = overviewFavoriteMarkers(favoriteIndices, total, width)
  for (let i = 0; i < markers.length; i++) {
    const marker = markers[i]
    const firstFavorite = marker.favorites[0] == null ? i : marker.favorites[0]
    children.push(ui.box({
      key: `favorite-${firstFavorite}-${i}`,
      pin: {
        left: marker.x - overviewFavoriteSize / 2,
        top: centerY - overviewFavoriteSize / 2,
      },
      w: overviewFavoriteSize,
      h: overviewFavoriteSize,
      radius: overviewFavoriteSize / 2,
      fill: "accent",
      opacity: 0.9,
    }))
  }

  const currentX = overviewX(overviewFraction(visualPosition, total), width)
  children.push(ui.box({
    key: "current",
    pin: {
      left: currentX - indicatorWidth / 2,
      top: centerY - indicatorHeight / 2,
    },
    w: indicatorWidth,
    h: indicatorHeight,
    radius: 1,
    fill: "text-strong",
    opacity: 0.9,
  }))

  children.push(ui.surface({
    key: "overview-input",
    pin: { left: 0, top: 0 },
    w: width,
    h: overviewHeight,
    role: "slider",
    focusable: true,
    label: `会话全局位置，第 ${selectedIndex + 1} 轮，共 ${total} 轮`,
    cursor: state.dragOverview ? "grabbing" : "pointer",
    onPointerDown: handlers.onPointerDown,
    onPointerMove: handlers.onPointerMove,
    onPointerUp: handlers.onPointerUp,
    onKeyDown: handlers.onKeyDown,
  }))

  return ui.box({
    key: "overview-track",
    w: width,
    h: overviewHeight,
    hoverGroup: true,
    hoverTransition: revealTransition,
  }, children)
}
