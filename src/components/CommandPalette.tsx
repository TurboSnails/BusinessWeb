import React, { createContext, startTransition, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { CornerDownLeft, Search, X } from 'lucide-react'
import {
  COMPANY_MARKET_LABEL,
  companyPath,
  findSearchablePage,
  searchCompanies,
  searchPages,
  type CompanyIndexEntry,
  type SearchablePage,
} from '../data/siteMap'
import { readRecent } from '../features/recent-pages/store'
import { roughLine, searchLine, useReviewedGates, useRoughGates } from '../features/research/reviewedGates'
import { loadDataJson } from '../utils/dataJson'
import { loadSiteIndex, loadSiteTextChunks } from '../features/site-search/load'
import { openSitePath } from '../features/site-search/navigate'
import { searchEntries, searchText, type SnippetPart } from '../features/site-search/search'
import { KIND_LABEL, PAGE_KINDS, type SiteIndex, type SiteIndexEntry } from '../features/site-search/types'
import '../styles/command-palette.css'

interface PaletteApi {
  open: () => void
}

// provider 外调用拿到 no-op，单测里可以单独渲染 Header / Home
const PaletteContext = createContext<PaletteApi>({ open: () => {} })

export function useCommandPalette(): PaletteApi {
  return useContext(PaletteContext)
}

const NO_COMPANIES: CompanyIndexEntry[] = []

const isTypingTarget = (el: EventTarget | null): boolean =>
  el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))

interface PaletteItem extends SearchablePage {
  code?: string // 公司代码，单独显示成标签
  /** 公司：market:code，用来查离便宜价还有多远 */
  gateKey?: string
  /** 需整页跳转 */
  full?: boolean
  /** 正文命中片段 */
  snippet?: SnippetPart[]
}

interface Section {
  title: string
  items: PaletteItem[]
}

/** 公司索引：首次打开面板时才去取，provider 内缓存；失败后下次打开重试 */
type CompanyIndexState =
  | { status: 'idle' | 'loading' | 'error' }
  | { status: 'ready'; entries: CompanyIndexEntry[] }

const COMPANY_LIMIT = 8
const PAGE_LIMIT = 12
const CONTENT_LIMIT = 10
const TEXT_LIMIT = 12

/** 全站索引（site-index.json）：同公司索引，首次打开才取；失败时页面组回落到旧的页面注册表搜索 */
type SiteIndexState =
  | { status: 'idle' | 'loading' | 'error' }
  | { status: 'ready'; index: SiteIndex }

async function fetchCompanyIndex(): Promise<CompanyIndexEntry[]> {
  const data = await loadDataJson<{ items?: unknown }>('company-index.json')
  if (!Array.isArray(data.items)) throw new Error('索引格式不对')
  return data.items as CompanyIndexEntry[]
}

const companyItem = (e: CompanyIndexEntry): PaletteItem => ({
  path: companyPath(e),
  label: e.n,
  code: e.c,
  gateKey: `${e.m}:${e.c}`,
  // 市场写进可读文本，读屏能听到
  group: [COMPANY_MARKET_LABEL[e.m] ?? e.m.toUpperCase(), e.s].filter(Boolean).join(' · '),
})

const entryItem = (e: SiteIndexEntry, clusterLabel: Map<string, string>, index: SiteIndex): PaletteItem => {
  const parent = e.up != null ? index.entries[e.up] : undefined
  return {
    path: e.u,
    label: e.t,
    group: [e.k === 'page' ? clusterLabel.get(e.c) : KIND_LABEL[e.k], parent?.t].filter(Boolean).join(' · '),
    ...(e.a ? { archived: true } : {}),
    ...(e.f ? { full: true } : {}),
  }
}

/** 地址里的查询词（/explore?q=） */
export const explorePath = (query: string): string => `/explore?q=${encodeURIComponent(query.trim())}`

function buildSections(query: string, companies: CompanyIndexEntry[], site: SiteIndex | null): Section[] {
  if (query.trim()) {
    const companySection = { title: '公司', items: searchCompanies(query, companies, COMPANY_LIMIT).map(companyItem) }
    if (!site) return [companySection, { title: '页面', items: searchPages(query) }]
    const clusterLabel = new Map(site.clusters.map(c => [c.id, c.label]))
    const pages = searchEntries(query, site, { limit: PAGE_LIMIT, filter: e => PAGE_KINDS.has(e.k) })
    const content = searchEntries(query, site, { limit: CONTENT_LIMIT, filter: e => !PAGE_KINDS.has(e.k) })
    // 页面注册表里有、索引没收的入口页（如知识图谱入口）照样能搜到
    const indexed = new Set(site.entries.map(e => e.u))
    const registryOnly = searchPages(query).filter(p => !indexed.has(p.path))
    return [
      companySection,
      { title: '页面与页签', items: [...pages.map(h => entryItem(h.entry, clusterLabel, site)), ...registryOnly].slice(0, PAGE_LIMIT) },
      { title: '研究与文章', items: content.map(h => entryItem(h.entry, clusterLabel, site)) },
    ]
  }
  const recent = readRecent().map(findSearchablePage).filter((p): p is SearchablePage => p !== null)
  const seen = new Set(recent.map(p => p.path))
  const rest = searchPages('').filter(p => !seen.has(p.path))
  // 没输入时先给全站蒲公英入口：按栏目浏览全站（输入后在「更多」里带搜索词进入）
  const browse = { title: '浏览全站', items: [{ path: '/explore', label: '打开全站蒲公英：按栏目浏览所有页面与内容', group: '' }] }
  return [browse, ...(recent.length ? [{ title: '最近访问', items: recent.filter(p => p.path !== '/explore') }] : []), { title: '全部页面', items: rest.filter(p => p.path !== '/explore') }]
}

type TextHitsState = { status: 'idle' | 'loading' | 'ready' | 'error'; items: PaletteItem[]; q: string }
const NO_ITEMS: PaletteItem[] = []
const NO_TEXT: TextHitsState = { status: 'idle', items: NO_ITEMS, q: '' }

/** 全文命中：停顿 200 ms 后查；分片首次查询时才下载；已在上面各组出现的条目不重复列 */
function useTextHits(query: string, site: SiteIndex | null, shown: Section[]): TextHitsState {
  const [state, setState] = useState<TextHitsState>(NO_TEXT)
  const q = query.trim()
  useEffect(() => {
    if (!site || q.replace(/\s+/g, '').length < 2) {
      setState(NO_TEXT)
      return
    }
    let active = true
    const timer = setTimeout(() => {
      setState({ status: 'loading', items: NO_ITEMS, q })
      loadSiteTextChunks(site).then(chunks => {
        if (!active) return
        const byId = new Map(site.entries.map(e => [e.id, e]))
        const exclude = new Set(shown.flatMap(sec => sec.items.map(i => i.path)))
        const clusterLabel = new Map(site.clusters.map(c => [c.id, c.label]))
        const items = searchText(q, chunks, byId, { limit: TEXT_LIMIT, exclude }).map((h): PaletteItem => ({
          path: h.u,
          label: h.title,
          group: [h.entry ? (h.entry.k === 'page' ? clusterLabel.get(h.entry.c) : KIND_LABEL[h.entry.k]) : '公司研究', h.heading].filter(Boolean).join(' · '),
          snippet: h.parts,
          ...(h.entry?.f ? { full: true } : {}),
        }))
        setState({ status: 'ready', items, q })
      }, () => { if (active) setState({ status: 'error', items: NO_ITEMS, q }) })
    }, 200)
    return () => { active = false; clearTimeout(timer) }
  }, [q, site, shown])
  // 只认当前查询词的结果：换词后旧结果立即不显示，等新结果（返回稳定引用，免得下游 useMemo/useEffect 每次渲染都重算）
  const pending = useMemo<TextHitsState>(() => ({ status: 'loading', items: NO_ITEMS, q }), [q])
  if (state.q !== q) return q.replace(/\s+/g, '').length >= 2 && site ? pending : NO_TEXT
  return state
}

export function CommandPaletteProvider({ children }: { children: React.ReactNode }): JSX.Element {
  const [isOpen, setOpen] = useState(false)
  const open = useCallback(() => setOpen(true), [])
  const { pathname } = useLocation()
  const [companyIndex, setCompanyIndex] = useState<CompanyIndexState>({ status: 'idle' })
  const [siteIndex, setSiteIndex] = useState<SiteIndexState>({ status: 'idle' })

  const indexStatusRef = useRef<CompanyIndexState['status']>('idle')
  const siteStatusRef = useRef<SiteIndexState['status']>('idle')

  // 不阻塞首屏：面板第一次打开时才取索引；载入中或已就绪不重取，失败的下次打开再试
  useEffect(() => {
    if (!isOpen || indexStatusRef.current === 'loading' || indexStatusRef.current === 'ready') return
    const update = (next: CompanyIndexState) => {
      indexStatusRef.current = next.status
      setCompanyIndex(next)
    }
    update({ status: 'loading' })
    fetchCompanyIndex().then(entries => update({ status: 'ready', entries }), () => update({ status: 'error' }))
  }, [isOpen])

  useEffect(() => {
    if (!isOpen || siteStatusRef.current === 'loading' || siteStatusRef.current === 'ready') return
    const update = (next: SiteIndexState) => {
      siteStatusRef.current = next.status
      setSiteIndex(next)
    }
    update({ status: 'loading' })
    loadSiteIndex().then(index => update({ status: 'ready', index }), () => update({ status: 'error' }))
  }, [isOpen])

  useEffect(() => {
    setOpen(false)
  }, [pathname])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen(v => !v)
        return
      }
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !isTypingTarget(e.target)) {
        e.preventDefault()
        setOpen(true)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const value = useMemo(() => ({ open }), [open])
  return (
    <PaletteContext.Provider value={value}>
      {children}
      {isOpen && <Palette onClose={() => setOpen(false)} companyIndex={companyIndex} siteIndex={siteIndex} />}
    </PaletteContext.Provider>
  )
}

function Palette({ onClose, companyIndex, siteIndex }: { onClose: () => void; companyIndex: CompanyIndexState; siteIndex: SiteIndexState }): JSX.Element {
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const baseId = useId()
  const listId = `${baseId}-list`
  const optionId = (i: number) => `${baseId}-opt-${i}`

  const companies = companyIndex.status === 'ready' ? companyIndex.entries : NO_COMPANIES
  const site = siteIndex.status === 'ready' ? siteIndex.index : null
  const baseSections = useMemo(() => buildSections(query, companies, site), [query, companies, site])
  const hasQuery = query.trim() !== ''
  const gates = useReviewedGates(hasQuery)
  const rough = useRoughGates(hasQuery)
  const textHits = useTextHits(query, site, baseSections)
  const sections = useMemo(() => {
    if (!hasQuery || !site) return baseSections
    return [
      ...baseSections,
      { title: '正文命中', items: textHits.items },
      { title: '更多', items: [{ path: explorePath(query), label: `在全站蒲公英中查看「${query.trim()}」`, group: '' }] },
    ]
  }, [baseSections, hasQuery, site, textHits.items, query])
  const companyStatus =
    !hasQuery ? null
    : companyIndex.status === 'loading' || companyIndex.status === 'idle' ? '正在载入公司索引…'
    : companyIndex.status === 'error' ? '公司索引载入失败，暂时只能搜页面'
    : textHits.status === 'loading' ? '正在载入全文…'
    : textHits.status === 'error' ? '全文载入失败，暂时只搜标题'
    : null
  const flat = useMemo(() => sections.flatMap(s => s.items), [sections])

  // 打开时记住原焦点并锁滚动，关闭时恢复；原元素已卸载（如 Enter 跳转后）则回落到顶栏「跳转」
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    inputRef.current?.focus()
    return () => {
      document.body.style.overflow = previousOverflow
      if (previous?.isConnected) {
        previous.focus()
        return
      }
      document.querySelector<HTMLElement>('.site-search-btn')?.focus()
    }
  }, [])

  useEffect(() => {
    setActive(0)
  }, [query, companies])

  // 结果异步补进来（正文命中）时：用户没动过高亮就停在第一项；动过就跟着原来那一项走，不让回车打开别的地址
  const selectedPath = useRef<string | undefined>(undefined)
  const userMoved = useRef(false)
  const lastQuery = useRef(query)
  useEffect(() => {
    if (lastQuery.current !== query) { lastQuery.current = query; userMoved.current = false; return }
    if (!userMoved.current) { setActive(0); return }
    const at = selectedPath.current ? flat.findIndex(p => p.path === selectedPath.current) : -1
    if (at >= 0) setActive(at)
    else setActive(i => Math.min(i, Math.max(0, flat.length - 1)))
  }, [flat, query])
  useEffect(() => {
    selectedPath.current = flat[active]?.path
  }, [active, flat])

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [active, flat])

  const go = (page: PaletteItem | undefined) => {
    if (!page) return
    // 静态工具页（指数全景等）整页跳转并补部署 base；其余走 SPA。路由变化会触发 provider 关闭面板；同一路径时手动关
    // react-router v7 把 navigate 包进 transition：关面板也放进同一个 transition，二者同批提交，
    // 否则面板先卸载、焦点还给即将随路由卸载的原元素，最后掉到 <body>
    startTransition(() => {
      onClose()
      openSitePath(navigate, page.path, page.full)
    })
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    // 拼音输入法选词时的回车 / 方向键 / Esc 属于输入法，不当作面板操作（Safari 用 keyCode 229 表示）
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    switch (e.key) {
      case 'Escape':
        e.preventDefault()
        onClose()
        break
      case 'ArrowDown':
        e.preventDefault()
        userMoved.current = true
        if (flat.length) setActive(i => (i + 1) % flat.length)
        break
      case 'ArrowUp':
        e.preventDefault()
        userMoved.current = true
        if (flat.length) setActive(i => (i - 1 + flat.length) % flat.length)
        break
      case 'Enter':
        if (e.target === inputRef.current) {
          e.preventDefault()
          go(flat[active])
        }
        break
      case 'Tab': {
        // 面板里只有输入框和关闭按钮可聚焦，Tab 在两者之间循环
        e.preventDefault()
        const next = document.activeElement === inputRef.current ? closeRef.current : inputRef.current
        next?.focus()
        break
      }
    }
  }

  let index = -1
  return (
    <div className="cmdk-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="cmdk" role="dialog" aria-modal="true" aria-label="搜索全站" onKeyDown={onKeyDown}>
        <div className="cmdk__search">
          <Search size={18} aria-hidden="true" />
          <input
            ref={inputRef}
            className="cmdk__input"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={flat.length ? optionId(active) : undefined}
            placeholder="搜页面、页签、文章、正文或公司，如 龙虎榜、护城河、txkg、700"
            value={query}
            onChange={e => setQuery(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="go"
          />
          <button ref={closeRef} type="button" className="cmdk__close" aria-label="关闭" onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {companyStatus && (
          <p className="cmdk__empty cmdk__status" role="status">
            {companyStatus}
          </p>
        )}

        <div ref={listRef} id={listId} className="cmdk__list" role="listbox" aria-label="页面和公司">
          {flat.length === 0 && <p className="cmdk__empty">没有匹配的页面或公司</p>}
          {sections.map(section =>
            section.items.length === 0 ? null : (
              <div key={section.title} role="group" aria-label={section.title} className="cmdk__group">
                <div className="cmdk__group-title" aria-hidden="true">{section.title}</div>
                {section.items.map(page => {
                  index += 1
                  const i = index
                  const selected = i === active
                  const gap = searchLine(gates, page.gateKey) ?? roughLine(rough, page.gateKey)
                  return (
                    <div
                      key={`${section.title}-${page.path}`}
                      id={optionId(i)}
                      role="option"
                      aria-selected={selected}
                      data-path={page.path}
                      className={selected ? 'cmdk__item is-active' : 'cmdk__item'}
                      onMouseMove={() => { if (!selected) { userMoved.current = true; setActive(i) } }}
                      onClick={() => go(page)}
                    >
                      <span className="cmdk__item-main">
                        <span className="cmdk__item-label">{page.label}</span>
                        {page.code && <span className="cmdk__tag">{page.code}</span>}
                        {page.archived && <span className="cmdk__tag">已舍弃</span>}
                      </span>
                      <span className="cmdk__item-group">{page.group}</span>
                      {gap && <span className="cmdk__snippet">{gap}</span>}
                      {page.snippet && (
                        <span className="cmdk__snippet">
                          {page.snippet.map((part, k) => (part.hit ? <mark key={k}>{part.text}</mark> : <React.Fragment key={k}>{part.text}</React.Fragment>))}
                        </span>
                      )}
                      {selected && <CornerDownLeft size={16} className="cmdk__enter" aria-hidden="true" />}
                    </div>
                  )
                })}
              </div>
            )
          )}
        </div>

        <div className="cmdk__footer" aria-hidden="true">
          <span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
          <span><kbd>↵</kbd> 打开</span>
          <span><kbd>Esc</kbd> 关闭</span>
        </div>
      </div>
    </div>
  )
}
