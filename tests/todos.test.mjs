import test from "node:test"
import assert from "node:assert/strict"
import { applyExtracted, createTodos, extractTodos } from "../src/todos.ts"
import { createTodoSessions } from "../src/todoSessions.ts"

const source = {
  serverId: "work", projectId: "project", directory: "/项目/A B", sessionId: "ses_source",
  sessionTitle: "讨论", messageId: "msg_target",
}
const legacy = { id: "legacy", text: "原始事项", completed: true, completedAt: 4, createdAt: 1, updatedAt: 4, source }

function store() {
  let data = [legacy]
  let version = 0
  const value = { Get: () => data, Version: () => version, Set(next) { data = next; version++ } }
  return createTodos({ Value: () => value })
}

test("旧待办只读兼容；修改、恢复、完成和重复提取保留来源、原文及手动编辑", () => {
  const todos = store()
  assert.deepEqual(todos.list(), [{ ...legacy, title: legacy.text, details: legacy.text }])
  assert.equal(todos.version(), 0)
  todos.edit(legacy.id, "更名", "## 讨论\n- 保留这段话")
  assert.equal(todos.list()[0].completedAt, 4)
  todos.setCompleted(legacy.id, false)
  assert.equal(todos.list()[0].completedAt, undefined)
  todos.setCompleted(legacy.id, true)
  const result = applyExtracted(todos.list(), [{ title: legacy.text, details: "覆盖" }, { title: "更名", details: "覆盖" }], source)
  assert.equal(result.added, 0)
  const [saved] = result.todos
  assert.equal(saved.title, "更名")
  assert.equal(saved.text, legacy.text)
  assert.equal(saved.details, "## 讨论\n- 保留这段话")
  assert.deepEqual(saved.source, source)
  assert.equal(saved.createdAt, legacy.createdAt)
  assert.ok(saved.completed && saved.completedAt)
})

test("按 ID 跨页截止；不读取后续回复、工具或推理；异步合并保留并发增删", async () => {
  const todos = store()
  const before = todos.list()
  const output = [{ title: legacy.text, details: "旧" }, { title: "新事项", details: "# 方案\n\n```ts\nconst a = 1\n```" }]
  const server = { async RequestAsync(method, path, body, options) {
    assert.equal(options.server, source.serverId)
    if (path.endsWith("order=asc")) return { ok: true, json: { data: [
      { type: "user", text: "用户背景" },
      { type: "assistant", content: [{ type: "text", text: "此前结论" }, { type: "reasoning", text: "排除推理" }, { type: "tool", text: "排除工具" }] },
    ], cursor: { next: "next+page" } } }
    if (path.endsWith("cursor=next%2Bpage")) return { ok: true, json: { data: [
      { id: source.messageId, type: "assistant", content: [{ type: "text", text: "排除追加文字" }] },
      { type: "user", text: "排除后续消息" },
    ] } }
    assert.equal(method, "POST")
    assert.equal(path, "/api/experimental/generate/text")
    assert.match(body.prompt, /用户背景.*此前结论/s)
    assert.match(body.prompt, /模板：触发时原文/)
    assert.doesNotMatch(body.prompt, /排除/)
    return { ok: true, json: { data: { text: JSON.stringify(output) } } }
  } }
  const running = extractTodos({ server, source, targetText: "触发时原文", promptTemplate: "模板：{{message}}" })
  todos.remove(legacy.id)
  todos.save([{ ...legacy, id: "other", source: { ...source, serverId: "second" } }])
  const result = applyExtracted(todos.list(), await running, source, before)
  assert.equal(result.added, 1)
  assert.equal(result.todos[0].id, "other")
  assert.equal(result.todos[1].details, output[1].details)
  assert.deepEqual(result.todos[1].source, source)
})

test("截止消息失效或结果缺失详情时停止，不保存部分结果", async () => {
  const server = { RequestAsync: async () => ({ ok: true, json: { data: [] } }) }
  const input = { server, source, targetText: "目标" }
  await assert.rejects(extractTodos(input), /找不到目标消息/)
  server.RequestAsync = async method => ({ ok: true, json: { data: method === "GET"
    ? [{ type: "assistant", id: source.messageId }] : { text: '[{"title":"缺详情"}]' } } })
  await assert.rejects(extractTodos(input), /标题和详情/)
})

test("项目校验、独立会话、重复点击、发送重试和新一轮讨论", async () => {
  const todos = store()
  todos.edit(legacy.id, "最新标题", "## 最新详情")
  const before = todos.list()
  const created = new Map()
  const opened = []
  const notifications = []
  const prompts = new Map()
  let project = "wrong"
  let offline = true
  const server = { async RequestAsync(method, path, body, options) {
    assert.equal(options.server, source.serverId)
    if (path.startsWith("/api/location?")) {
      assert.equal(new URL(path, "http://test").searchParams.get("location[directory]"), source.directory)
      return { ok: true, json: { directory: source.directory, project: { id: project } } }
    }
    if (path === "/api/session") {
      assert.equal(body.location.directory, source.directory)
      assert.equal(body.parentID, undefined)
      created.set(body.id, { ...body, projectID: project })
      return { ok: true, json: { data: created.get(body.id) } }
    }
    const id = path.split("/")[3]
    assert.ok(created.has(id))
    if (method === "GET") return { ok: true, json: { data: created.get(id) } }
    assert.equal(path, `/api/session/${id}/prompt`)
    assert.equal(body.resume, true)
    prompts.set(body.id, body.text)
    if (offline) throw new Error("发送后连接中断")
    return { ok: true, json: { data: { id: body.id } } }
  } }
  const actions = createTodoSessions({ server, todos, changed: { Fire() {} },
    tabs: { Open: spec => opened.push(spec) }, toast: { Show: spec => notifications.push(spec) } })
  await actions.start(legacy.id)
  assert.equal(created.size, 0)
  assert.match(notifications.at(-1).description, /项目不可用/)
  project = source.projectId
  await Promise.all([actions.start(legacy.id), actions.start(legacy.id)])
  assert.equal(created.size, 1)
  assert.match(notifications.at(-1).title, /发送待办失败/)
  offline = false
  await notifications.at(-1).actions[0].run()
  assert.equal(prompts.size, 1)
  assert.match([...prompts.values()][0], /最新标题.*## 最新详情.*未经我的明确确认，不要直接修改代码或实施任务。/s)
  assert.equal(opened[0].sessionId, [...created.keys()][0])
  assert.equal(opened[0].focus, true)
  assert.equal(actions.pending.size, 0)
  await actions.start(legacy.id)
  assert.equal(created.size, 2)
  assert.equal(prompts.size, 2)
  assert.deepEqual(todos.list(), before)
})
