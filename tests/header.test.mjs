import assert from "node:assert/strict"
import { registerHooks } from "node:module"
import test from "node:test"
import { createOutline } from "../src/turns.ts"

// 用普通节点表示 Rune 的原生控件，运行实际的 Header 渲染逻辑。
registerHooks({ resolve(path, context, next) {
  if (path === "@opencode/ui") return {
    shortCircuit: true,
    url: "data:text/javascript,export default {row:(props,children)=>({props,children}),icon:name=>name,text:value=>value}",
  }
  return next(path.startsWith("./") && !path.endsWith(".ts") ? `${path}.ts` : path, context)
} })
const { createView } = await import("../src/view.ts")

test("流式回答不改变 Header，历史与实时轮次去重，紧凑模式和待办仍可更新", async () => {
  const jobs = []
  globalThis.task = { spawn: fn => jobs.push(fn) }
  const session = { id: "s", serverId: "work" }
  const turns = [{ role: "user", messageId: "u2" }, { role: "assistant", messageId: "a2", text: "" }]
  let rendering = false
  let revision = 0
  const outline = createOutline({
    timeline: {
      Turns() { assert.equal(rendering, false); return turns },
      ActiveMessage: () => "u2",
    },
    server: { async RequestAsync(_, path) {
      const data = path.includes("type=user") ? ["u1", "u2"].map(id => ({ id, type: "user" })) : []
      return { ok: true, json: { data } }
    } },
    countChanged: { Version: () => revision, Fire: () => revision++ },
    onChange() {},
  })
  const pending = { source: { sessionId: "s", serverId: "work" }, completed: false }
  const view = createView({ outline, todos: { list: () => [pending, { source: { sessionId: "s", serverId: "other" } }] } })
  function render(compact = false) {
    rendering = true
    const result = view.header({ Memo: (_, version, build) => ({ version, chip: build().children[0] }) }, { sessionId: "s", compact })
    rendering = false
    return result
  }
  outline.loadQuestions(session)
  assert.equal(render().chip.props.label, "1 轮对话，1 个待办")
  await jobs.shift()()
  const before = render()
  assert.equal(before.chip.props.label, "2 轮对话，1 个待办")
  const initialRevision = revision
  for (let i = 0; i < 50; i++) {
    turns[1].text += "字"
    outline.timelineChanged()
    assert.equal(render().version, before.version)
  }
  assert.equal(revision, initialRevision)
  assert.equal(outline.questionsFor("s").questions[1].answer, turns[1].text)
  assert.deepEqual(render(true).chip.children, ["compass"])
  assert.notEqual(render(true).version, before.version)
  turns.push({ role: "user", messageId: "u3" })
  outline.timelineChanged()
  assert.equal(render().chip.props.label, "3 轮对话，1 个待办")
  pending.completed = true
  assert.equal(render().chip.props.label, "3 轮对话，0 个待办")
})
