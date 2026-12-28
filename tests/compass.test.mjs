import assert from "node:assert/strict"
import { registerHooks } from "node:module"
import test from "node:test"

// 用普通节点表示 Rune 的原生控件，运行实际的罗盘渲染与滚轮处理逻辑。
registerHooks({ resolve(path, context, next) {
  if (path === "@opencode/ui") {
    const source = `const node = (type) => (props, children) => ({ type, props: props || {}, children: children || [] })
      export default {
        box: node("box"), col: node("col"), row: node("row"), frame: node("frame"),
        surface: node("surface"), loader: node("loader"), button: node("button"),
        spacer: () => ({ type: "spacer", props: {}, children: [] }),
        text: (value, props) => ({ type: "text", value, props: props || {}, children: [] }),
        icon: (name, props) => ({ type: "icon", name, props: props || {}, children: [] }),
        divider: () => ({ type: "divider", props: {}, children: [] }),
      }`
    return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(source)}` }
  }
  return next(path.startsWith("./") && !path.endsWith(".ts") ? `${path}.ts` : path, context)
} })

const compass = await import("../src/compass.ts")
const { createView } = await import("../src/view.ts")

test("离散滚轮按单格拆分，精确滚动按像素累计", () => {
  // Windows 一格滚轮常上报 56/100/120，必须只走一轮。
  for (const dy of [56, 100, 120, -56, -100, -120]) {
    const input = compass.compassWheelInput({ dy, precise: false }, 0)
    assert.deepEqual(input.directions, [dy > 0 ? -1 : 1])
    assert.equal(input.accum, 0)
  }
  assert.deepEqual(compass.compassWheelInput({ dy: 240, precise: false }, 0).directions, [-1, -1])
  assert.deepEqual(compass.compassWheelInput({ dx: 240, dy: 0, precise: false }, 0).directions, [-1, -1])
  assert.deepEqual(compass.compassWheelInput({ dy: 2000, precise: false }, 0).directions, [-1, -1, -1, -1])

  let accum = 0
  for (let i = 0; i < 2; i++) {
    const input = compass.compassWheelInput({ dy: 10, precise: true }, accum)
    accum = input.accum
    assert.deepEqual(input.directions, [])
  }
  const third = compass.compassWheelInput({ dy: 10, precise: true }, accum)
  assert.deepEqual(third.directions, [-1])
  assert.equal(third.accum, 2)
  const back = compass.compassWheelInput({ dy: -30, precise: true }, 0)
  assert.deepEqual(back.directions, [1])
  assert.equal(back.accum, -2)
})

function setupView(total) {
  let now = 0
  let seq = 0
  const timers = new Map()
  globalThis.task = {
    delay(seconds, fn) {
      const handle = { id: ++seq }
      timers.set(handle, { at: now + seconds * 1000, fn, order: seq })
      return handle
    },
    cancel(handle) {
      if (handle) timers.delete(handle)
    },
  }
  function advance(ms) {
    const target = now + ms
    for (;;) {
      let pick = null
      for (const [handle, timer] of timers) {
        if (timer.at > target) continue
        if (pick && (timer.at > pick.timer.at || (timer.at === pick.timer.at && timer.order > pick.timer.order))) continue
        pick = { handle, timer }
      }
      if (!pick) break
      timers.delete(pick.handle)
      now = pick.timer.at
      pick.timer.fn()
    }
    now = target
  }
  const questions = Array.from({ length: total }, (_, i) => ({
    messageId: `u${i + 1}`,
    text: `问题${i + 1}`,
    title: `标题${i + 1}`,
    answer: `回答${i + 1}`,
    replyIds: [`a${i + 1}`],
  }))
  const session = { id: "s", serverId: "work" }
  let version = 0
  const changed = { Version: () => version, Fire: () => { version += 1 } }
  const view = createView({
    outline: {
      questionsFor: () => ({ questions }),
      loadingFor: () => false,
    },
    todos: { list: () => [], version: () => 1 },
    favorites: { list: () => [], version: () => 0 },
    sessions: { Routed: () => session, Get: () => session },
    popover: { Close() {}, Toggle() {} },
    dashboard: {},
    timeline: { ScrollToMessage() {} },
    changed,
    dataVersion: () => 0,
  })
  const fakeView = { Memo: (_key, _version, build) => build(), Handler: fn => fn, reducedMotion: false }
  function render() {
    return view.outlinePopover(fakeView, { data: { sessionId: "s" } })
  }
  function nodes(node, out = []) {
    if (!node || typeof node !== "object") return out
    out.push(node)
    for (const child of node.children || []) nodes(child, out)
    return out
  }
  function surface() {
    return nodes(render()).find(node => node.type === "surface" && node.props.key === "track-input")
  }
  function overviewSurface() {
    return nodes(render()).find(node => node.type === "surface" && node.props.key === "overview-input")
  }
  function label() {
    return surface().props.label
  }
  function tick(id) {
    return nodes(render()).find(node => node.type === "box" && node.props.key === id)
  }
  return { advance, render, label, surface, overviewSurface, tick, timers }
}

test("单次滚轮只推进一轮，并以弹簧动画落入刻度", () => {
  const ctx = setupView(6)
  assert.match(ctx.label(), /第 6 轮，共 6 轮/)
  ctx.surface().props.onScroll({ dx: 0, dy: 56, precise: false })
  assert.match(ctx.label(), /第 5 轮，共 6 轮/)
  assert.equal(ctx.tick("u5").props.offset, undefined)
  assert.ok(ctx.timers.size > 0)
  ctx.advance(1200)
  assert.match(ctx.label(), /第 5 轮，共 6 轮/)
  assert.equal(ctx.tick("u5").props.offset, undefined)
  assert.equal(ctx.timers.size, 0)
})

test("拖拽按刻度吸附并带弹簧回弹", () => {
  const ctx = setupView(6)
  assert.match(ctx.label(), /第 6 轮，共 6 轮/)
  const surface = ctx.surface()
  const center = compass.compassWidth / 2
  const turn = compass.compassPixelsPerTurn()
  surface.props.onPointerDown({ x: center, button: "left" })
  // 未越过半个刻度时保持在当前轮次。
  surface.props.onPointerMove({ x: center + turn * 0.3, buttons: 1 })
  assert.match(ctx.label(), /第 6 轮，共 6 轮/)
  // 越过半个刻度后吸附到相邻刻度，并由弹簧动画推进。
  surface.props.onPointerMove({ x: center + turn * 0.6, buttons: 1 })
  assert.match(ctx.label(), /第 5 轮，共 6 轮/)
  const before = ctx.tick("u5").props.pin.left
  ctx.advance(300)
  const after = ctx.tick("u5").props.pin.left
  assert.ok(after > before)
  surface.props.onPointerUp()
  ctx.advance(1200)
  assert.match(ctx.label(), /第 5 轮，共 6 轮/)
  assert.equal(ctx.timers.size, 0)
})

test("合并的多格滚轮输入按单步依次推进", () => {
  const ctx = setupView(8)
  assert.match(ctx.label(), /第 8 轮，共 8 轮/)
  ctx.surface().props.onScroll({ dx: 0, dy: 240, precise: false })
  assert.match(ctx.label(), /第 7 轮，共 8 轮/)
  ctx.advance(30)
  assert.match(ctx.label(), /第 7 轮，共 8 轮/)
  ctx.advance(40)
  assert.match(ctx.label(), /第 6 轮，共 8 轮/)
  ctx.advance(1200)
  assert.match(ctx.label(), /第 6 轮，共 8 轮/)
})

test("全局轨道拖到刻度之间松手后吸附到最近刻度", () => {
  const ctx = setupView(28)
  const overview = ctx.overviewSurface()
  assert.ok(overview)
  const width = compass.compassVisualSpan(compass.compassWidth)
  const startX = width * (12.8 / 27)
  const endX = width * (13.5 / 27)
  overview.props.onPointerDown({ x: startX, button: "left" })
  overview.props.onPointerMove({ x: endX, buttons: 1 })
  assert.ok(ctx.tick("u15").props.pin.left > compass.compassWidth / 2)
  // 松开时宿主可能先发 buttons=0 的 move，再发 pointer-up。
  overview.props.onPointerMove({ x: endX, buttons: 0 })
  ctx.advance(1200)
  assert.ok(Math.abs(ctx.tick("u15").props.pin.left - (compass.compassWidth / 2 - 1.5)) < 0.01)
  assert.equal(ctx.timers.size, 0)
})
