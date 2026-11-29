// 所见即所得的 Markdown 编辑器（Milkdown Crepe）。存的仍是 Markdown，只在编辑页懒加载，读者不下载这部分代码。
import React, { useEffect, useRef } from 'react'
import { Crepe } from '@milkdown/crepe'
import '@milkdown/crepe/theme/common/style.css'
import '@milkdown/crepe/theme/frame.css'

export interface RichMarkdownEditorProps {
  /** 只在挂载时读取；外部要替换全文时请更换 key 重新挂载 */
  initialValue: string
  onChange: (markdown: string) => void
  /** 编辑器初始化后回报规范化的 Markdown（如列表符号统一），用来更新「未修改」的基准，避免一打开就显示有修改 */
  onReady?: (initialValue: string, normalized: string) => void
  /** 上传图片并返回公开地址；工具栏上传、粘贴、拖入图片都走这里。不提供时只能粘贴图片链接 */
  uploadImage?: (file: File) => Promise<string>
  /** 上传失败时调用（编辑器本身不显示错误） */
  onUploadError?: (message: string) => void
  disabled?: boolean
}

const zh = {
  [Crepe.Feature.Placeholder]: { text: '开始写作，输入 / 插入标题、列表、表格、代码块…', mode: 'block' as const },
  [Crepe.Feature.BlockEdit]: {
    textGroup: {
      label: '文本', text: { label: '正文' }, h1: { label: '一级标题' }, h2: { label: '二级标题' }, h3: { label: '三级标题' },
      h4: { label: '四级标题' }, h5: { label: '五级标题' }, h6: { label: '六级标题' }, quote: { label: '引用' }, divider: { label: '分隔线' },
    },
    listGroup: { label: '列表', bulletList: { label: '无序列表' }, orderedList: { label: '有序列表' }, taskList: { label: '任务列表' } },
    advancedGroup: { label: '更多', image: { label: '图片' }, codeBlock: { label: '代码块' }, table: { label: '表格' }, math: { label: '公式' } },
  },
  [Crepe.Feature.Toolbar]: { boldLabel: '加粗', italicLabel: '斜体', strikethroughLabel: '删除线', codeLabel: '行内代码', linkLabel: '链接', latexLabel: '公式' },
  [Crepe.Feature.TopBar]: {
    headingOptions: [
      { label: '正文', level: null }, { label: '标题 1', level: 1 }, { label: '标题 2', level: 2 }, { label: '标题 3', level: 3 }, { label: '标题 4', level: 4 },
    ],
  },
  [Crepe.Feature.CodeMirror]: { searchPlaceholder: '搜索语言', noResultText: '没有结果', copyText: '复制' },
}

export default function RichMarkdownEditor({ initialValue, onChange, onReady, uploadImage, onUploadError, disabled = false }: RichMarkdownEditorProps): JSX.Element {
  const root = useRef<HTMLDivElement>(null)
  const crepeRef = useRef<Crepe | null>(null)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const onReadyRef = useRef(onReady)
  onReadyRef.current = onReady
  const uploadRef = useRef({ uploadImage, onUploadError })
  uploadRef.current = { uploadImage, onUploadError }

  useEffect(() => {
    if (!root.current) return
    const crepe = new Crepe({
      root: root.current,
      defaultValue: initialValue,
      features: { [Crepe.Feature.TopBar]: true, [Crepe.Feature.AI]: false },
      featureConfigs: {
        ...zh,
        [Crepe.Feature.ImageBlock]: {
          inlineUploadButton: '上传图片', blockUploadButton: '上传图片',
          inlineUploadPlaceholderText: '或粘贴图片链接', blockUploadPlaceholderText: '或粘贴图片链接', blockCaptionPlaceholderText: '图片说明',
          onUpload: async (file: File) => {
            const { uploadImage: upload, onUploadError: report } = uploadRef.current
            try {
              if (!upload) throw new Error('当前不能上传图片，请粘贴图片链接')
              return await upload(file)
            } catch (e) {
              const message = e instanceof Error ? e.message : '图片上传失败'
              report?.(message)
              throw e
            }
          },
        },
      },
    })
    let live = false
    // 初始化过程中的更新不是用户编辑，忽略
    crepe.on(listener => { listener.markdownUpdated((_ctx, markdown) => { if (live) onChangeRef.current(markdown) }) })
    crepeRef.current = crepe
    // StrictMode 会立刻卸载再挂载：等 create 完成再 destroy，避免销毁未初始化的实例
    let disposed = false
    const ready = crepe.create().then(editor => {
      if (!disposed) { live = true; onReadyRef.current?.(initialValue, crepe.getMarkdown()) }
      return editor
    })
    return () => {
      disposed = true
      crepeRef.current = null
      void ready.then(() => crepe.destroy()).catch(() => undefined)
    }
    // initialValue 只在挂载时使用
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const crepe = crepeRef.current
    if (!crepe) return
    try { crepe.setReadonly(disabled) } catch { /* 尚未创建完成时忽略 */ }
  }, [disabled])

  return <div ref={root} className="blog-rich-editor" aria-label="富文本正文编辑器" />
}
