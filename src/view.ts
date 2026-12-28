import ui from "@opencode/ui"
import { sameSession, sourceOf } from "./todos"
import { favoriteKey } from "./favorites"
import { summarizeAnswer } from "./turns"
import {
  popoverWidth,
  popoverHeight,
  navTopInset,
  navGap,
  contentBottomInset,
  overviewGap,
} from "./layout"
import {
  compassWidth,
  compassHeight,
  compassMaxVisibleRange,
  compassVisibleRangeForWidth,
  compassVisibleTickCapacity,
  compassVisualSpan,
  compassPageStep,
  compassWheelInput,
  compassWheelInterval,
  compassWheelQueueLimit,
  compassPixelsPerTurn,
  compassIndexAtX,
  renderCompass,
} from "./compass"
import {
  overviewHeight,
  overviewVisualPositionAtX,
  overviewNearestFavorite,
  renderOverviewTrack,
} from "./overview"
import { renderTurnPreview } from "./preview"
import { renderPopoverHeader } from "./header"

const popoverId = "outline"
// Bump when the rendered layout changes so a hot-reloaded plugin cannot reuse a stale memo.
const uiRevision = "2026-12-28-44"
// 略欠阻尼的弹簧让每次落入刻度时有一次短促回弹，形成机械拨盘的顿挫感。
const trackSpringStiffness = 640
const trackSpringDamping = 27
const trackFrameSeconds = 1 / 60

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value))
}

function pointerRawX(event, width, fallback) {
  const x = Number(event && event.x)
  if (Number.isFinite(x)) return x
  const nx = Number(event && event.nx)
  if (Number.isFinite(nx)) return clamp(nx, 0, 0.999999) * width
  return fallback == null ? width / 2 : fallback
}

export function createView(deps) {
  const { outline, todos, sessions, popover, dashboard, timeline, changed, favorites } = deps
  const versionOfData = typeof deps.dataVersion === "function" ? deps.dataVersion : () => 0
  const popoverStates = new Map()
  let snapshotCache = { key: "", value: null }

  function popoverState(sessionId) {
    let state = popoverStates.get(sessionId)
    if (!state) {
      state = {
        currentTurnId: "",
        flashTurnId: "",
        visualPosition: null,
        visualVelocity: 0,
        animTarget: 0,
        animating: false,
        animTimer: null,
        animToken: 0,
        reduceMotion: false,
        turnIds: [],
        dragTrack: false,
        dragMoved: false,
        dragStartX: 0,
        dragStartVisual: 0,
        dragRawVisual: 0,
        dragPressedIndex: 0,
        wheelAccum: 0,
        wheelQueue: [],
        wheelTimer: null,
        wheelEndTimer: null,
        wheelToken: 0,
        keyboardActive: false,
        dragOverview: false,
        dragOverviewMoved: false,
        dragOverviewStartX: 0,
        dragOverviewPressedFavorite: -1,
        overviewLength: 0,
        visibleRange: compassMaxVisibleRange,
        visibleTickCapacity: 0,
        showOverviewTrack: false,
      }
      popoverStates.set(sessionId, state)
    }
    return state
  }

  function cancelTimer(handle) {
    if (!handle) return
    if (typeof task !== "undefined" && typeof task.cancel === "function") task.cancel(handle)
  }

  function cancelDialAnimation(state) {
    state.animToken += 1
    cancelTimer(state.animTimer)
    state.animTimer = null
    state.animating = false
  }

  function cancelWheel(state) {
    state.wheelToken += 1
    cancelTimer(state.wheelTimer)
    state.wheelTimer = null
    cancelTimer(state.wheelEndTimer)
    state.wheelEndTimer = null
    state.wheelQueue.length = 0
    state.wheelAccum = 0
  }

  function resetOverviewState(state) {
    state.dragOverview = false
    state.dragOverviewMoved = false
    state.dragOverviewStartX = 0
    state.dragOverviewPressedFavorite = -1
  }

  function resetDialState(state) {
    cancelDialAnimation(state)
    cancelWheel(state)
    state.visualPosition = null
    state.visualVelocity = 0
    state.animTarget = 0
    state.dragTrack = false
    state.dragMoved = false
    state.dragStartX = 0
    state.dragStartVisual = 0
    state.dragRawVisual = 0
    state.dragPressedIndex = 0
    resetOverviewState(state)
  }

  function queueDialFrame(state, token, tick) {
    const handle = typeof task !== "undefined" && typeof task.delay === "function"
      ? task.delay(trackFrameSeconds, tick)
      : setTimeout(tick, trackFrameSeconds * 1000)
    if (state.animToken === token) state.animTimer = handle
  }

  function runDialFrame(state, token) {
    if (state.animToken !== token) return
    state.animTimer = null
    const total = state.turnIds ? state.turnIds.length : 0
    if (total <= 0) {
      state.animating = false
      return
    }
    const pos = Number.isFinite(state.visualPosition) ? state.visualPosition : state.animTarget
    if (state.reduceMotion) {
      state.visualPosition = state.animTarget
      state.visualVelocity = 0
      state.animating = false
      changed.Fire()
      return
    }
    const dt = trackFrameSeconds
    let vel = state.visualVelocity - (trackSpringStiffness * (pos - state.animTarget) + trackSpringDamping * state.visualVelocity) * dt
    let next = pos + vel * dt
    if (next < -0.18) {
      next = -0.18
      vel = Math.abs(vel) * 0.2
    } else if (next > total - 1 + 0.18) {
      next = total - 1 + 0.18
      vel = -Math.abs(vel) * 0.2
    }
    if (Math.abs(next - state.animTarget) < 0.002 && Math.abs(vel) < 0.02) {
      state.visualPosition = state.animTarget
      state.visualVelocity = 0
      state.animating = false
      changed.Fire()
      return
    }
    state.visualPosition = next
    state.visualVelocity = vel
    changed.Fire()
    if (state.animToken === token) queueDialFrame(state, token, () => runDialFrame(state, token))
  }

  function startDialAnimation(state) {
    const total = state.turnIds ? state.turnIds.length : 0
    if (total <= 0) return
    if (state.reduceMotion) {
      cancelDialAnimation(state)
      state.visualPosition = state.animTarget
      state.visualVelocity = 0
      changed.Fire()
      return
    }
    if (state.animating) return
    state.animToken += 1
    const token = state.animToken
    state.animating = true
    queueDialFrame(state, token, () => runDialFrame(state, token))
  }

  function scheduleWheelEnd(state, total) {
    state.wheelToken += 1
    const token = state.wheelToken
    cancelTimer(state.wheelEndTimer)
    const end = () => {
      if (state.wheelToken !== token) return
      state.wheelEndTimer = null
      if (state.dragTrack || state.wheelQueue.length > 0) return
      if (total <= 0) return
      state.animTarget = Math.max(0, Math.min(total - 1, Math.round(state.animTarget)))
      startDialAnimation(state)
    }
    state.wheelEndTimer = typeof task !== "undefined" && typeof task.delay === "function"
      ? task.delay(0.16, end)
      : setTimeout(end, 160)
  }

  // 滚轮步进逐个消化：连续或合并的滚轮输入按固定间隔排成单步，而不是一次跳过多个轮次。
  function pumpWheel(sessionId, state) {
    if (state.wheelTimer) return
    if (state.dragTrack) {
      state.wheelQueue.length = 0
      return
    }
    const direction = state.wheelQueue.shift()
    if (direction == null) return
    cancelTimer(state.wheelEndTimer)
    state.wheelEndTimer = null
    const total = snapshotFor(sessionId).total
    if (total > 0) moveDialBy(sessionId, state, direction)
    if (state.wheelQueue.length > 0) {
      state.wheelToken += 1
      const token = state.wheelToken
      const next = () => {
        if (state.wheelToken !== token) return
        state.wheelTimer = null
        pumpWheel(sessionId, state)
      }
      state.wheelTimer = typeof task !== "undefined" && typeof task.delay === "function"
        ? task.delay(compassWheelInterval, next)
        : setTimeout(next, compassWheelInterval * 1000)
      return
    }
    scheduleWheelEnd(state, total)
  }

  function scheduleClear(sessionId, field, value) {
    const run = () => {
      const state = popoverStates.get(sessionId)
      if (state && state[field] === value) {
        state[field] = ""
        changed.Fire()
      }
    }
    if (typeof task !== "undefined" && typeof task.delay === "function") task.delay(1.5, run)
    else setTimeout(run, 1500)
  }

  function sessionFor(sessionId) {
    if (!sessionId) return null
    const routed = sessions.Routed()
    return sessions.Get(sessionId) || (routed && routed.id === sessionId ? routed : null)
  }

  function todosForSession(session) {
    if (!session) return []
    const current = sourceOf(session, "")
    return todos.list().filter((todo) => !todo.completed && sameSession(todo.source, current))
  }

  // 一次构建当前会话的派生快照；罗盘动画帧只重绘视图，不重复排序/合并消息。
  function snapshotFor(sessionId) {
    const session = sessionFor(sessionId)
    const dataVersion = versionOfData()
    const todoVersion = todos.version()
    const favoriteVersion = favorites ? favorites.version() : 0
    const key = `${sessionId}|${session ? session.serverId || "" : ""}|${dataVersion}|${todoVersion}|${favoriteVersion}`
    if (snapshotCache.value && snapshotCache.key === key) return snapshotCache.value

    const { questions } = outline.questionsFor(sessionId)
    const loading = typeof outline.loadingFor === "function" && outline.loadingFor(sessionId)
    const favoriteKeys = new Set(favorites ? favorites.list() : [])
    const items = []
    const favoriteIndices = []
    const indexByMessageId = new Map()
    const indexByReplyId = new Map()

    for (let i = 0; i < questions.length; i++) {
      const question = questions[i]
      const seq = i + 1
      const rawUser = question.text || question.title || ""
      const userPlain = summarizeAnswer(rawUser, 700) || question.title || ""
      const answerPlain = question.answer || ""
      const attachments = Array.isArray(question.attachments)
        ? question.attachments.filter((name) => typeof name === "string" && name.trim())
        : []
      const attachmentText = attachments.join(" · ")
      const favorite = favoriteKey(session ? session.serverId : undefined, sessionId, question.messageId)
      const item = {
        messageId: question.messageId,
        seq,
        replyIds: question.replyIds || [],
        hasError: !!question.hasError,
        userPlain,
        answerPlain,
        attachmentText,
        userLower: userPlain.toLowerCase(),
        answerLower: answerPlain.toLowerCase(),
        attachmentLower: attachments.join(" ").toLowerCase(),
        favoriteKey: favorite,
        favorite: favoriteKeys.has(favorite),
      }
      if (item.favorite) favoriteIndices.push(i)
      indexByMessageId.set(item.messageId, i)
      for (const id of item.replyIds) indexByReplyId.set(id, i)
      items.push(item)
    }

    const todoList = todosForSession(session)
    const todoBySeq = new Map()
    const todoSeqById = new Map()
    for (const todo of todoList) {
      const sourceId = todo.source.messageId
      if (!sourceId) continue
      const index = indexByMessageId.has(sourceId)
        ? indexByMessageId.get(sourceId)
        : indexByReplyId.has(sourceId)
          ? indexByReplyId.get(sourceId)
          : -1
      if (index < 0) continue
      const seq = index + 1
      todoSeqById.set(todo.id, seq)
      const prev = todoBySeq.get(seq)
      if (!prev || (prev.completed && !todo.completed)) todoBySeq.set(seq, todo)
    }

    const value = {
      key,
      session,
      sessionId,
      items,
      total: items.length,
      loading,
      indexByMessageId,
      indexByReplyId,
      favoriteIndices,
      favoriteCount: favoriteIndices.length,
      todoList,
      todoBySeq,
      todoSeqById,
      turnIds: items.map((item) => item.messageId),
    }
    snapshotCache = { key, value }
    return value
  }

  function selectedIndexFor(state, snap) {
    if (snap.total <= 0) return 0
    if (state.currentTurnId) {
      if (snap.indexByMessageId.has(state.currentTurnId)) return snap.indexByMessageId.get(state.currentTurnId)
      if (snap.indexByReplyId.has(state.currentTurnId)) return snap.indexByReplyId.get(state.currentTurnId)
    }
    return snap.total - 1
  }

  function resetPopoverState(state) {
    resetDialState(state)
    state.keyboardActive = false
    state.currentTurnId = ""
    state.flashTurnId = ""
    state.overviewLength = 0
    state.visibleRange = compassMaxVisibleRange
    state.visibleTickCapacity = 0
    state.showOverviewTrack = false
  }

  // 面板宽高固定；仅根据轮次数量决定是否显示下方全局概览轨道。
  function syncDialGeometry(state, turnCount) {
    state.overviewLength = compassVisualSpan(compassWidth)
    state.visibleRange = compassVisibleRangeForWidth(compassWidth)
    state.visibleTickCapacity = compassVisibleTickCapacity(compassWidth)
    state.showOverviewTrack = turnCount > state.visibleTickCapacity
  }

  function handleGlobalKey(sessionId, state, key) {
    if (!key) return false
    if (key === "Escape" || key === "Esc") {
      popover.Close()
      return true
    }
    return false
  }

  function toggleFavorite(item) {
    if (!favorites || !item || !item.favoriteKey) return
    favorites.toggle(item.favoriteKey)
    changed.Fire()
  }

  function jumpToTurnAndClose(sessionId, state, item) {
    if (!item) return
    state.currentTurnId = item.messageId
    timeline.ScrollToMessage(sessionId, item.messageId, { highlight: true })
    popover.Close()
    changed.Fire()
  }

  function openCompassPanel() {
    popover.Close()
    if (typeof deps.openPanel === "function") deps.openPanel()
  }

  function snapToIndex(sessionId, state, index, jump) {
    const snap = snapshotFor(sessionId)
    if (snap.total <= 0) return
    const target = clamp(index, 0, snap.total - 1)
    const item = snap.items[target]
    if (!item) return
    state.currentTurnId = item.messageId
    state.animTarget = target
    if (jump) {
      state.flashTurnId = item.messageId
      timeline.ScrollToMessage(sessionId, item.messageId, { highlight: true })
      scheduleClear(sessionId, "flashTurnId", item.messageId)
    }
    startDialAnimation(state)
    changed.Fire()
  }

  function moveDialBy(sessionId, state, delta) {
    const snap = snapshotFor(sessionId)
    if (snap.total <= 0) return
    const selectedIndex = selectedIndexFor(state, snap)
    const base = clamp(Number.isFinite(state.animTarget) ? state.animTarget : selectedIndex, 0, snap.total - 1)
    const next = clamp(base + delta, 0, snap.total - 1)
    if (next === base) {
      const dir = Math.sign(delta)
      if ((base <= 0 && dir < 0) || (base >= snap.total - 1 && dir > 0)) {
        state.animTarget = base
        state.visualVelocity += dir * 1.6
        startDialAnimation(state)
      }
      return
    }
    const item = snap.items[next]
    if (!item) return
    state.animTarget = next
    state.currentTurnId = item.messageId
    startDialAnimation(state)
    changed.Fire()
  }

  function finishDrag(sessionId, state, jump) {
    if (!state.dragTrack) return
    state.dragTrack = false
    if (!state.dragMoved) {
      snapToIndex(sessionId, state, state.dragPressedIndex, jump)
      return
    }
    const snap = snapshotFor(sessionId)
    if (snap.total <= 0) return
    const selectedIndex = selectedIndexFor(state, snap)
    const raw = Number.isFinite(state.dragRawVisual)
      ? state.dragRawVisual
      : Number.isFinite(state.visualPosition)
        ? state.visualPosition
        : selectedIndex
    const target = clamp(Math.round(raw), 0, snap.total - 1)
    const item = snap.items[target]
    if (item) state.currentTurnId = item.messageId
    state.animTarget = target
    state.visualVelocity = 0
    startDialAnimation(state)
    changed.Fire()
  }

  function dialScroll(sessionId, state, event) {
    if (state.dragTrack) return
    const input = compassWheelInput(event, state.wheelAccum)
    state.wheelAccum = input.accum
    if (!input.directions.length) return
    const room = compassWheelQueueLimit - state.wheelQueue.length
    if (room > 0) state.wheelQueue.push(...input.directions.slice(0, room))
    pumpWheel(sessionId, state)
  }

  function dialKeyDown(sessionId, state, event) {
    const key = event && event.key
    if (!key) return
    if (handleGlobalKey(sessionId, state, key)) return
    const snap = snapshotFor(sessionId)
    if (snap.total <= 0) return
    const current = clamp(selectedIndexFor(state, snap), 0, snap.total - 1)
    let next = null
    if (key === "ArrowLeft" || key === "ArrowUp") next = current - 1
    else if (key === "ArrowRight" || key === "ArrowDown") next = current + 1
    else if (key === "Home") next = 0
    else if (key === "End") next = snap.total - 1
    else if (key === "PageUp") next = current - compassPageStep
    else if (key === "PageDown") next = current + compassPageStep
    if (next == null) return
    if (!state.keyboardActive) state.keyboardActive = true
    const target = clamp(next, 0, snap.total - 1)
    if (target === current) {
      changed.Fire()
      return
    }
    snapToIndex(sessionId, state, target, false)
  }

  function dialPointerDown(sessionId, state, event) {
    if (event && typeof event.button === "string" && event.button !== "left") return
    const snap = snapshotFor(sessionId)
    if (snap.total <= 0) return
    cancelWheel(state)
    cancelDialAnimation(state)
    const selectedIndex = selectedIndexFor(state, snap)
    const visual = Number.isFinite(state.visualPosition) ? state.visualPosition : selectedIndex
    const x = pointerRawX(event, compassWidth, compassWidth / 2)
    state.keyboardActive = false
    state.dragTrack = true
    state.dragMoved = false
    state.dragStartX = x
    state.dragStartVisual = visual
    state.dragRawVisual = visual
    state.dragPressedIndex = compassIndexAtX(clamp(x, 0, compassWidth), visual, snap.total, compassWidth)
    state.animTarget = clamp(Math.round(visual), 0, snap.total - 1)
    state.visualVelocity = 0
    if (Math.abs(visual - state.animTarget) > 0.001) startDialAnimation(state)
    changed.Fire()
  }

  function dialPointerMove(sessionId, state, event) {
    if (!state.dragTrack) return
    if (typeof (event && event.buttons) === "number" && (event.buttons & 1) === 0) {
      finishDrag(sessionId, state, false)
      return
    }
    const snap = snapshotFor(sessionId)
    if (snap.total <= 0) return
    const x = pointerRawX(event, compassWidth, state.dragStartX)
    const deltaX = x - state.dragStartX
    if (Math.abs(deltaX) >= 3) state.dragMoved = true
    if (!state.dragMoved) return
    const raw = state.dragStartVisual - deltaX / compassPixelsPerTurn()
    state.dragRawVisual = raw
    // 留出少量回差，指针在刻度中点附近抖动时不会来回跳档。
    let target = state.animTarget
    if (raw > target + 0.55) target = Math.min(snap.total - 1, Math.floor(raw + 0.5))
    else if (raw < target - 0.55) target = Math.max(0, Math.ceil(raw - 0.5))
    if (target === state.animTarget) return
    state.animTarget = target
    const item = snap.items[target]
    if (item) state.currentTurnId = item.messageId
    startDialAnimation(state)
    changed.Fire()
  }

  function dialPointerUp(sessionId, state) {
    if (!state.dragTrack) return
    finishDrag(sessionId, state, true)
  }

  function applyOverviewPosition(sessionId, state, snap, position, instant) {
    if (snap.total <= 0) return
    const clamped = clamp(position, 0, snap.total - 1)
    const rounded = clamp(Math.round(clamped), 0, snap.total - 1)
    const item = snap.items[rounded]
    if (instant) {
      cancelDialAnimation(state)
      cancelWheel(state)
      state.visualPosition = rounded
      state.animTarget = rounded
      state.visualVelocity = 0
      state.animating = false
    } else {
      state.visualPosition = clamped
      state.animTarget = rounded
      state.visualVelocity = 0
    }
    if (item) state.currentTurnId = item.messageId
    changed.Fire()
  }

  function overviewPointerDown(sessionId, state, event) {
    if (event && typeof event.button === "string" && event.button !== "left") return
    const snap = snapshotFor(sessionId)
    if (snap.total <= 0) return
    cancelWheel(state)
    cancelDialAnimation(state)
    const overviewLength = state.overviewLength > 0 ? state.overviewLength : compassVisualSpan(compassWidth)
    const x = clamp(pointerRawX(event, overviewLength, overviewLength / 2), 0, overviewLength)
    state.dragOverview = true
    state.dragOverviewMoved = false
    state.dragOverviewStartX = x
    state.dragOverviewPressedFavorite = overviewNearestFavorite(x, snap.favoriteIndices, snap.total, overviewLength)
    if (state.dragOverviewPressedFavorite < 0) {
      applyOverviewPosition(sessionId, state, snap, overviewVisualPositionAtX(x, snap.total, overviewLength), true)
    } else {
      changed.Fire()
    }
  }

  function finishOverviewDrag(sessionId, state, commit) {
    if (!state.dragOverview) return
    const snap = snapshotFor(sessionId)
    state.dragOverview = false
    if (commit && !state.dragOverviewMoved && state.dragOverviewPressedFavorite >= 0 && snap.total > 0) {
      const index = clamp(state.dragOverviewPressedFavorite, 0, snap.total - 1)
      const item = snap.items[index]
      state.dragOverviewPressedFavorite = -1
      if (item) {
        cancelDialAnimation(state)
        cancelWheel(state)
        state.currentTurnId = item.messageId
        state.animTarget = index
        state.visualPosition = index
        state.visualVelocity = 0
        state.animating = false
        changed.Fire()
      }
      return
    }
    state.dragOverviewPressedFavorite = -1
    if (snap.total <= 0 || (!commit && !state.dragOverviewMoved)) {
      changed.Fire()
      return
    }
    const selectedIndex = selectedIndexFor(state, snap)
    const target = clamp(Math.round(Number.isFinite(state.visualPosition) ? state.visualPosition : selectedIndex), 0, snap.total - 1)
    const item = snap.items[target]
    if (item) state.currentTurnId = item.messageId
    state.animTarget = target
    state.visualVelocity = 0
    startDialAnimation(state)
    changed.Fire()
  }

  function overviewPointerMove(sessionId, state, event) {
    if (!state.dragOverview) return
    if (typeof (event && event.buttons) === "number" && (event.buttons & 1) === 0) {
      finishOverviewDrag(sessionId, state, false)
      return
    }
    const snap = snapshotFor(sessionId)
    if (snap.total <= 0) return
    const overviewLength = state.overviewLength > 0 ? state.overviewLength : compassVisualSpan(compassWidth)
    const x = clamp(pointerRawX(event, overviewLength, state.dragOverviewStartX), 0, overviewLength)
    if (Math.abs(x - state.dragOverviewStartX) >= 3) {
      state.dragOverviewMoved = true
      state.dragOverviewPressedFavorite = -1
    }
    if (!state.dragOverviewMoved) return
    applyOverviewPosition(sessionId, state, snap, overviewVisualPositionAtX(x, snap.total, overviewLength), false)
  }

  function overviewPointerUp(sessionId, state) {
    if (!state.dragOverview) return
    finishOverviewDrag(sessionId, state, true)
  }

  function overviewKeyDown(sessionId, state, event) {
    const key = event && event.key
    if (!key) return
    if (handleGlobalKey(sessionId, state, key)) return
    const snap = snapshotFor(sessionId)
    if (snap.total <= 0) return
    const current = clamp(selectedIndexFor(state, snap), 0, snap.total - 1)
    let next = null
    if (key === "ArrowLeft" || key === "ArrowUp") next = current - 1
    else if (key === "ArrowRight" || key === "ArrowDown") next = current + 1
    else if (key === "Home") next = 0
    else if (key === "End") next = snap.total - 1
    else if (key === "PageUp") next = current - compassPageStep
    else if (key === "PageDown") next = current + compassPageStep
    if (next == null) return
    const target = clamp(next, 0, snap.total - 1)
    if (target === current) {
      changed.Fire()
      return
    }
    snapToIndex(sessionId, state, target, false)
  }

  function wrap(view, fn) {
    return view && typeof view.Handler === "function" ? view.Handler(fn) : fn
  }

  function renderEmptyState(key, title, hint = "", iconName = "") {
    const children = []
    if (iconName) {
      children.push(ui.box({
        key: "icon-wrap",
        w: 32,
        h: 32,
        radius: 8,
        center: true,
        fill: "surface-2",
        border: "border-weak",
      }, [ui.icon(iconName, { key: "icon", size: 16, color: "icon-weak" })]))
    }
    children.push(ui.text(title, { key: "title", size: 12, color: "text-weak", textAlign: "center", wrap: true }))
    if (hint) {
      children.push(ui.text(hint, {
        key: "hint",
        size: 11,
        lineHeight: 16,
        color: "text-weak",
        textAlign: "center",
        wrap: true,
        maxW: 240,
      }))
    }
    return ui.col({ key, w: "full", grow: 1, minH: 0, center: true, gap: 6, px: 24 }, children)
  }

  function renderLoadingState(key) {
    return ui.col({ key, w: "full", grow: 1, minH: 0, center: true, gap: 8 }, [
      ui.loader({ key: "loader", size: 16 }),
      ui.text("正在加载对话…", { key: "text", size: 12, color: "text-weak" }),
    ])
  }

  function renderCompassMain(view, sessionId, state, snap, selectedIndex, visualPosition) {
    if (snap.total <= 0) {
      return snap.loading
        ? renderLoadingState("compass-loading")
        : renderEmptyState("compass-empty", "本次会话还没有对话轮次")
    }
    const rows = snap.items
    const item = rows[clamp(selectedIndex, 0, rows.length - 1)]
    const visibleRange = state.visibleRange > 0 ? state.visibleRange : compassVisibleRangeForWidth(compassWidth)
    const showOverview = !!state.showOverviewTrack
    const overviewLength = state.overviewLength > 0 ? state.overviewLength : compassVisualSpan(compassWidth)
    const overviewNode = showOverview
      ? renderOverviewTrack({
        total: snap.total,
        visualPosition,
        selectedIndex,
        favoriteIndices: snap.favoriteIndices,
        state,
        width: overviewLength,
        visibleRange,
        handlers: {
          onPointerDown: (event) => overviewPointerDown(sessionId, state, event),
          onPointerMove: (event) => overviewPointerMove(sessionId, state, event),
          onPointerUp: () => overviewPointerUp(sessionId, state),
          onKeyDown: (event) => overviewKeyDown(sessionId, state, event),
        },
      })
      : null
    const compassNode = renderCompass({
      rows,
      selectedIndex,
      visualPosition,
      state,
      todoBySeq: snap.todoBySeq,
      width: compassWidth,
      visibleRange,
      handlers: {
        onScroll: (event) => dialScroll(sessionId, state, event),
        onKeyDown: (event) => dialKeyDown(sessionId, state, event),
        onPointerDown: (event) => dialPointerDown(sessionId, state, event),
        onPointerMove: (event) => dialPointerMove(sessionId, state, event),
        onPointerUp: () => dialPointerUp(sessionId, state),
      },
    })
    const previewNode = renderTurnPreview({
      turn: item,
      favorited: !!item.favorite,
      onJump: wrap(view, () => jumpToTurnAndClose(sessionId, state, item)),
      onToggleFavorite: wrap(view, () => toggleFavorite(item)),
    })
    const navChildren = []
    if (showOverview) {
      navChildren.push(ui.box({ key: "overview-slot", w: overviewLength, h: overviewHeight, center: true }, [overviewNode]))
    }
    navChildren.push(ui.box({ key: "compass-slot", w: compassWidth, h: compassHeight }, [compassNode]))
    return ui.col({
      key: "compass-main",
      w: "full",
      grow: 1,
      minH: 0,
      pt: navTopInset,
      pb: contentBottomInset,
      gap: navGap,
      align: "center",
    }, [
      ui.col({ key: "compass-nav", w: "full", shrink: false, align: "center", gap: overviewGap }, navChildren),
      previewNode,
    ])
  }

  function renderViewContainer(view, content, reduceMotion) {
    return ui.frame({
      key: "compass-root",
      w: "full",
      grow: 1,
      minH: 0,
      direction: "col",
      focusable: true,
    }, [
      ui.col({
        key: "compass-view-compass",
        w: "full",
        grow: 1,
        minH: 0,
        enter: reduceMotion ? "none" : "fade",
      }, [content]),
    ])
  }

  function outlinePopover(view, props) {
    const sessionId = props && props.data ? props.data.sessionId : ""
    if (!sessionId) return null
    const memoVersion = `${uiRevision}:${sessionId}:${changed.Version()}:${versionOfData()}:${todos.version()}:${favorites ? favorites.version() : 0}`
    return view.Memo("compass-outline", memoVersion, () => {
      const snap = snapshotFor(sessionId)
      const state = popoverState(sessionId)
      syncDialGeometry(state, snap.total)
      const total = snap.total
      const selectedIndex = total > 0 ? selectedIndexFor(state, snap) : 0
      const reduceMotion = !!(view && view.reducedMotion)
      state.reduceMotion = reduceMotion
      let visualPosition = 0

      if (total > 0) {
        state.turnIds = snap.turnIds
        visualPosition = Number.isFinite(state.visualPosition) ? state.visualPosition : selectedIndex
        if (reduceMotion && !state.dragTrack && !state.dragOverview) {
          state.visualPosition = selectedIndex
          state.animTarget = selectedIndex
          state.visualVelocity = 0
          state.animating = false
          visualPosition = selectedIndex
        } else if (!Number.isFinite(state.visualPosition)) {
          state.visualPosition = selectedIndex
          state.animTarget = selectedIndex
          state.visualVelocity = 0
          visualPosition = selectedIndex
        }
        if (!Number.isFinite(state.animTarget)) state.animTarget = selectedIndex
        state.animTarget = clamp(state.animTarget, 0, total - 1)
        visualPosition = clamp(visualPosition, -0.18, total - 1 + 0.18)
      }

      const currentSeq = total > 0 ? selectedIndex + 1 : 0
      const headerNode = renderPopoverHeader({
        currentSeq,
        total,
        onOpenPanel: wrap(view, () => openCompassPanel()),
      })
      const content = renderCompassMain(view, sessionId, state, snap, selectedIndex, visualPosition)

      return ui.col({
        key: "compass-outline",
        w: popoverWidth,
        maxW: popoverWidth,
        h: popoverHeight,
        radius: 12,
        border: "border-weak",
        fill: "surface-1",
        shadow: "floating",
        clip: true,
      }, [
        ui.frame({
          key: "compass-keys",
          w: "full",
          grow: 1,
          minH: 0,
          direction: "col",
          keys: ["Escape"],
          onKey: wrap(view, (event) => {
            handleGlobalKey(sessionId, state, event && event.keyName)
          }),
        }, [
          headerNode,
          renderViewContainer(view, content, reduceMotion),
        ]),
      ])
    })
  }


  function header(view, props) {
    const sessionId = props && props.sessionId
    if (!sessionId || props.active === false) return null
    const compact = props.compact === true
    const summary = outline.headerSummary(sessionId)
    const todoCount = todosForSession(summary).length
    return view.Memo("compass-header", `${uiRevision}:${sessionId}:${compact}:${summary.total}:${todoCount}`, () => {
      const turnsText = `${summary.total} 轮对话`
      const todosText = `${todoCount} 个待办`
      const summaryText = `${turnsText} · ${todosText}`
      const label = `${turnsText}，${todosText}`
      const help = "打开会话速览"
      const chipKey = `compass-chip-${sessionId}`
      const toggle = () => {
        const state = popoverState(sessionId)
        resetPopoverState(state)
        popover.Toggle({
          id: popoverId,
          anchorKey: chipKey,
          triggerKey: chipKey,
          side: "bottom",
          align: "end",
          gap: 6,
          data: { sessionId },
        })
      }
      const chipChildren = [
        ui.icon("compass", { key: "icon", size: 15, color: "icon-weak" }),
      ]
      if (!compact) {
        chipChildren.push(ui.text(summaryText, {
          key: "summary",
          size: 12,
          lineHeight: 16,
          color: "text-base",
          noWrap: true,
          truncate: true,
        }))
      }
      return ui.row({ align: "center" }, [
        ui.row({
          key: chipKey,
          gap: 6,
          px: compact ? 6 : 8,
          h: 28,
          radius: 6,
          align: "center",
          hover: "surface-hover",
          press: "surface-press",
          role: "button",
          focusable: true,
          label,
          help,
          onPress: toggle,
        }, chipChildren),
      ])
    })
  }

  function panel(width) {
    return ui.col({ key: "compass-panel-root", w: "full", h: "full", minH: 0 }, [
      ui.row({ key: "panel-header", w: "full", h: 40, shrink: false, px: 12, gap: 6, align: "center" }, [
        ui.icon("compass", { key: "icon", size: 16, color: "icon-base" }),
        ui.text("Compass", { key: "title", size: 14, weight: "semibold", color: "text-strong", noWrap: true }),
      ]),
      ui.divider(),
      dashboard.render(width),
    ])
  }

  return { outlinePopover, header, panel }
}
