import assert from "node:assert/strict"
import { registerHooks } from "node:module"
import test from "node:test"
import { createFavorites } from "../src/favorites.ts"
import { createFavoriteMessages, favoriteText } from "../src/favoriteMessages.ts"
import { extractTodos } from "../src/todos.ts"

// Rune 解析无扩展名的本地导入。Node 运行测试时指向同一份插件源码。
registerHooks({ resolve(path, context, next) {
  return next(path.startsWith("./") && !path.endsWith(".ts") ? `${path}.ts` : path, context)
} })
const { navigationGroups, adjacentKey } = await import("../src/navigation.ts")
const session = { id: "ses_1", serverId: "work", projectId: "p", directory: "/workspace/project", title: "来源会话" }
const ref = id => ({ serverId: session.serverId, sessionId: session.id, messageId: id, key: `work|ses_1|${id}` })
const user = (id, text) => ({ id, type: "user", text })
const answer = (id, text) => ({ id, type: "assistant", time: { completed: 1 }, content: [
  { type: "reasoning", text: "不属于可见的回复" }, { type: "text", text },
] })
const long = "```ts\n" + "x".repeat(6000) + "\n```\n结论唯一词"
const page1 = { data: [user("u1", "第一轮"), answer("a1", "之前的讨论"), user("u2", "第二轮"), answer("a2", "**原文**")], cursor: { next: "x+y" } }
const page2 = { data: [answer("a3", long), user("u3", "后续问题"), answer("a4", "后续回答")] }
const response = json => ({ ok: true, json })
const jobs = []
globalThis.task = { defer: fn => jobs.push(fn) }
async function flush() {
  while (jobs.length) await jobs.shift()()
}

function reader(request, live = session) {
  return createFavoriteMessages({
    server: { RequestAsync: request }, sessions: { Get: () => live }, changed: { Fire() {} },
    outline: { cachedQuestion: () => ({ title: "预览" }) },
  })
}

test("新收藏记录时间，旧字符串引用保留；取消和再次收藏不会重复", () => {
  let raw = [ref("u1").key]
  const favorites = createFavorites({ Value: () => ({ Get: () => raw, Set: next => { raw = next } }) })
  favorites.toggle(ref("u2").key)
  assert.equal(raw[0], ref("u1").key)
  assert.equal(favorites.entries()[0].createdAt, 0)
  assert.ok(favorites.entries()[1].createdAt > 0)
  assert.deepEqual(favorites.list(), [ref("u1").key, ref("u2").key])
  favorites.remove(ref("u1").key)
  favorites.remove(ref("u1").key)
  assert.deepEqual(favorites.list(), [ref("u2").key])
  assert.equal(favorites.toggle(ref("u2").key), false)
  assert.deepEqual(raw, [])
})

test("混排、同 ID、两种完成状态同时可见、按类型排序和项目兜底", () => {
  const todos = [{ id: "same", source: session, title: "先存", details: "正文", createdAt: 1, completed: true },
    { id: "2", source: session, title: "后存", details: "另一项", createdAt: 3, completed: false }]
  const entries = [{ ...ref("u1"), key: "legacy", history: { session }, createdAt: 0 }, { ...ref("u2"), key: "same", history: { session }, createdAt: 2 }]
  const get = (type, query = "") => navigationGroups({ todos, entries, type, query }).groups[0].items
  const mixed = get("all")
  assert.deepEqual(mixed.map(item => item.key), ["todo:2", "favorite:same", "todo:same", "favorite:legacy"])
  assert.equal(adjacentKey(mixed, "favorite:same"), "todo:same")
  assert.equal(adjacentKey(mixed, "favorite:legacy"), "todo:same")
  assert.deepEqual(get("todos").map(item => item.title), ["先存", "后存"])
  assert.deepEqual(get("todos").map(item => item.todo.completed), [true, false])
  assert.equal(get("todos", "正文").length, 1)
  assert.equal(get("favorites", "来源会话").length, 2)
  const [group] = navigationGroups({ todos, entries, type: "all", query: "" }).groups
  assert.equal(group.serverId, session.serverId)
  assert.equal(group.projectId, session.projectId)
  assert.equal(entries[0].key, "legacy")
  assert.equal(todos[0].id, "same")
  const missing = navigationGroups({ todos: [], entries: [{ ...ref("u4"), history: {} }], type: "all", query: "" })
  assert.equal(missing.groups[0].label, "未知项目")
})

test("导航复用预览；同会话跨页搜索和详情共享读取，原文无截断且不跨轮", async () => {
  const paths = []
  const messages = reader(async (_method, path, _body, options) => {
    assert.equal(options.server, "work")
    paths.push(path)
    return response(path.endsWith("order=asc") ? page1 : page2)
  })
  const entries = messages.entries([ref("u1"), ref("u2")])
  await flush()
  assert.deepEqual(paths, [])
  const search = () => navigationGroups({ todos: [], entries, type: "favorites", query: "结论唯一词", messages })
  assert.equal(search().searching, true)
  await flush()
  assert.equal(search().groups[0].items[0].entry.key, ref("u2").key)
  const turn = entries[1].turn
  assert.equal(turn.seq, 2)
  assert.deepEqual(turn.replies.map(reply => reply.text), ["**原文**", long])
  assert.equal(favoriteText(turn), `用户：\n第二轮\n\nAgent：\n**原文**\n\nAgent：\n${long}`)
  messages.ensure(entries[1]); await flush()
  assert.deepEqual(paths, ["/api/session/ses_1/message?limit=100&order=asc", "/api/session/ses_1/message?limit=100&cursor=x%2By"])
})

test("收藏提取复用原流程，校验截止回复和用户消息，原文失效时拒绝生成", async () => {
  const server = { async RequestAsync(method, path, body) {
    if (method === "GET") return response(path.endsWith("order=asc") ? page1 : page2)
    assert.equal(path, "/api/experimental/generate/text")
    assert.match(body.prompt, /之前的讨论.*第二轮.*\*\*原文\*\*.*结论唯一词/s)
    assert.doesNotMatch(body.prompt, /后续问题|后续回答|不属于可见的回复/)
    return response({ data: { text: '[{"title":"独立任务","details":"详情"}]' } })
  } }
  const input = { server, source: ref("a3"), userMessageId: "u2", targetText: `**原文**\n\n${long}` }
  assert.equal((await extractTodos(input))[0].title, "独立任务")
  await assert.rejects(extractTodos({ ...input, userMessageId: "u1" }), /不完整/)
  await assert.rejects(extractTodos({ ...input, targetText: "已修改" }), /不完整/)
})

test("消息缺失或请求失败保留收藏，可重新读取，附件消息可回退到文件名", async () => {
  let failed = true
  const messages = reader(async () => failed ? { status: 404 } : response({ data: [
    { ...user("u1", ""), files: [{ name: "截图.png", mime: "image/png" }] }, answer("a1", "回复"),
  ] }))
  const refs = [ref("u1"), ref("missing")]
  const [first] = messages.entries(refs)
  messages.ensure(first); await flush()
  assert.match(first.error, /不存在/)
  failed = false
  messages.invalidate(first.serverId, first.sessionId)
  const [entry, missing] = messages.entries(refs)
  messages.ensure(entry); messages.ensure(missing); await flush()
  assert.match(missing.error, /不存在/)
  assert.equal(entry.turn.files[0].available, false)
  assert.match(favoriteText(entry.turn), /附件：截图.png/)
  assert.equal(refs.length, 2)
})
