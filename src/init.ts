import plugin from "@opencode/plugin"
import { createOutline } from "./turns"
import { applyExtracted, createTodos, extractTodos, sameOrigin, sourceOf } from "./todos"
import { createDashboard } from "./dashboard"
import { createTodoDetail } from "./todoDetail"
import { createFavoriteDetail } from "./favoriteDetail"
import { createFavoriteMessages } from "./favoriteMessages"
import { createTodoSessions } from "./todoSessions"
import { createView } from "./view"
import { createSettings } from "./settings"
import { createFavorites, favoriteKey } from "./favorites"
import { popoverId, popoverWidth } from "./layout"

const panelId = "todos"

export default plugin.defineWindow((ctx) => {
  const timeline = ctx.GetService("Timeline")
  const changed = ctx.CreateSignal()
  let dataVersion = 0
  const sessions = ctx.GetService("Sessions")
  const server = ctx.GetService("Server")
  const popover = ctx.GetService("Popover")
  const store = ctx.GetService("Store")
  const toast = ctx.GetService("Toast")
  const layout = ctx.GetService("Layout")
  const tabs = ctx.GetService("Tabs")
  const dialog = ctx.GetService("Dialog")
  const outline = createOutline({ timeline, server, onChange: notifyData, countChanged: ctx.CreateSignal() })
  const todos = createTodos(store)
  // Rune 热重载按创建顺序复用编辑器。保留最初的提示词位置，新增编辑器只在末尾追加。
  const promptEditor = ctx.CreateEditor("")
  const search = ctx.CreateEditor("")
  const title = ctx.CreateEditor("")
  const details = ctx.CreateEditor("")
  const settings = createSettings({ store, changed, toast, editor: promptEditor })
  const todoSessions = createTodoSessions({ server, sessions, tabs, timeline, toast, changed, todos })
  const todoDetail = createTodoDetail({ title, details, todos, todoSessions, changed, toast, dialog, sessions, menu: ctx.GetService("Menu") })
  const favorites = createFavorites(store)
  const images = ctx.GetService("Images")
  const messages = createFavoriteMessages({ server, sessions, outline, changed })
  for (const event of ["session.deleted", "session.message.content.updated", "session.revert.committed", "session.moved"]) {
    server.OnEvent(event, { server: "*" }).Connect(({ serverId, data }) => messages.invalidate(serverId, data.sessionID))
  }
  const favoriteDetail = createFavoriteDetail({
    messages, toast, images, system: ctx.GetService("System"), openSource: todoSessions.openSource,
    extract: (session, turn) => {
      const last = turn.replies[turn.replies.length - 1]
      beginExtraction(session, last.id, turn.replies.map(reply => reply.text).join("\n\n"), turn.id)
    },
  })
  const dashboard = createDashboard({ search, store, todos, favorites, messages, changed, todoDetail, favoriteDetail, server, images })
  const extracting = new Set()
  function notifyData() {
    // 关闭期间只标记快照过期，下次打开时重建。
    dataVersion++
    if (popover.IsOpen(popoverId)) changed.Fire()
  }

  function extractFromMessage(context) {
    const sessionId = context?.sessionId
    const messageId = context?.messageId
    const targetText = context?.text
    if (!sessionId || !messageId || !targetText || !String(targetText).trim()) return
    const routed = sessions.Routed()
    const session = routed?.id === sessionId ? routed : sessions.Get(sessionId)
    if (!session) {
      toast.Error("无法提取待办", "找不到当前会话")
      return
    }
    beginExtraction(session, messageId, targetText)
  }

  function beginExtraction(session, messageId, targetText, userMessageId = "") {
    const source = sourceOf(session, messageId)
    const model = session.providerId && session.modelId
      ? { providerID: session.providerId, id: session.modelId, variant: session.variant }
      : undefined
    const input = { source, model, targetText, userMessageId, promptTemplate: settings.prompt() }
    task.spawn(() => runExtraction(input))
  }

  async function runExtraction(input) {
    const { source } = input
    const key = `${source.serverId}|${source.sessionId}|${source.messageId}`
    if (extracting.has(key)) {
      toast.Info("正在提取待办", "这条消息正在处理中")
      return
    }
    extracting.add(key)
    toast.Info("正在提取待办", "正在从这条 AI 回复中整理待办…")
    try {
      const previous = todos.list().filter(todo => sameOrigin(todo.source, source))
      const items = await extractTodos({ server, ...input })
      const result = applyExtracted(todos.list(), items, source, previous)
      if (result.added) todos.save(result.todos)
      const first = result.added ? result.todos[result.todos.length - result.added] : previous[0]
      toast.Show({
        variant: "success",
        title: "待办提取完成",
        description: result.added ? `新增 ${result.added} 条待办` : "没有新增待办",
        duration: 6,
        actions: [{
          label: "查看待办",
          run: () => {
            dashboard.reveal(first)
            layout.OpenPanel(panelId)
          },
        }],
      })
    } catch (error) {
      const message = error && typeof error === "object" && "message" in error ? String(error.message) : String(error)
      toast.Show({ variant: "error", title: "提取待办失败", description: message, duration: 12,
        actions: [{ label: "重试", run: () => task.spawn(() => runExtraction(input)) }],
      })
    } finally {
      extracting.delete(key)
      changed.Fire()
    }
  }

  function favoriteTarget(sessionId, messageId) {
    if (!sessionId || !messageId) return null
    const routed = sessions.Routed()
    const session = sessions.Get(sessionId) || (routed && routed.id === sessionId ? routed : null)
    if (!session) return null
    const { questions } = outline.questionsFor(sessionId)
    const question = questions.find((item) => item.messageId === messageId || (item.replyIds || []).includes(messageId))
    if (!question) return null
    return {
      key: favoriteKey(session.serverId, sessionId, question.messageId),
      serverId: session.serverId,
      sessionId,
      turnId: question.messageId,
    }
  }

  function toggleFavoriteMessage(sessionId, messageId, context) {
    const sid = sessionId || context?.sessionId || sessions.Routed()?.id
    const mid = messageId || context?.messageId
    const target = favoriteTarget(sid, mid)
    if (!target) {
      toast.Error("无法收藏对话", "找不到这条消息所属的对话轮次")
      return
    }
    const active = favorites.toggle(target.key)
    changed.Fire()
    toast.Show({ variant: "success", title: active ? "已收藏对话" : "已取消收藏对话", duration: 3 })
  }

  sessions.RoutedChanged.Connect((session) => {
    popover.Close()
    outline.loadQuestions(session)
  })
  outline.loadQuestions(sessions.Routed())
  timeline.Changed.Connect(outline.timelineChanged)
  timeline.ActiveMessageChanged.Connect(notifyData)

  const view = createView({
    outline,
    todos,
    sessions,
    popover,
    dashboard,
    timeline,
    changed,
    favorites,
    dataVersion: () => dataVersion,
    openPanel: () => layout.OpenPanel(panelId),
  })

  ctx.AddPopover({
    id: popoverId,
    width: popoverWidth,
    render: (v, props) => view.outlinePopover(v, props),
  })

  if (typeof ctx.AddSettingsPage === "function") {
    ctx.AddSettingsPage(settings.page)
  }

  ctx.AddPanel({
    id: panelId,
    title: "Compass",
    description: "收藏对话与项目待办",
    icon: "compass",
    order: 40,
    width: 820,
    launcher: false,
    mobile: { title: "Compass", order: 46, kind: "drawer", icon: "compass" },
    tabTitle: () => "Compass",
    render: (_v, props) => view.panel(props.width),
    onClose: () => todoDetail.onClose(),
  })

  ctx.AddSlot({
    id: "chip",
    at: "session.header",
    order: 5,
    render: (v, props) => view.header(v, props),
  })

  ctx.AddCommand({
    id: "open-todos",
    title: "打开 Compass 面板",
    description: "查看收藏对话与所有项目的待办",
    keywords: "compass 罗盘 收藏 待办 todo 列表 全部 看板",
    section: "session",
    requiresSession: true,
    run: () => layout.OpenPanel(panelId),
  })

  ctx.AddMenuItem({
    menu: "session.panel",
    id: "open",
    order: 40,
    title: "Compass",
    icon: "compass",
    keybind: `${ctx.id}.open-todos`,
    opened: (sessionId) => layout.PanelState(panelId, sessionId) !== "closed",
    run: (sessionId) => layout.OpenPanel(panelId, sessionId ? { sessionId } : undefined),
  })

  ctx.AddMenuItem({
    menu: "session.message",
    id: "favorite-turn",
    order: 90,
    title: "收藏对话",
    icon: "bookmark-outline",
    when: (messageId, context) => {
      if (!context?.sessionId || !context?.messageId) return false
      const target = favoriteTarget(context.sessionId, context.messageId)
      return !!target && !favorites.has(target.key)
    },
    run: (_messageId, context) => {
      if (context) toggleFavoriteMessage(context.sessionId, context.messageId, context)
    },
  })

  ctx.AddMenuItem({
    menu: "session.message",
    id: "unfavorite-turn",
    order: 91,
    title: "取消收藏对话",
    icon: "bookmark",
    when: (messageId, context) => {
      if (!context?.sessionId || !context?.messageId) return false
      const target = favoriteTarget(context.sessionId, context.messageId)
      return !!target && favorites.has(target.key)
    },
    run: (_messageId, context) => {
      if (context) toggleFavoriteMessage(context.sessionId, context.messageId, context)
    },
  })

  ctx.AddMenuItem({
    menu: "session.message",
    id: "extract-todos",
    order: 100,
    title: "提取待办",
    icon: "brain",
    when: (_messageId, context) => context?.role === "assistant" && !!context?.text?.trim(),
    run: (_messageId, context) => {
      if (context) extractFromMessage(context)
    },
  })
})
