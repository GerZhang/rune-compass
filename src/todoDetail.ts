import ui from "@opencode/ui"
import { projectLabel, sessionLabel } from "./todos"

export function createTodoDetail({ title, details, todos, todoSessions, changed, toast, dialog, sessions, menu }) {
  for (const editor of [title, details]) editor.Changed.Connect(() => changed.Fire())
  let editing = null

  function dirty() {
    return editing && (title.Text() !== editing.title || details.Text() !== editing.details)
  }

  async function leave(next) {
    if (dirty() && !await dialog.ConfirmAsync({
      title: "放弃未保存的修改？", body: "标题和详情将恢复到上次保存的内容。",
      confirmLabel: "放弃修改", destructive: true,
    })) return
    editing = null
    next()
    changed.Fire()
  }

  function edit(todo) {
    editing = todo
    title.SetText(todo.title)
    details.SetText(todo.details)
    changed.Fire()
  }

  function save() {
    if (!title.Text().trim()) return toast.Error("无法保存", "请填写待办标题")
    if (!todos.edit(editing.id, title.Text(), details.Text())) return toast.Error("无法保存", "原待办已被删除")
    editing = null
    changed.Fire()
  }

  async function more(todo, onRemove) {
    const list = todos.list()
    const action = await menu.OpenAsync({
      anchorKey: "todo-more", align: "end", side: "bottom",
      items: [
        { id: "delete", title: "删除待办", icon: "trash", danger: true },
        { kind: "separator" },
        { id: "clear", title: "清空全部待办", danger: true, enabled: !todoSessions.busy.size },
      ],
    })
    if (!action) return
    const all = action === "clear"
    const ok = await dialog.ConfirmAsync({
      title: all ? "清空全部待办" : "删除待办",
      body: all ? `确定清空所有项目的 ${list.length} 条待办（含已完成）吗？不会删除任何会话。`
        : `确定删除「${todo.title}」吗？不会删除任何会话。`,
      confirmLabel: all ? "清空" : "删除", destructive: true,
    })
    if (!ok) return
    if (all) {
      todos.clear(new Set(list.map(item => item.id)))
      todoSessions.pending.clear()
    } else {
      todos.remove(todo.id)
      todoSessions.pending.delete(todo.id)
    }
    onRemove(all)
    changed.Fire()
  }

  function render(todo, onRemove) {
    const { source, completed, id } = todo
    const live = source.sessionId && sessions.Get(source.sessionId, source.serverId)
    const label = sessionLabel({ sessionTitle: live?.title || source.sessionTitle })
    const busy = todoSessions.busy.has(id)
    const pending = todoSessions.pending.get(id)
    const doneLabel = completed ? "恢复为未完成" : "标记为已完成"
    return {
      tools: [
        ui.icon("folder", { size: 14, color: "icon-weak", shrink: false }),
        ui.text(projectLabel(source), { grow: 1, minW: 0, size: 12, color: "text-weak", help: source.directory, noWrap: true, truncate: true }),
        ...(editing ? [
          ui.button({ key: "cancel", text: "取消", variant: "ghost", size: "small", onPress: () => leave(() => {}) }),
          ui.button({ key: "save", text: "保存", variant: "primary", size: "small", disabled: !title.Text().trim(), onPress: save }),
        ] : [
          ui.button({ key: "edit", icon: "pencil-line", text: "编辑", variant: "ghost-muted", size: "small", disabled: busy, onPress: () => edit(todo) }),
          ui.iconButton({ key: "todo-more", icon: "outline-dots", label: "更多操作", help: "更多操作", size: "small",
            variant: "ghost", menuTrigger: true, disabled: busy, onPress: () => more(todo, onRemove) }),
        ]),
      ],
      body: [
        editing ? ui.field({ key: "title", editor: title, w: "full", label: "待办标题", placeholder: "待办标题", shrink: false })
          : ui.text(todo.title, { key: "title", w: "full", minW: 0, size: 20, lineHeight: 28, weight: "semibold", wrap: true, color: "text-strong" }),
        ui.row({ key: "origin", w: "full", minW: 0, align: "center", gap: 6, shrink: false }, [
          ui.icon("bubble-5", { size: 13, color: "icon-weak", shrink: false }),
          ui.text(`来源：${label}`, { grow: 1, minW: 0, size: 12, color: "text-weak", help: label, noWrap: true, truncate: true }),
        ]),
        editing ? ui.field({ key: "details", w: "full", grow: 1, minH: 0, multiline: true, mono: true, editor: details,
          label: "Markdown 详情", placeholder: "用 Markdown 补充任务背景、约束和实现方向…" })
          : todo.details.trim() ? ui.markdown({ key: "markdown", w: "full", minW: 0, source: todo.details, selectable: true, size: 14, lineHeight: 22 })
          : ui.text("暂无详情，可通过编辑补充。", { color: "text-weak", size: 13 }),
      ],
      actions: [
        ui.button({ key: "original", text: "原对话", variant: "outline", size: "small", disabled: !!editing || busy,
          onPress: () => todoSessions.openSource(source) }),
        ui.spacer(),
        ui.button({ key: "discuss", text: pending?.sent ? "打开新对话" : pending && !busy ? "重试" : "创建新对话",
          variant: "primary", size: "small", loading: busy, disabled: busy || !!editing, onPress: () => todoSessions.start(id) }),
        ui.iconButton({ key: "done", icon: completed ? "outline-undo" : "circle-check", variant: "ghost", size: "small",
          label: doneLabel, help: doneLabel, disabled: !!editing, onPress: () => {
            todos.setCompleted(id, !completed)
            changed.Fire()
          } }),
      ],
    }
  }

  function onClose() {
    if (dirty()) toast.Info("待办草稿已保留在当前窗口", "重新打开工作台可继续编辑，关闭窗口前请保存。")
  }

  return { render, leave, onClose, editing: () => editing }
}
