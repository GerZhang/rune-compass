import ui from "@opencode/ui"
import { DEFAULT_EXTRACT_PROMPT, PROMPT_PLACEHOLDER } from "./todos"

const STORE_NAME = "preferences"

export function createSettings({ store, changed, toast, editor }) {
  const value = store.Value(STORE_NAME, "")

  function effectivePrompt() {
    const raw = value.Get()
    return typeof raw === "string" && raw.trim() ? raw : DEFAULT_EXTRACT_PROMPT
  }

  function setEditor(text) {
    if (editor.Text() === text) return
    syncing = true
    editor.SetText(text)
    syncing = false
  }

  let syncing = false
  setEditor(effectivePrompt())

  editor.Changed.Connect(() => {
    if (!syncing) changed.Fire()
  })

  value.Changed.Connect(() => {
    setEditor(effectivePrompt())
    changed.Fire()
  })

  function notify(title) {
    if (!toast) return
    if (typeof toast.Show === "function") toast.Show({ variant: "success", title, duration: 4 })
    else if (typeof toast.Success === "function") toast.Success(title)
  }

  function prompt() {
    return effectivePrompt()
  }

  function save(nextText) {
    const raw = String(nextText == null ? editor.Text() : nextText)
    const custom = raw.trim() ? raw : ""
    if (!custom) setEditor(DEFAULT_EXTRACT_PROMPT)
    value.Set(custom)
    changed.Fire()
    notify("已保存提取提示词")
  }

  function reset() {
    setEditor(DEFAULT_EXTRACT_PROMPT)
    value.Set("")
    changed.Fire()
    notify("已恢复默认提取提示词")
  }

  const page = {
    id: "compass",
    title: "Compass",
    description: "配置会话速览与待办提取",
    icon: "compass",
    entries: [
      {
        id: "extract-prompt",
        title: "提取提示词",
        description: "右键 AI 回复提取待办时使用的提示词模板",
        keywords: "待办 提示词 prompt 提取 todo compass 对话导航",
      },
    ],
    render: (view) => view.Memo("compass-settings", `${value.Version()}:${editor.Version()}:${changed.Version()}`, () => {
      const saved = effectivePrompt()
      const draft = editor.Text()
      const dirty = draft !== saved
      const saveDraft = () => save(editor.Text())
      return ui.col({ w: "full", gap: 16 }, [
        ui.settingsList({ title: "待办提取" }, [
          ui.settingsRow({
            id: "extract-prompt",
            title: "提取提示词",
            description: `用 ${PROMPT_PLACEHOLDER} 指定目标回复的位置，省略时自动追加。提取时会附上该回复之前的讨论，并统一要求输出标题和 Markdown 详情。`,
          }, ui.button({
            key: "reset-prompt",
            text: "恢复默认",
            variant: "ghost-muted",
            size: "small",
            label: "恢复默认提取提示词",
            onPress: reset,
          })),
        ]),
        ui.col({ key: "prompt-editor", w: "full", gap: 8 }, [
          ui.field({
            key: "extract-prompt-field",
            editor,
            multiline: true,
            minH: 260,
            maxH: 420,
            h: 300,
            w: "full",
            placeholder: "输入待办提取提示词",
            label: "提取提示词",
          }),
          ui.row({ key: "prompt-footer", w: "full", gap: 8, align: "center" }, [
            ui.text(`${draft.length} 字`, { key: "count", size: 11, color: "text-weaker", tabular: true, noWrap: true }),
            ...(dirty ? [ui.text("有未保存的修改", { key: "dirty", size: 11, color: "text-weak", noWrap: true })] : []),
            ui.spacer(),
            ui.button({
              key: "save-prompt",
              text: "保存",
              variant: "primary",
              size: "small",
              disabled: !dirty,
              label: "保存提取提示词",
              onPress: saveDraft,
            }),
          ]),
        ]),
      ])
    }),
  }

  return { prompt, save, reset, page }
}
