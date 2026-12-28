import React, { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Check, Code2, ExternalLink, Eye, Globe2, ImagePlus, Lock, Settings2, Trash2, Type, X } from 'lucide-react'
import { Page } from '../components/ui'
import { publishedPosts, type BlogEntry } from '../features/blog/catalog'
import { BlogCloudError, blogCloudApi, uploadBlogImage, useBlogOwner, type BlogCloudApi } from '../features/blog/cloud'
import { fieldsError, normalizeFields, type BlogVisibility, type CloudPost, type CloudPostFields } from '../features/blog/cloudTypes'
import { renderBlogMarkdown } from '../features/blog/markdown'
import { UnlockForm } from '../features/blog/OwnerBar'
import NotFound from './NotFound'
import '../styles/blog.css'

const RichMarkdownEditor = lazy(() => import('../features/blog/RichMarkdownEditor'))

type Mode = 'rich' | 'source' | 'preview'
type Form = { title: string; slug: string; summary: string; category: string; tags: string[]; visibility: BlogVisibility; content: string }

const CATEGORIES = ['投资', 'AI', '生活']
/** 与 /blog 下的固定页面冲突的链接名 */
const RESERVED = new Set(['write', 'edit', 'new'])
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

function defaultSlug(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `post-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`
}
/** 英文标题直接转链接名；中文标题保持原链接名，交给作者自己改 */
function slugFromTitle(title: string): string {
  return title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9\s-]/g, '').trim().replace(/[\s-]+/g, '-').replace(/^-|-$/g, '').slice(0, 80)
}
function splitTags(value: string): string[] {
  return value.split(/[,，、\s]+/).map(tag => tag.replace(/^#/, '').trim()).filter(Boolean)
}
function formOf(post: CloudPost): Form {
  return { title: post.title, slug: post.slug, summary: post.summary, category: post.category, tags: post.tags, visibility: post.visibility, content: post.content }
}
function fieldsOf(form: Form): CloudPostFields {
  return normalizeFields({ slug: form.slug, title: form.title, summary: form.summary, category: form.category, tags: form.tags, content: form.content, visibility: form.visibility })
}
const emptyForm = (): Form => ({ title: '', slug: defaultSlug(), summary: '', category: '投资', tags: [], visibility: 'private', content: '' })

function readDraft(key: string): Form | null {
  try {
    const value = JSON.parse(localStorage.getItem(key) || 'null')
    if (!value || typeof value.content !== 'string' || typeof value.title !== 'string') return null
    // 旧版草稿的标签是逗号分隔的字符串
    return { ...value, tags: Array.isArray(value.tags) ? value.tags : splitTags(String(value.tags || '')) } as Form
  } catch { return null }
}

/** 粗略字数：中文按字、英文按词，忽略代码块、图片与 Markdown 符号 */
export function countWords(markdown: string): number {
  const text = markdown.replace(/```[\s\S]*?```/g, ' ').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\]\([^)]*\)/g, ' ')
  const cjk = (text.match(/[㐀-鿿豈-﫿]/g) || []).length
  const words = (text.replace(/[㐀-鿿豈-﫿]/g, ' ').match(/[A-Za-z0-9][A-Za-z0-9'’-]*/g) || []).length
  return cjk + words
}

/** 随内容自动长高的多行输入框（标题、摘要） */
function AutoGrowTextarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>): JSX.Element {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    node.style.height = 'auto'
    node.style.height = `${node.scrollHeight}px`
  }, [props.value])
  return <textarea ref={ref} rows={1} {...props} />
}

function TagInput({ tags, onChange, disabled }: { tags: string[]; onChange: (tags: string[]) => void; disabled?: boolean }): JSX.Element {
  const [text, setText] = useState('')
  function commit(value = text) {
    const next = [...new Set([...tags, ...splitTags(value)])].slice(0, 10)
    if (next.length !== tags.length) onChange(next)
    setText('')
  }
  return <div className="blog-tags" onClick={event => (event.currentTarget.querySelector('input') as HTMLInputElement | null)?.focus()}>
    {tags.map(tag => <span key={tag} className="blog-tags__chip">#{tag}
      <button type="button" aria-label={`移除标签 ${tag}`} disabled={disabled} onClick={() => onChange(tags.filter(item => item !== tag))}><X size={12} aria-hidden="true" /></button>
    </span>)}
    {tags.length < 10 && <input aria-label="添加标签" value={text} disabled={disabled} placeholder={tags.length ? '' : '输入后按回车'} maxLength={30}
      onChange={event => /[,，、\s]/.test(event.target.value) ? commit(event.target.value) : setText(event.target.value)}
      onKeyDown={event => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); commit() }
        else if (event.key === 'Backspace' && !text && tags.length) onChange(tags.slice(0, -1))
      }}
      onBlur={() => commit()} />}
  </div>
}

export default function BlogEditor({ cloudApi = blogCloudApi, staticEntries = publishedPosts() }: { cloudApi?: BlogCloudApi; staticEntries?: BlogEntry[] }): JSX.Element {
  const { slug: editingSlug } = useParams()
  const navigate = useNavigate()
  const auth = useBlogOwner(cloudApi)
  const location = useLocation()
  /** 本页解锁过：口令中途失效时显示口令框而不是 404，草稿仍在本机 */
  const wasOwner = useRef(false)
  if (auth.owner) wasOwner.current = true
  const [original, setOriginal] = useState<CloudPost | null>(null)
  const [form, setForm] = useState<Form>(emptyForm)
  const [baseline, setBaseline] = useState<Form>(form)
  const [mode, setMode] = useState<Mode>('rich')
  const [editorKey, setEditorKey] = useState(0)
  const [loading, setLoading] = useState(!!editingSlug)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [draft, setDraft] = useState<Form | null>(null)
  const [slugTouched, setSlugTouched] = useState(!!editingSlug)
  const [uploading, setUploading] = useState(0)
  const [justSaved, setJustSaved] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const sourceRef = useRef<HTMLTextAreaElement>(null)
  const imageInput = useRef<HTMLInputElement>(null)
  /** 已在本页的文章链接：保存后改地址栏时不重新读取，避免编辑器重载 */
  const loadedSlug = useRef<string | null>(null)
  const draftKey = `blog-draft:${editingSlug || 'new'}`
  const dirty = JSON.stringify(form) !== JSON.stringify(baseline)
  const dirtyRef = useRef(dirty)
  dirtyRef.current = dirty
  const words = useMemo(() => countWords(form.content), [form.content])

  // 读取要编辑的文章
  useEffect(() => {
    if (!editingSlug || !auth.token) { setLoading(false); return }
    if (loadedSlug.current === editingSlug) { setLoading(false); return }
    let active = true
    setLoading(true)
    cloudApi.readOwn(editingSlug, auth.token).then(post => {
      if (!active) return
      const next = formOf(post)
      loadedSlug.current = post.slug
      setOriginal(post); setForm(next); setBaseline(next); setEditorKey(k => k + 1)
    }).catch(e => {
      if (!active) return
      if (e instanceof BlogCloudError && e.status === 401) auth.forget()
      setError(e instanceof BlogCloudError && e.status === 404 ? '没有找到这篇在线文章（构建时打包的文章需要改源码文件）' : e instanceof Error ? e.message : '文章读取失败')
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingSlug, auth.token, cloudApi])

  // 本机草稿：意外关页、断网时不丢稿
  useEffect(() => { setDraft(readDraft(draftKey)) }, [draftKey])
  useEffect(() => {
    if (!dirty) return
    const timer = setTimeout(() => { try { localStorage.setItem(draftKey, JSON.stringify(form)) } catch { /* 存储不可用 */ } }, 600)
    return () => clearTimeout(timer)
  }, [form, dirty, draftKey])
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirtyRef.current) { event.preventDefault(); event.returnValue = '' } }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])
  useEffect(() => {
    if (!justSaved) return
    const timer = setTimeout(() => setJustSaved(false), 2500)
    return () => clearTimeout(timer)
  }, [justSaved])

  // ⌘S / Ctrl+S 保存
  const saveRef = useRef<() => void>(() => undefined)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') { event.preventDefault(); saveRef.current() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const preview = useMemo(() => mode === 'preview' ? renderBlogMarkdown(form.content, import.meta.env.BASE_URL || '/', { layout: true }).html : '', [mode, form.content])
  const update = (patch: Partial<Form>) => setForm(previous => ({ ...previous, ...patch }))

  /** 上传一张图片并返回公开地址；口令失效时清掉口令 */
  async function uploadImage(file: File): Promise<string> {
    setUploading(n => n + 1)
    setError('')
    try {
      return await uploadBlogImage(file, auth.token, cloudApi)
    } catch (e) {
      if (e instanceof BlogCloudError && e.status === 401) auth.forget()
      throw e
    } finally {
      setUploading(n => n - 1)
    }
  }

  /** 源码模式：上传后在光标处插入 Markdown 图片语法 */
  async function insertImages(files: File[]) {
    const textarea = sourceRef.current
    const start = textarea?.selectionStart ?? form.content.length
    const end = textarea?.selectionEnd ?? start
    try {
      const urls = await Promise.all(files.map(uploadImage))
      // 不写 alt：富文本编辑器会把 alt 当作图片比例改写；图片说明可在富文本里加（存为 title）
      const snippet = urls.map(url => `![](${url})`).join('\n\n')
      setForm(previous => {
        const before = previous.content.slice(0, start), after = previous.content.slice(end)
        const lead = before && !before.endsWith('\n\n') ? (before.endsWith('\n') ? '\n' : '\n\n') : ''
        const tail = after && !after.startsWith('\n') ? '\n\n' : ''
        return { ...previous, content: `${before}${lead}${snippet}${tail}${after}` }
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : '图片上传失败')
    }
  }

  /** 编辑器只是改写了格式（内容没变）时，把规范化结果同时作为正文和基准 */
  function adoptNormalized(initial: string, normalized: string) {
    if (initial === normalized) return
    setBaseline(previous => previous.content === initial ? { ...previous, content: normalized } : previous)
    setForm(previous => previous.content === initial ? { ...previous, content: normalized } : previous)
  }

  function switchMode(next: Mode) {
    if (next === mode) return
    // 从源码切回富文本时用最新内容重新挂载编辑器
    if (next === 'rich') setEditorKey(k => k + 1)
    setMode(next)
  }
  function restoreDraft() {
    if (!draft) return
    setForm(draft); setEditorKey(k => k + 1); setDraft(null); setSlugTouched(true)
  }
  function discardDraft() {
    try { localStorage.removeItem(draftKey) } catch { /* 忽略 */ }
    setDraft(null)
  }

  async function save() {
    if (busy || loading || (!dirty && original)) return
    const fields = fieldsOf(form)
    const invalid = fieldsError(fields as unknown as Record<string, unknown>)
    if (invalid) {
      setError(invalid)
      if (/链接名|栏目|标签|摘要/.test(invalid)) setSettingsOpen(true)
      return
    }
    if (RESERVED.has(fields.slug)) { setError(`「${fields.slug}」是保留链接名，请换一个`); setSettingsOpen(true); return }
    if (staticEntries.some(entry => entry.slug === fields.slug)) { setError('这个链接名已被站内文章使用，请换一个'); setSettingsOpen(true); return }
    setBusy('save'); setError('')
    try {
      const saved = original
        ? await cloudApi.update({ ...fields, id: original.id, expectedRevision: original.revision }, auth.token)
        : await cloudApi.create({ ...fields, id: crypto.randomUUID() }, auth.token)
      try { localStorage.removeItem(draftKey) } catch { /* 忽略 */ }
      const next = formOf(saved)
      loadedSlug.current = saved.slug
      setOriginal(saved); setForm(next); setBaseline(next); setDraft(null); setJustSaved(true); setSlugTouched(true)
      dirtyRef.current = false
      // 留在编辑页继续写；新文章或改了链接名时同步地址栏
      if (editingSlug !== saved.slug) navigate(`/blog/${saved.slug}/edit`, { replace: true })
    } catch (e) {
      if (e instanceof BlogCloudError && e.status === 401) auth.forget()
      setError(e instanceof Error ? e.message : '保存失败')
    } finally {
      setBusy('')
    }
  }
  saveRef.current = () => { void save() }

  async function remove() {
    if (!original || busy) return
    if (!window.confirm(`删除「${original.title}」？删除后无法恢复。`)) return
    setBusy('delete'); setError('')
    try {
      await cloudApi.remove(original.id, original.revision, auth.token)
      try { localStorage.removeItem(draftKey) } catch { /* 忽略 */ }
      dirtyRef.current = false
      navigate('/blog')
    } catch (e) {
      if (e instanceof BlogCloudError && e.status === 401) auth.forget()
      setError(e instanceof Error ? e.message : '删除失败')
    } finally {
      setBusy('')
    }
  }

  const backTo = original ? `/blog/${original.slug}` : '/blog'
  // 访客打开编辑地址只看到普通的「页面不存在」，不暴露后台入口；站长用 /blog/write#unlock 进入口令页
  if (!auth.owner && location.hash !== '#unlock' && !wasOwner.current) return <NotFound />
  if (!auth.owner) return <Page className="blog-editor">
    <div className="blog-editor__locked">
      <Lock size={28} aria-hidden="true" />
      <h1>{editingSlug ? '编辑文章' : '写文章'}</h1>
      <p>输入编辑口令后才能写作和修改。口令只保存在当前标签页。</p>
      <UnlockForm busy={auth.busy} error={auth.error} onUnlock={auth.unlock} />
      {wasOwner.current && <p className="blog-editor__locked-note">口令已失效，未保存的内容已暂存在本机，重新解锁后可恢复。</p>}
      <Link to={backTo} className="blog-editor__locked-back"><ArrowLeft size={15} aria-hidden="true" /> 返回博客</Link>
    </div>
  </Page>

  // text 是短状态（手机也显示），detail 只在宽屏显示
  const status: { tone: string; text: string; detail?: string } = busy === 'save' ? { tone: 'busy', text: '保存中…' }
    : uploading > 0 ? { tone: 'busy', text: '上传中…', detail: '图片' }
      : justSaved ? { tone: 'saved', text: '已保存' }
        : dirty ? { tone: 'dirty', text: '未保存', detail: original ? '修改' : undefined }
          : original ? { tone: 'saved', text: '已保存', detail: `第 ${original.revision} 版` } : { tone: 'idle', text: '新文章' }
  const canSave = !busy && !loading && (dirty || !original)
  const publicUrl = `/blog/${form.slug || '…'}`

  return <Page className="blog-editor">
    <div className="blog-editor__bar">
      <Link to={backTo} className="blog-editor__back" aria-label={original ? '返回文章' : '返回博客'}><ArrowLeft size={18} aria-hidden="true" /><span>{original ? '文章' : '博客'}</span></Link>
      <span className={`blog-editor__state is-${status.tone}`} role="status" aria-live="polite">
        {status.tone === 'saved' ? <Check size={14} aria-hidden="true" /> : <i aria-hidden="true" />}<span className="blog-editor__state-text">{status.text}{status.detail && <span className="blog-editor__state-detail">{status.tone === 'dirty' ? '的' : ' · '}{status.detail}</span>}</span>
        <small>{words.toLocaleString('zh-CN')} 字{words > 0 ? ` · 约 ${Math.max(1, Math.round(words / 400))} 分钟` : ''}</small>
      </span>
      <div className="blog-editor__bar-actions">
        {!loading && <div className="blog-visibility" role="radiogroup" aria-label="谁能看到">
          <label className={form.visibility === 'private' ? 'is-active' : ''} title="只有解锁编辑后可见">
            <input type="radio" name="visibility" value="private" checked={form.visibility === 'private'} disabled={!!busy} onChange={() => update({ visibility: 'private' })} />
            <Lock size={14} aria-hidden="true" /> 私密
          </label>
          <label className={form.visibility === 'public' ? 'is-active' : ''} title="所有访客可读">
            <input type="radio" name="visibility" value="public" checked={form.visibility === 'public'} disabled={!!busy} onChange={() => update({ visibility: 'public' })} />
            <Globe2 size={14} aria-hidden="true" /> 公开
          </label>
        </div>}
        {original && <Link to={`/blog/${original.slug}`} className="blog-editor__icon-link" title="查看文章"><ExternalLink size={16} aria-hidden="true" /><span>查看文章</span></Link>}
        <button type="button" className={`blog-editor__settings-toggle${settingsOpen ? ' is-active' : ''}`} aria-expanded={settingsOpen} aria-controls="blog-editor-settings" onClick={() => setSettingsOpen(open => !open)}>
          <Settings2 size={16} aria-hidden="true" /><span className="visually-hidden">文章设置</span>
        </button>
        <button type="button" className="blog-editor__save" disabled={!canSave} onClick={() => void save()} title={`${isMac ? '⌘' : 'Ctrl+'}S`}>
          保存<span className="blog-editor__save-suffix">{form.visibility === 'public' ? '并公开' : '为私密'}</span>
        </button>
      </div>
    </div>

    {error && <p role="alert" className="blog-editor__error">{error}<button type="button" aria-label="关闭提示" onClick={() => setError('')}><X size={14} aria-hidden="true" /></button></p>}
    {draft && JSON.stringify(draft) !== JSON.stringify(form) && <div className="blog-editor__draft">
      <span>本机有一份未保存的草稿。</span>
      <button type="button" onClick={restoreDraft}>恢复草稿</button>
      <button type="button" onClick={discardDraft}>丢弃</button>
    </div>}

    {loading ? <p role="status" className="blog-editor__loading">正在读取文章…</p> : <div className={`blog-editor__layout${settingsOpen ? ' has-settings' : ''}`}>
      <div className="blog-editor__main">
        <AutoGrowTextarea className="blog-editor__title" aria-label="标题" value={form.title} maxLength={200} placeholder="文章标题" disabled={!!busy}
          onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }}
          onChange={event => {
            const title = event.target.value.replace(/\n/g, ' ')
            update({ title, ...(!slugTouched && slugFromTitle(title) ? { slug: slugFromTitle(title) } : {}) })
          }} />
        <AutoGrowTextarea className="blog-editor__summary" aria-label="摘要" value={form.summary} maxLength={500} placeholder="写一句摘要，告诉读者能获得什么（可选）" disabled={!!busy}
          onChange={event => update({ summary: event.target.value.replace(/\n/g, ' ') })} />

        <div className="blog-editor__modes">
          <div role="tablist" aria-label="编辑方式">
            <button type="button" role="tab" aria-selected={mode === 'rich'} onClick={() => switchMode('rich')}><Type size={14} aria-hidden="true" /> 富文本</button>
            <button type="button" role="tab" aria-selected={mode === 'source'} onClick={() => switchMode('source')}><Code2 size={14} aria-hidden="true" /> Markdown 源码</button>
            <button type="button" role="tab" aria-selected={mode === 'preview'} onClick={() => switchMode('preview')}><Eye size={14} aria-hidden="true" /> 发布效果</button>
          </div>
          {mode === 'source' && <button type="button" className="blog-editor__image" disabled={!!busy || uploading > 0} onClick={() => imageInput.current?.click()}>
            <ImagePlus size={14} aria-hidden="true" /> {uploading > 0 ? '上传中…' : '插入图片'}
          </button>}
          <input ref={imageInput} type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple hidden aria-label="选择图片"
            onChange={e => { const files = [...(e.target.files || [])]; e.target.value = ''; if (files.length) void insertImages(files) }} />
        </div>

        <div className={`blog-editor__body is-${mode}`}>
          {mode === 'rich' && <Suspense fallback={<p role="status" className="blog-editor__loading">编辑器加载中…</p>}>
            <RichMarkdownEditor key={editorKey} initialValue={form.content} onChange={content => update({ content })} onReady={adoptNormalized} disabled={!!busy}
              uploadImage={uploadImage} onUploadError={message => setError(message)} />
          </Suspense>}
          {mode === 'source' && <textarea ref={sourceRef} className="blog-editor__source" aria-label="Markdown 正文" spellCheck={false} value={form.content} disabled={!!busy}
            placeholder={'# 用 Markdown 写作\n\n支持标题、列表、表格、代码块和链接；可以直接粘贴或拖入图片。'} onChange={e => update({ content: e.target.value })}
            onPaste={e => { const files = [...e.clipboardData.files].filter(file => file.type.startsWith('image/')); if (files.length) { e.preventDefault(); void insertImages(files) } }}
            onDrop={e => { const files = [...e.dataTransfer.files].filter(file => file.type.startsWith('image/')); if (files.length) { e.preventDefault(); void insertImages(files) } }} />}
          {mode === 'preview' && (form.content.trim() ? <article className="blog-markdown" dangerouslySetInnerHTML={{ __html: preview }} /> : <p className="blog-editor__hint">还没有正文。</p>)}
        </div>
      </div>

      <aside id="blog-editor-settings" className="blog-editor__settings" aria-label="文章设置">
        <div className="blog-editor__settings-head"><h2>文章设置</h2>
          <button type="button" className="blog-editor__settings-close" aria-label="收起文章设置" onClick={() => setSettingsOpen(false)}><X size={16} aria-hidden="true" /></button>
        </div>
        <div className="blog-field">
          <span className="blog-field__label" id="blog-category-label">栏目</span>
          <div className="blog-category" role="group" aria-labelledby="blog-category-label">
            {[...new Set([...CATEGORIES, form.category].filter(Boolean))].map(item => <button key={item} type="button" aria-pressed={form.category === item} disabled={!!busy} onClick={() => update({ category: item })}>{item}</button>)}
          </div>
          <input aria-label="自定义栏目" value={CATEGORIES.includes(form.category) ? '' : form.category} placeholder="或输入新栏目" maxLength={30} disabled={!!busy}
            onChange={event => update({ category: event.target.value || '投资' })} />
        </div>
        <div className="blog-field">
          <span className="blog-field__label">标签 <small>{form.tags.length}/10</small></span>
          <TagInput tags={form.tags} disabled={!!busy} onChange={tags => update({ tags })} />
        </div>
        <label className="blog-field">
          <span className="blog-field__label">链接名</span>
          <span className="blog-slug"><small>/blog/</small><input value={form.slug} maxLength={80} disabled={!!busy} onChange={e => { setSlugTouched(true); update({ slug: e.target.value.toLowerCase().replace(/\s+/g, '-') }) }} /></span>
          <small className="blog-field__hint">文章地址：{publicUrl}。只能用小写字母、数字和连字符。</small>
        </label>
        <div className="blog-field blog-field--note">
          {form.visibility === 'private'
            ? <p><Lock size={14} aria-hidden="true" /> 私密：只有解锁编辑后能看到，访客打开链接会显示页面不存在。</p>
            : <p><Globe2 size={14} aria-hidden="true" /> 公开：所有访客都能在博客列表里看到并阅读。</p>}
        </div>
        {original && <div className="blog-field blog-field--danger">
          <button type="button" disabled={!!busy} onClick={remove}><Trash2 size={15} aria-hidden="true" /> 删除这篇文章</button>
          <small>删除后无法恢复。</small>
        </div>}
      </aside>
    </div>}
  </Page>
}
