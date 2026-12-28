// 对话轮次：把服务端消息历史与时间线回合合并成「问题 + 回答」列表，供导航使用。

export function oneLine(text, max = 300) {
  const clean = (text || "").trim().replace(/\s+/g, " ")
  return clean.length > max ? `${clean.slice(0, max)}…` : clean
}

export function firstLine(text, max = 300) {
  const line = String(text || "").split(/\r?\n/).map((part) => part.trim()).find(Boolean) || ""
  return oneLine(line, max)
}

export function summarizeAnswer(text, max = 1600) {
  const raw = String(text || "").trim()
  if (!raw) return ""
  const plain = raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(?:#{1,6}|[-*+]\s|\d+[.)]\s|>\s?)/gm, "")
    .replace(/[*_~]{1,3}/g, "")
    .replace(/\s+/g, " ")
    .trim()
  return plain.length > max ? `${plain.slice(0, max)}…` : plain
}

function messageHasError(msg) {
  if (!msg || typeof msg !== "object") return false
  if (msg.error || msg.isError || msg.status === "error") return true
  if (msg.info && (msg.info.error || msg.info.status === "error")) return true
  const content = Array.isArray(msg.content) ? msg.content : Array.isArray(msg.info?.content) ? msg.info.content : []
  return content.some((part) => part && typeof part === "object" && (part.type === "error" || part.type === "tool-error" || part.state?.status === "error"))
}

function attachmentNames(msg) {
  if (!msg || typeof msg !== "object") return []
  const names = []
  const seen = new Set()
  const allowed = new Set(["file", "image", "attachment", "document", "pdf"])
  const push = (value) => {
    if (typeof value !== "string") return
    const name = value.trim()
    if (!name || seen.has(name) || names.length >= 8) return
    seen.add(name)
    names.push(name)
  }
  const scan = (list) => {
    if (!Array.isArray(list)) return
    for (const part of list) {
      if (names.length >= 8) return
      if (typeof part === "string") {
        push(part)
        continue
      }
      if (!part || typeof part !== "object") continue
      const type = typeof part.type === "string" ? part.type.toLowerCase() : ""
      if (type && !allowed.has(type)) continue
      push(part.filename || part.name || part.path || part.source?.path || part.file || part.title)
    }
  }
  scan(msg.content)
  scan(msg.parts)
  scan(msg.attachments)
  scan(msg.files)
  if (msg.info && typeof msg.info === "object") {
    scan(msg.info.content)
    scan(msg.info.parts)
  }
  return names
}

export function createOutline({ timeline, server, onChange, countChanged }) {
  const histories = new Map()
  let active = null

  // 历史分页和实时消息可能重叠。只在事件中读取 Timeline，避免让 Header 订阅回答正文。
  function updateCount(state) {
    let count = state.questions.size
    for (const id of state.liveIds) if (!state.questions.has(id)) count++
    if (state.count === count) return
    state.count = count
    if (state === active) countChanged.Fire()
  }

  function timelineChanged() {
    if (!active) return
    active.liveIds.clear()
    for (const turn of timeline.Turns(active.id)) {
      if (turn.role === "user" && turn.messageId) active.liveIds.add(turn.messageId)
    }
    updateCount(active)
    onChange()
  }

  function startLoad(session, state) {
    const load = async (type, apply) => {
      const path = `/api/session/${encodeURIComponent(session.id)}/message?type=${type}&limit=100&`
      const seen = new Set()
      let query = "order=asc"
      try {
        while (histories.get(session.id) === state) {
          const res = await server.RequestAsync("GET", path + query, undefined, { server: session.serverId })
          if (histories.get(session.id) !== state || !res.ok || !Array.isArray(res.json?.data)) return
          const before = seen.size
          for (const msg of res.json.data) {
            if (!msg.id || seen.has(msg.id)) continue
            seen.add(msg.id)
            apply(msg)
          }
          if (seen.size === before) return
          if (type === "user") updateCount(state)
          onChange()
          const next = res.json.cursor?.next
          if (!next) return
          query = "cursor=" + encodeURIComponent(next)
        }
      } catch {
        // The desktop timeline remains usable while the server is offline.
      }
    }
    task.spawn(async () => {
      await Promise.all([
        load("user", (msg) => {
          if (msg.type !== "user") return
          const text = String(msg.text || "")
          state.questions.set(msg.id, {
            id: msg.id,
            messageId: msg.id,
            text: text.slice(0, 512),
            title: oneLine(text, 600),
            attachments: attachmentNames(msg),
            timestamp: msg.time?.created || 0,
          })
        }),
        load("assistant", (msg) => {
          if (msg.type !== "assistant") return
          const parts = Array.isArray(msg.content)
            ? msg.content.filter(c => c && c.type === "text" && typeof c.text === "string" && c.text.trim()).map(c => c.text)
            : []
          const text = (parts.length > 0 ? parts.join("\n") : (msg.text || "")).trim()
          if (!text && !messageHasError(msg)) return
          state.replies.push({
            id: msg.id,
            text: text.slice(0, 2000),
            summary: summarizeAnswer(text),
            error: messageHasError(msg),
            timestamp: msg.time?.created || 0,
          })
        }),
      ])
      if (histories.get(session.id) === state) {
        state.loading = false
        onChange()
      }
    })
  }

  function loadQuestions(session) {
    if (!session?.id) {
      active = null
      onChange()
      return
    }
    const state = { id: session.id, serverId: session.serverId, questions: new Map(), liveIds: new Set(), count: null, replies: [], loading: true }
    histories.set(session.id, state)
    active = state
    timelineChanged()
    startLoad(session, state)
  }

  function cachedQuestion(ref) {
    const history = histories.get(ref.sessionId)
    if (history?.serverId !== ref.serverId) return null
    return history.questions.get(ref.messageId)
  }

  function questionsFor(sessionId) {
    const history = histories.get(sessionId)
    const activeMessage = timeline.ActiveMessage()
    const turns = timeline.Turns(sessionId)
    const answers = new Map()
    const answerIds = new Map()
    let lastUserId = null
    for (const turn of turns) {
      if (turn.role === "user") {
        lastUserId = turn.messageId
        continue
      }
      if (turn.role !== "assistant" || !lastUserId) continue
      const text = summarizeAnswer(turn.text, 1600)
      if (!text) continue
      answers.set(lastUserId, text)
      if (turn.messageId) answerIds.set(lastUserId, turn.messageId)
    }
    const byId = new Map()
    if (history?.id === sessionId) {
      for (const question of history.questions.values()) byId.set(question.messageId, question)
    }
    for (const turn of turns) {
      if (turn.role !== "user" || !turn.messageId || byId.has(turn.messageId)) continue
      byId.set(turn.messageId, {
        id: turn.messageId,
        messageId: turn.messageId,
        text: turn.text || "",
        title: oneLine(turn.text || "", 600),
        attachments: [],
        timestamp: turn.timestamp || 0,
      })
    }
    const questions = Array.from(byId.values()).sort((a, b) => a.timestamp - b.timestamp)
    for (const question of questions) {
      question.title = question.title || oneLine(question.text || "", 600)
      question.answer = ""
      question.replyIds = []
      question.hasError = false
      if (!Array.isArray(question.attachments)) question.attachments = []
    }
    if (history?.id === sessionId && history.replies.length > 0) {
      const replies = history.replies.slice().sort((a, b) => a.timestamp - b.timestamp)
      let r = 0
      for (let i = 0; i < questions.length; i++) {
        const q = questions[i]
        const nextAt = i + 1 < questions.length ? questions[i + 1].timestamp : Infinity
        while (r < replies.length && replies[r].timestamp < q.timestamp) r++
        let answer = ""
        let j = r
        const replyIds = []
        let hasError = false
        while (j < replies.length && replies[j].timestamp < nextAt) {
          const reply = replies[j]
          if (reply.id) replyIds.push(reply.id)
          if (reply.error) hasError = true
          if (reply.text) answer = reply.summary || summarizeAnswer(reply.text)
          j++
        }
        if (answer) q.answer = answer
        if (replyIds.length > 0) q.replyIds = replyIds
        if (hasError) q.hasError = true
      }
    }
    for (const question of questions) {
      if (!question.answer) question.answer = answers.get(question.messageId) || ""
      const fallbackId = answerIds.get(question.messageId)
      if (fallbackId && !question.replyIds.includes(fallbackId)) question.replyIds.push(fallbackId)
    }
    let activeIndex = questions.findIndex(q => q.messageId === activeMessage)
    if (activeIndex < 0) {
      const anchor = turns.find(turn => turn.messageId === activeMessage)
      if (anchor) {
        for (let i = questions.length - 1; i >= 0; i--) {
          if (questions[i].timestamp <= anchor.timestamp) { activeIndex = i; break }
        }
      }
    }
    return { questions, activeIndex }
  }

  function loadingFor(sessionId) {
    return !!histories.get(sessionId)?.loading
  }

  function headerSummary(sessionId) {
    countChanged.Version()
    const state = histories.get(sessionId)
    return { id: sessionId, serverId: state?.serverId, total: state?.count || 0 }
  }

  return { loadQuestions, timelineChanged, headerSummary, cachedQuestion, questionsFor, loadingFor }
}
