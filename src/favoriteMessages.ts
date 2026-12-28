// 导航只读用户消息。需要正文时，同一会话共享一个分页游标，只缓存收藏轮次。
function filesOf(message) {
  return (message.files || []).map(file => ({
    name: file.name || file.description || file.source?.uri || file.mime || "附件",
    image: file.mime?.startsWith("image/") && file.data ? `data:${file.mime};base64,${file.data}` : "",
    available: !!file.data,
  }))
}

function questionOf(message) {
  return { text: message.text || "", files: filesOf(message) }
}

export function favoriteText(turn) {
  const user = [turn.text, ...turn.files.map(file => `附件：${file.name}`)].filter(Boolean).join("\n\n")
  return [`用户：\n${user}`, ...turn.replies.map(reply => `Agent：\n${reply.text}`)].join("\n\n")
}

export function createFavoriteMessages({ server, sessions, outline, changed }) {
  const histories = new Map()
  const queue = []
  let running = 0

  function invalidate(serverId, sessionId) {
    if (histories.delete(`${serverId}|${sessionId}`)) changed.Fire()
  }

  function enqueue(work, priority = false) {
    if (priority) queue.unshift(work)
    else queue.push(work)
    if (running >= 3) return
    running++
    task.defer(async () => {
      try {
        while (queue.length) await queue.shift()()
      } finally {
        running--
      }
    })
  }

  async function read(ref, suffix) {
    if (!ref.serverId) throw new Error("缺少来源服务器信息")
    const path = `/api/session/${encodeURIComponent(ref.sessionId)}${suffix}`
    const res = await server.RequestAsync("GET", path, undefined, { server: ref.serverId })
    if (res.status === 404) throw new Error("原会话或消息已不存在")
    if (!res.ok || !res.json?.data) throw new Error("无法读取原对话，请检查服务器连接后重试")
    return res.json
  }

  function entries(refs) {
    const liveSessions = new Map()
    const keys = new Set(refs.map(ref => ref.key))
    for (const [key, history] of histories) {
      for (const [id, item] of history.items) if (!keys.has(item.key)) history.items.delete(id)
      if (!history.items.size) histories.delete(key)
    }
    return refs.map(ref => {
      const key = `${ref.serverId}|${ref.sessionId}`
      let history = histories.get(key)
      if (!liveSessions.has(key)) liveSessions.set(key, sessions.Get(ref.sessionId, ref.serverId))
      const live = liveSessions.get(key)
      if (!history) {
        history = { key, items: new Map(), session: live, version: live?.busy ? null : live?.messagesVersion }
        histories.set(key, history)
        if (!live) enqueue(async () => {
          if (histories.get(key) !== history) return
          try {
            const { data } = await read(ref, "")
            history.session = {
              id: data.id, serverId: ref.serverId, projectId: data.projectID, directory: data.location?.directory,
              title: data.title, providerId: data.model?.providerID, modelId: data.model?.id, variant: data.model?.variant,
            }
          } catch (error) {
            history.error = error.message
          }
          changed.Fire()
        })
      }
      if (live) {
        history.session = live
        history.error = ""
        if (!live.busy && history.version !== live.messagesVersion) {
          history.version = live.messagesVersion
          history.scan = null
          for (const item of history.items.values()) {
            if (item.turn?.last || item.turn?.incomplete) item.turn = null
          }
        }
      }
      let item = history.items.get(ref.messageId)
      if (!item) {
        const cached = outline.cachedQuestion(ref)
        item = { ...ref, preview: cached?.title || cached?.attachments?.join("、"), history }
        history.items.set(ref.messageId, item)
        // 新收藏可能位于已扫描页之前，重新建立游标，保留其他已加载正文。
        history.scan = null
        if (!item.preview) enqueue(async () => {
          if (item.question || history.error || histories.get(key) !== history || history.items.get(ref.messageId) !== item) return
          try {
            const { data } = await read(ref, `/message/${encodeURIComponent(ref.messageId)}`)
            if (data.id !== ref.messageId || data.type !== "user") throw new Error("收藏的原始消息已不存在")
            item.question = questionOf(data)
          } catch (error) {
            if (!item.turn) item.error = error.message
          }
          changed.Fire()
        })
      }
      return item
    })
  }

  function ensure(item, priority = false) {
    const history = item.history
    if (item.turn || item.error || history.error) return
    item.requested = true
    if (history.loading) return
    history.loading = true
    enqueue(async () => {
      try {
        const requested = () => [...history.items.values()].filter(entry => entry.requested && !entry.turn && !entry.error)
        while (requested().length && histories.get(history.key) === history) {
          const scan = history.scan ??= { seq: 0, query: "order=asc", current: null }
          const page = await read(item, `/message?limit=100&${scan.query}`)
          if (scan !== history.scan) continue
          if (!Array.isArray(page.data)) throw new Error("无法读取原对话记录")
          for (const message of page.data) {
            if (message.type === "user") {
              finishTurn(history, scan, false)
              scan.seq++
              const entry = history.items.get(message.id)
              if (entry && !entry.turn) {
                entry.question = questionOf(message)
                scan.current = { ...entry.question, id: message.id, seq: scan.seq, replies: [], incomplete: false }
              }
            } else if (message.type === "assistant" && scan.current) {
              const text = (message.content || []).filter(part => part.type === "text").map(part => part.text).join("\n")
              if (text.trim()) scan.current.replies.push({ id: message.id, text })
              scan.current.incomplete = !!message.error || !message.time?.completed || message.finish === "tool-calls"
            }
          }
          const next = page.cursor?.next
          if (!next) {
            finishTurn(history, scan, true)
            for (const missing of requested()) missing.error = "收藏的原始消息已不存在"
            history.scan = null
            break
          }
          const query = `cursor=${encodeURIComponent(next)}`
          if (scan.query === query) throw new Error("原对话分页读取失败，请重试")
          scan.query = query
          changed.Fire()
        }
      } catch (error) {
        for (const entry of history.items.values()) {
          if (entry.requested && !entry.turn) entry.error = error.message
        }
      } finally {
        history.loading = false
        changed.Fire()
      }
    }, priority)
  }

  return { entries, ensure, invalidate }
}

function finishTurn(history, scan, last) {
  if (!scan.current) return
  const item = history.items.get(scan.current.id)
  if (item) {
    item.turn = { ...scan.current, last }
    item.error = undefined
    item.requested = false
  }
  scan.current = null
}
