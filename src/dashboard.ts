import ui from "@opencode/ui"
import { projectKey } from "./todos"
import { adjacentKey, navigationGroups } from "./navigation"

const types = [
  { id: "all", label: "全部" },
  { id: "todos", label: "待办" },
  { id: "favorites", label: "收藏" },
]

// 与搜索框一致：左留白 7 点、图标占 16 点、间隔 5 点，文字从第 28 点开始。
const navRow = { w: "full", minW: 0, h: 30, shrink: false, align: "center", pl: 7, pr: 6, gap: 5, radius: 6 } as const
// 参考客户端 sidebar：单条记录 28 高；条目之间留出更明显的呼吸间距。
const itemRow = { ...navRow, h: 28, pl: 2, radius: 6 } as const
const projectIconSize = 16
const guideWidth = 1
// 引导线中心对准项目图标中心，子项的间距从线的右边缘算起。
const guideLeft = navRow.pl + (projectIconSize - guideWidth) / 2

export function createDashboard({ search, store, todos, favorites, messages, changed, todoDetail, favoriteDetail, server, images }) {
  const filter = store.Value("dashboard-filter", { type: "all" })
  filter.Changed.Connect(() => changed.Fire())
  favorites.changed.Connect(() => changed.Fire())
  if (search.Text()) search.SetText("")
  search.Changed.Connect(() => changed.Fire())
  const collapsed = new Set()
  const projectIcons = new Map()
  let selected = ""
  let showDetail = false
  let previous = []

  function select(item) {
    if (item.todo && todoDetail.editing()?.id === item.todo.id) return
    return todoDetail.leave(() => {
      selected = item.key
      showDetail = true
    })
  }

  function row(item) {
    const active = item.key === selected
    const completed = item.todo?.completed
    const description = item.entry ? "收藏" : completed ? "已完成" : "未完成"
    return ui.row({
      ...itemRow, key: item.key,
      selected: active, hover: "surface-hover", press: "surface-press", role: "button", focusable: true,
      label: `${description}：${item.title}`, help: item.title, onPress: () => select(item),
    }, [
      ui.box({ w: 16, h: 16, center: true, shrink: false }, [
        item.entry ? ui.icon("bookmark", { size: 13, color: "accent", shrink: false })
          : completed ? ui.icon("circle-check", { size: 13, color: "status-success", shrink: false })
          : ui.box({ w: 12, h: 12, radius: 6, border: "icon-weak", shrink: false }),
      ]),
      ui.text(item.title, { grow: 1, minW: 0, size: 13, noWrap: true, fadeOut: true,
        color: active ? "text-strong" : completed ? "text-weak" : "text-base" }),
    ])
  }

  function projectAvatar({ serverId, projectId, label }) {
    // 每台服务器只查一次图标；加载期间及没有图标的项目使用相同尺寸的首字母。
    if (serverId && projectId && !projectIcons.has(serverId)) {
      const icons = new Map()
      projectIcons.set(serverId, icons)
      task.defer(async () => {
        const res = await server.RequestAsync("GET", "/api/project", undefined, { server: serverId })
        if (!res.ok || !Array.isArray(res.json)) return
        for (const project of res.json) {
          const src = project.icon?.override || project.icon?.url
          if (src?.startsWith("data:image/")) icons.set(project.id, src)
        }
        changed.Fire()
      })
    }
    const src = projectIcons.get(serverId)?.get(projectId)
    if (src) {
      const image = images.Load(src, { maxSize: 48 })
      if (images.State(image).status === "loaded") {
        return ui.image({ image, w: projectIconSize, h: projectIconSize, shrink: false, fit: "contain", radius: 4 })
      }
    }
    return ui.box({ w: projectIconSize, h: projectIconSize, radius: 4, shrink: false, center: true, fill: "surface-2", border: "avatar-ring" }, [
      ui.text([...label][0].toUpperCase(), { size: 10, weight: "semibold", color: "text-base", noWrap: true }),
    ])
  }

  function projectGroup(group) {
    const open = !collapsed.has(group.key)
    const count = group.items.length
    return ui.col({ key: group.key, w: "full", minW: 0, shrink: false, gap: 4 }, [
      ui.row({
        ...navRow, key: `project:${group.key}`,
        role: "button", focusable: true, hoverGroup: true, hover: "surface-hover", press: "surface-press", radius: 5,
        label: `${open ? "折叠" : "展开"}${group.label}，${count} 条`, help: group.label,
        onPress: () => {
          if (open) collapsed.add(group.key)
          else collapsed.delete(group.key)
          changed.Fire()
        },
      }, [
        projectAvatar(group),
        ui.text(group.label, { minW: 0, shrink: true, size: 13, noWrap: true, truncate: true, color: "text-muted" }),
        ...(!open ? [ui.box({ minW: 14, h: 14, px: 4, radius: 7, center: true, shrink: false, fill: "surface-2" }, [
          ui.text(String(count), { size: 10, color: "text-weak", tabular: true, noWrap: true }),
        ])] : []),
        ui.spacer(),
        ui.icon(open ? "chevron-down" : "chevron-right", { size: 12, color: "icon-weak", revealOnHover: true, shrink: false }),
      ]),
      ...(open ? [ui.row({ key: "items", w: "full", minW: 0, shrink: false, align: "stretch", pl: guideLeft, gap: 8 }, [
        ui.box({ w: guideWidth, my: 2, shrink: false, fill: "border-weak" }),
        ui.col({ grow: 1, minW: 0, gap: 6 }, group.items.map(row)),
      ])] : []),
    ])
  }

  function navigation(result, width, empty) {
    const { type } = filter.Get()
    const hint = result.searching ? "正在搜索收藏原文…"
      : result.unavailable ? "部分原对话不可用，搜索结果可能不完整。" : !result.groups.length ? empty : ""
    return ui.col({ key: "navigation", w: width, h: "full", minH: 0, shrink: false, gap: 8, pad: 8, clip: true }, [
      ui.field({ key: "search", w: "full", h: 32, multiline: false, editor: search, icon: "magnifying-glass", clearable: true,
        variant: "filter", placeholder: "搜索…", label: "搜索待办和收藏对话", shrink: false }),
      // Tab 按搜索框外沿对齐，项目名按搜索文字的起点对齐。
      ui.col({ key: "navigation-content", w: "full", grow: 1, minH: 0, minW: 0, px: 8, gap: 8 }, [
        ui.tabs({ key: "type", w: "full", shrink: false, label: "内容类型", variant: "pill", size: "small",
          items: types, value: type, onChange: ({ value }) => todoDetail.leave(() => filter.Set({ type: value })) }),
        ui.col({ key: "list", w: "full", minW: 0, grow: 1, minH: 0, scrollY: true, gap: 12 }, [
          ...result.groups.map(projectGroup),
          ...(hint ? [ui.text(hint, { size: 12, color: "text-weak", textAlign: "center", wrap: true, pt: 12 })] : []),
        ]),
      ]),
    ])
  }

  function detail(item, visible, narrow, width) {
    const back = narrow ? [ui.iconButton({ key: "back", icon: "arrow-left", label: "返回列表", help: "返回列表",
      size: "small", variant: "ghost", onPress: () => todoDetail.leave(() => { showDetail = false }) })] : []
    const px = width < 380 ? 10 : 18
    const onRemove = all => {
      selected = all ? visible.find(other => other.entry)?.key || "" : adjacentKey(visible, item.key)
      if (!selected) showDetail = false
    }
    const remove = () => {
      onRemove(false)
      favorites.remove(item.entry.key)
    }
    const content = item.todo
      ? todoDetail.render(item.todo, onRemove)
      : favoriteDetail.render(item.entry, remove)
    return ui.col({ key: "document", grow: 1, minW: 0, minH: 0, h: "full", clip: true }, [
      ui.row({ key: "tools", w: "full", h: 44, px, gap: 6, align: "center", shrink: false }, [...back, ...content.tools]),
      ui.col({ key: `content-${item.key}`, grow: 1, minH: 0, minW: 0, w: "full", scrollY: !todoDetail.editing(),
        px, pt: 8, pb: 18, gap: 12 }, content.body),
      ui.divider(),
      ui.row({ key: "actions", w: "full", h: 54, px, gap: 6, align: "center", shrink: false }, content.actions),
    ])
  }

  function render(width) {
    const narrow = width < 480
    const left = Math.min(320, Math.max(166, Math.round(width * 0.30)))
    const { type } = filter.Get()
    const query = search.Text().trim()
    const list = todos.list()
    const refs = favorites.entries()
    const entries = type === "todos" ? [] : messages.entries(refs)
    const result = navigationGroups({ todos: list, entries, type, query, messages })
    const visible = result.groups.filter(group => !collapsed.has(group.key)).flatMap(group => group.items)
    const editing = todoDetail.editing()
    const active = visible.find(item => item.key === selected)
    // 其他入口也可以取消收藏。仅在记录消失时选相邻项，普通筛选回到首项。
    const removed = !active && previous.some(item => item.key === selected) && selected.startsWith("favorite:")
      && !refs.some(ref => `favorite:${ref.key}` === selected)
    const neighbor = removed ? adjacentKey(previous, selected) : ""
    const current = editing ? { key: `todo:${editing.id}`, todo: editing }
      : active || visible.find(item => item.key === neighbor) || visible[0]
    selected = current?.key || ""
    previous = visible
    const show = current && (!narrow || showDetail || editing)
    const empty = !list.length && !refs.length ? "还没有待办或收藏对话" : result.searching ? "正在搜索收藏原文…"
      : result.groups.length ? "展开项目并选择一条记录" : query ? "没有匹配的内容"
      : type === "favorites" ? "还没有收藏对话" : type === "todos" ? "没有符合条件的待办" : "没有符合条件的内容"
    return ui.row({ key: "workspace", w: "full", grow: 1, minH: 0, minW: 0, clip: true }, [
      ...(!narrow || !show ? [navigation(result, narrow ? "full" : left, empty)] : []),
      ...(!narrow ? [ui.divider({ vertical: true })] : []),
      ...(show ? [detail(current, visible, narrow, narrow ? width : width - left)]
        : narrow ? [] : [ui.col({ grow: 1, minW: 0, h: "full", center: true, pad: 20, gap: 10 }, [
          ui.icon("compass", { size: 24, color: "icon-weak" }),
          ui.text(empty, { size: 14, weight: "medium", color: "text-base", wrap: true, textAlign: "center" }),
          ...(!list.length && !refs.length ? [ui.text("右键会话消息，选择「提取待办」或「收藏对话」。", { size: 12, color: "text-weak", wrap: true })] : []),
        ])]),
    ])
  }

  function reveal(todo) {
    return todoDetail.leave(() => {
      search.SetText("")
      filter.Set({ type: "todos" })
      if (!todo) return
      collapsed.delete(projectKey(todo.source))
      selected = `todo:${todo.id}`
      showDetail = true
    })
  }

  return { render, reveal }
}
