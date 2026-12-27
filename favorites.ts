const STORE_NAME = "favorites"

export function favoriteKey(serverId, sessionId, messageId) {
  return `${serverId || ""}|${sessionId || ""}|${messageId || ""}`
}


export function parseFavoriteKey(key) {
  const raw = String(key == null ? "" : key)
  const parts = raw.split("|")
  if (parts.length < 3) return null
  const messageId = parts.pop()
  const sessionId = parts.pop()
  const serverId = parts.join("|")
  if (!sessionId || !messageId) return null
  return { key: raw, serverId, sessionId, messageId }
}

export function createFavorites(store) {
  const value = store.Value(STORE_NAME, [])

  // 旧记录是按收藏顺序追加的字符串。只对新增记录补充时间，不重写旧引用。
  function records() {
    const raw = value.Get()
    return Array.isArray(raw) ? raw : []
  }

  function keyOf(item) {
    return typeof item === "string" ? item : item?.key
  }

  function list() {
    return records().map(keyOf).filter(Boolean)
  }

  function entries() {
    return records().flatMap(item => {
      const ref = parseFavoriteKey(keyOf(item))
      return ref ? [{ ...ref, createdAt: typeof item.createdAt === "number" ? item.createdAt : 0 }] : []
    })
  }

  function has(key) {
    return !!key && list().includes(key)
  }

  function remove(key) {
    value.Set(records().filter(item => keyOf(item) !== key))
  }

  function toggle(key) {
    if (!key) return false
    if (has(key)) {
      remove(key)
      return false
    }
    value.Set([...records(), { key, createdAt: Date.now() }])
    return true
  }

  return { has, toggle, list, entries, remove, version: () => value.Version(), changed: value.Changed }
}
