export function handoffPrompt(todo) {
  return [
    "请接手下面的待办。标题和详情记录了此前的讨论，历史结论和方案可能已经过时。",
    `# ${todo.title}`,
    todo.details,
    "请先阅读当前项目的代码，结合现有架构与实现，重新评估这项任务是否仍有必要、已完成哪些部分、历史方案是否仍然适用。说明依据、待确认的问题和可选方案，先和我讨论。",
    "未经我的明确确认，不要直接修改代码或实施任务。",
  ].join("\n\n")
}

export function createTodoSessions({ server, sessions, tabs, timeline, toast, changed, todos }) {
  const busy = new Set()
  // 仅失败的请求保留在窗口内。重试沿用服务端的幂等 ID，成功后立即释放。
  const pending = new Map()

  async function openSource({ serverId, sessionId, messageId }) {
    if (!serverId || !sessionId || !messageId) {
      toast.Error("无法定位原对话", "这条待办缺少来源信息")
      return
    }
    try {
      const path = `/api/session/${encodeURIComponent(sessionId)}/message/${encodeURIComponent(messageId)}`
      const res = await server.RequestAsync("GET", path, undefined, { server: serverId })
      if (!res.ok || res.json?.data?.id !== messageId) {
        throw new Error(res.status === 404 ? "原会话或消息已不存在" : "无法读取来源消息，请检查服务器连接")
      }
      if (!tabs.Open({ server: serverId, sessionId, focus: true })) throw new Error("无法打开来源会话")
      const locate = () => timeline.ScrollToMessage(sessionId, messageId, { highlight: true })
      if (locate()) return
      // 未加载的会话需要等 Desktop 注册后才能定位，避免跳到最新消息。
      const connection = sessions.RoutedChanged.Connect(session => {
        if (!session) return
        connection.Disconnect()
        if (session.id === sessionId && session.serverId === serverId && !locate()) {
          toast.Error("无法定位原消息", "请在会话加载完成后重试")
        }
      })
      task.delay(8, () => {
        if (!connection.Connected) return
        connection.Disconnect()
        toast.Error("无法定位原消息", "加载来源会话超时，请重试")
      })
    } catch (error) {
      toast.Error("无法定位原对话", error.message)
    }
  }

  async function start(id) {
    if (busy.has(id)) return
    const prior = pending.get(id)
    const todo = todos.list().find(item => item.id === id)
    if (!todo) return
    const { serverId, projectId, directory } = todo.source
    if (!serverId || !directory) {
      toast.Error("无法创建新对话", "缺少项目目录或服务器信息，无法确定工作环境")
      return
    }
    busy.add(id)
    changed.Fire()
    const options = { server: serverId }
    try {
      const env = await server.RequestAsync("GET", `/api/location?location%5Bdirectory%5D=${encodeURIComponent(directory)}`, undefined, options)
      if (!env.ok || env.json?.directory !== directory || !env.json.project?.id || (projectId && env.json.project.id !== projectId)) {
        throw new Error(`项目不可用或归属已变化，请检查服务器和工作目录：${directory}`)
      }
      if (!prior) {
        const token = `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`
        pending.set(id, { sessionId: `ses_compass${token}`, messageId: `msg_compass${token}`, created: false, sent: false })
      }
      const request = pending.get(id)
      const path = `/api/session/${request.sessionId}`
      const result = request.created
        ? await server.RequestAsync("GET", path, undefined, options)
        : await server.RequestAsync("POST", "/api/session", {
            id: request.sessionId, title: todo.title, location: { directory },
          }, options)
      if (request.created && result.status === 404) {
        pending.delete(id)
        throw new Error("之前创建的对话已不存在，请重新创建")
      }
      const session = result.json?.data
      if (!result.ok || session?.id !== request.sessionId) throw new Error(result.error || "无法访问新对话，请重试")
      if (session.parentID || session.location?.directory !== directory || session.projectID !== env.json.project?.id) {
        pending.delete(id)
        throw new Error("新对话的项目环境与待办不符，未发送任务内容")
      }
      request.created = true
      if (!request.sent) {
        const sent = await server.RequestAsync("POST", `${path}/prompt`, {
          id: request.messageId, text: handoffPrompt(todo), resume: true,
        }, options)
        if (!sent.ok || sent.json?.data?.id !== request.messageId) throw new Error(sent.error || "未收到初始消息的发送确认")
        request.sent = true
      }
      if (!tabs.Open({ server: serverId, sessionId: request.sessionId, focus: true })) throw new Error("无法切换到新对话")
      pending.delete(id)
    } catch (error) {
      const request = pending.get(id)
      toast.Show({
        variant: "error", duration: 12,
        title: request?.sent ? "已发送，打开对话失败" : request?.created ? "已创建对话，发送待办失败" : "创建新对话失败",
        description: error.message,
        // 旧通知可能在面板中重试成功后仍可点击。
        actions: [{ label: "重试", run: () => {
          if (pending.get(id) === request) return start(id)
        } }],
      })
    } finally {
      busy.delete(id)
      changed.Fire()
    }
  }

  return { openSource, start, busy, pending }
}
