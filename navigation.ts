import { projectKey, projectLabel } from "./todos"
import { oneLine } from "./turns"

export function navigationGroups({ todos, entries, type, query, messages }) {
  const groups = new Map()
  const needle = query.trim().toLowerCase()
  const matches = text => text?.toLowerCase().includes(needle)
  let searching = false
  let unavailable = false

  function add(item, source) {
    const key = projectKey(source)
    if (!groups.has(key)) groups.set(key, {
      key, label: projectLabel(source), serverId: source.serverId, projectId: source.projectId, items: [],
    })
    groups.get(key).items.push(item)
  }

  if (type !== "favorites") {
    for (const todo of todos) {
      if (needle && !matches(todo.title) && !matches(todo.details)) continue
      add({ key: `todo:${todo.id}`, title: todo.title, createdAt: todo.createdAt, todo }, todo.source)
    }
  }
  if (type !== "todos") {
    for (const entry of [...entries].reverse()) {
      const session = entry.history.session
      const error = entry.error || entry.history.error
      const question = entry.question
      if (needle && !matches(session?.title) && !matches(question?.text || entry.preview)
        && !entry.turn?.replies.some(reply => matches(reply.text))) {
        if (error) unavailable = true
        else if (!entry.turn) {
          searching = true
          messages.ensure(entry)
        }
        continue
      }
      const title = oneLine(question ? question.text : entry.preview || "") || question?.files.map(file => file.name).join("、")
        || (error ? "原消息不可用" : question ? "无文字消息" : "正在读取消息…")
      add({ key: `favorite:${entry.key}`, title, createdAt: entry.createdAt, entry }, {
        serverId: entry.serverId, projectId: session?.projectId, directory: session?.directory,
      })
    }
  }
  const ordered = Array.from(groups.values()).sort((a, b) => a.label.localeCompare(b.label))
  if (type !== "todos") {
    for (const group of ordered) group.items.sort((a, b) => b.createdAt - a.createdAt)
  }
  return { groups: ordered, searching, unavailable }
}

export function adjacentKey(visible, key) {
  const index = visible.findIndex(item => item.key === key)
  return (visible[index + 1] || visible[index - 1])?.key || ""
}
