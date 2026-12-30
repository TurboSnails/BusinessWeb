import React, { createContext, startTransition, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { CornerDownLeft, Search, X } from 'lucide-react'
import { SearchInput } from './ui/SearchInput'
import { useIdleAfter } from '../hooks/useIdleAfter'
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
import { loadSiteIndex } from '../features/site-search/load'
import { useTextSearch } from '../features/site-search/useTextSearch'
import { openSitePath } from '../features/site-search/navigate'
import { searchEntries, type SnippetPart } from '../features/site-search/search'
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
const INITIAL_OPTIONS = 20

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

function searchSections(query: string, companies: CompanyIndexEntry[], site: SiteIndex | null,
  clusterLabel: Map<string, string>, indexed: Set<string>): Section[] {
  const companySection = { title: '公司', items: searchCompanies(query, companies, COMPANY_LIMIT).map(companyItem) }
  if (!site) return [companySection, { title: '页面', items: searchPages(query) }]
  const hits = searchEntries(query, site, { limit: Infinity })
  const pages = hits.filter(h => PAGE_KINDS.has(h.entry.k)).slice(0, PAGE_LIMIT)
  const content = hits.filter(h => !PAGE_KINDS.has(h.entry.k)).slice(0, CONTENT_LIMIT)
  // 页面注册表里有、索引没收的入口页照样能搜到
  const registryOnly = searchPages(query).filter(p => !indexed.has(p.path))
  return [
    companySection,
    { title: '页面与页签', items: [...pages.map(h => entryItem(h.entry, clusterLabel, site)), ...registryOnly].slice(0, PAGE_LIMIT) },
    { title: '研究与文章', items: content.map(h => entryItem(h.entry, clusterLabel, site)) },
  ]
}

function browseSections(): Section[] {
  const recent = readRecent().map(findSearchablePage).filter((p): p is SearchablePage => p !== null)
  const seen = new Set(recent.map(p => p.path))
  const rest = searchPages('').filter(p => !seen.has(p.path))
  // 没输入时先给全站蒲公英入口：按栏目浏览全站（输入后在「更多」里带搜索词进入）
  const browse = { title: '浏览全站', items: [{ path: '/explore', label: '打开全站蒲公英：按栏目浏览所有页面与内容', group: '' }] }
  return [browse, ...(recent.length ? [{ title: '最近访问', items: recent.filter(p => p.path !== '/explore') }] : []), { title: '全部页面', items: rest.filter(p => p.path !== '/explore') }]
}

export function CommandPaletteProvider({ children }: { children: React.ReactNode }): JSX.Element {
  const [isOpen, setOpen] = useState(false)
  const open = useCallback(() => setOpen(true), [])
  const close = useCallback(() => setOpen(false), [])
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
      if (e.isComposing || e.keyCode === 229) return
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
      {isOpen && <Palette onClose={close} companyIndex={companyIndex} siteIndex={siteIndex} />}
    </PaletteContext.Provider>
  )
}

function Palette({ onClose, companyIndex, siteIndex }: { onClose: () => void; companyIndex: CompanyIndexState; siteIndex: SiteIndexState }): JSX.Element {
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [selectedPath, setSelectedPath] = useState<string | null>(null)
  const commit = (value: string) => {
    setQuery(value)
    setSelectedPath(null)
  }
  const overlayRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const baseId = useId()
  const listId = `${baseId}-list`
  const optionId = (i: number) => `${baseId}-opt-${i}`

  const companies = companyIndex.status === 'ready' ? companyIndex.entries : NO_COMPANIES
  const site = siteIndex.status === 'ready' ? siteIndex.index : null
  const hasQuery = query.trim() !== ''
  const clusterLabel = useMemo(() => new Map(site?.clusters.map(c => [c.id, c.label])), [site])
  const indexed = useMemo(() => new Set(site?.entries.map(e => e.u)), [site])
  const browse = useMemo(browseSections, [])
  const baseSections = useMemo(() => hasQuery ? searchSections(query, companies, site, clusterLabel, indexed) : browse,
    [hasQuery, query, companies, site, clusterLabel, indexed, browse])
  const hasCompany = hasQuery && baseSections[0].items.length > 0
  const gates = useReviewedGates(hasCompany)
  const rough = useRoughGates(hasCompany)
  const exclude = useMemo(() => new Set(baseSections.flatMap(sec => sec.items.map(i => i.path))), [baseSections])
  const text = useTextSearch(query, site, exclude)
  const sections = useMemo(() => {
    if (!text.hits.length) return baseSections
    const items = text.hits.map((h): PaletteItem => ({
      path: h.u,
      label: h.title,
      group: [h.entry ? (h.entry.k === 'page' ? clusterLabel.get(h.entry.c) : KIND_LABEL[h.entry.k]) : '公司研究', h.heading].filter(Boolean).join(' · '),
      snippet: h.parts,
      ...(h.entry?.f ? { full: true } : {}),
    }))
    return [...baseSections, { title: '正文命中', items }]
  }, [baseSections, text.hits, clusterLabel])
  // 「更多」固定在结果区底部，仍然是方向键能选到的最后一项。
  const more = useMemo(() => hasQuery && site
    ? { path: explorePath(query), label: `在全站蒲公英中查看「${query.trim()}」`, group: '' }
    : null, [hasQuery, site, query])
  const flat = useMemo(() => {
    const items = sections.flatMap(s => s.items)
    if (more) items.push(more)
    return items
  }, [sections, more])
  const count = flat.length - (more ? 1 : 0)
  const status =
    !hasQuery ? null
    : companyIndex.status === 'loading' || companyIndex.status === 'idle' ? '正在载入公司索引…'
    : companyIndex.status === 'error' ? '公司索引载入失败，暂时只能搜页面'
    : text.needsOptIn ? '省流量模式，已跳过正文'
    : text.loading ? '正在搜索正文…'
    : text.partial ? '部分正文未能载入'
    : more ? count ? `显示 ${count} 条结果` : '没有匹配的结果'
    : null
  // 用地址记录选择。公司和正文稍后插入时，回车仍然打开已选的一项。
  const active = selectedPath === null ? 0 : Math.max(0, flat.findIndex(item => item.path === selectedPath))
  const selectedMore = !!more && active === count
  // 首次打开先画一屏多。方向键按完整列表计算，跳到末项时在同一帧补齐。
  const idle = useIdleAfter(!hasQuery)
  const showAll = hasQuery || idle || active >= INITIAL_OPTIONS

  // 打开时记住原焦点并锁滚动，关闭时恢复；原元素已卸载（如 Enter 跳转后）则回落到顶栏「跳转」
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    inputRef.current?.focus()
    return () => {
      document.body.style.overflow = previousOverflow
      if (previous?.isConnected && previous !== document.body) {
        previous.focus({ preventScroll: true })
        if (document.activeElement === previous) return
      }
      const opener = document.querySelector<HTMLElement>('.site-search-btn')
      opener?.focus({ preventScroll: true })
      if (document.activeElement !== opener) {
        document.querySelector<HTMLElement>('.tabbar__item[aria-label="搜索全站"]')?.focus({ preventScroll: true })
      }
    }
  }, [])

  // 手机软键盘可能只缩小可视视口，列表和底部的重试按钮都要留在键盘上方。
  useLayoutEffect(() => {
    const viewport = window.visualViewport
    const overlay = overlayRef.current
    if (!viewport || !overlay) return
    const resize = () => {
      if (viewport.scale !== 1) return
      overlay.style.setProperty('--cmdk-height', viewport.height + 'px')
      overlay.style.setProperty('--cmdk-top', viewport.offsetTop + 'px')
    }
    resize()
    viewport.addEventListener('resize', resize)
    viewport.addEventListener('scroll', resize)
    return () => {
      viewport.removeEventListener('resize', resize)
      viewport.removeEventListener('scroll', resize)
    }
  }, [])

  // 只在换词时重置列表。正文在末尾补入时，不把正在翻阅的用户拉回顶部。
  useLayoutEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0
  }, [query])
  useLayoutEffect(() => {
    if (selectedPath === null || selectedMore) return
    const list = listRef.current
    if (!list) return
    if (active === 0) list.scrollTop = 0
    else list.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' })
  }, [active, selectedPath, selectedMore])

  const go = useCallback((page: PaletteItem | undefined) => {
    if (!page) return
    // 静态工具页（指数全景等）整页跳转并补部署 base；其余走 SPA。路由变化会触发 provider 关闭面板；同一路径时手动关
    // react-router v7 把 navigate 包进 transition：关面板也放进同一个 transition，二者同批提交，
    // 否则面板先卸载、焦点还给即将随路由卸载的原元素，最后掉到 <body>
    startTransition(() => {
      onClose()
      openSitePath(navigate, page.path, page.full)
    })
  }, [navigate, onClose])

  const onKeyDown = (e: React.KeyboardEvent) => {
    switch (e.key) {
      case 'Escape':
        e.preventDefault()
        onClose()
        break
      case 'ArrowDown':
        e.preventDefault()
        if (flat.length) setSelectedPath(flat[(active + 1) % flat.length].path)
        break
      case 'ArrowUp':
        e.preventDefault()
        if (flat.length) setSelectedPath(flat[(active - 1 + flat.length) % flat.length].path)
        break
      case 'Enter':
        if (e.target === inputRef.current) {
          e.preventDefault()
          go(flat[active])
        }
        break
      case 'Tab': {
        e.preventDefault()
        const controls = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('input, button'))
        const i = controls.indexOf(document.activeElement as HTMLElement)
        controls[(i + (e.shiftKey ? -1 : 1) + controls.length) % controls.length]?.focus()
        break
      }
    }
  }

  let index = -1
  return (
    <div ref={overlayRef} className="cmdk-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="cmdk" role="dialog" aria-modal="true" aria-label="搜索全站" onKeyDown={onKeyDown}>
        <div className="cmdk__search">
          <Search size={18} aria-hidden="true" />
          <SearchInput
            ref={inputRef}
            className="cmdk__input"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={flat.length ? optionId(active) : undefined}
            aria-label="搜索全站"
            placeholder="搜页面、正文、公司或代码"
            value={query}
            onQuery={commit}
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="go"
          />
          {query && <button type="button" className="cmdk__action" aria-label="清空搜索"
            onMouseDown={e => e.preventDefault()}
            onClick={() => { commit(''); inputRef.current?.focus() }}>清空</button>}
          <button type="button" className="cmdk__close" aria-label="关闭" onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div ref={listRef} id={listId} className="cmdk__list" role="listbox" aria-label="页面和公司">
          {flat.length === 0 && <p className="cmdk__empty">没有匹配的页面或公司</p>}
          {sections.map(section =>
            section.items.length === 0 || (!showAll && index + 1 >= INITIAL_OPTIONS) ? null : (
              <div key={section.title} role="group" aria-label={section.title} className="cmdk__group">
                <div className="cmdk__group-title" aria-hidden="true">{section.title}</div>
                {section.items.map(page => {
                  const i = ++index
                  if (!showAll && i >= INITIAL_OPTIONS) return null
                  const gap = searchLine(gates, page.gateKey) ?? roughLine(rough, page.gateKey)
                  return <ResultOption key={page.path} id={optionId(i)} page={page} gap={gap}
                    selected={i === active} select={setSelectedPath} open={go} />
                })}
              </div>
            )
          )}
          {more && <div role="group" aria-label="更多" className="cmdk__more">
            <ResultOption id={optionId(count)} page={more} selected={selectedMore} select={setSelectedPath} open={go} />
          </div>}
        </div>

        {status && <div className="cmdk__status">
          <span role="status">{status}</span>
          {(text.needsOptIn || text.partial) && <button type="button" className="cmdk__action"
            onClick={() => { inputRef.current?.focus(); if (text.needsOptIn) text.enable(); else text.retry() }}>
            {text.needsOptIn ? '搜索正文' : '重试正文搜索'}
          </button>}
        </div>}
        <div className="cmdk__footer" aria-hidden="true">
          <span><kbd>↑</kbd><kbd>↓</kbd> 选择</span>
          <span><kbd>↵</kbd> 打开</span>
          <span><kbd>Esc</kbd> 关闭</span>
        </div>
      </div>
    </div>
  )
}

// 空查询列出全站入口。方向键和指针移动时只更新前后两个选项。
const ResultOption = React.memo(function ResultOption({ page, id, selected, gap, select, open }: {
  page: PaletteItem; id: string; selected: boolean; gap?: string
  select: (path: string) => void; open: (page: PaletteItem) => void
}) {
  return (
    <div
      id={id}
      role="option"
      aria-selected={selected}
      data-path={page.path}
      data-company={page.gateKey ? true : undefined}
      className={selected ? 'cmdk__item is-active' : 'cmdk__item'}
      onMouseMove={() => { if (!selected) select(page.path) }}
      onClick={() => open(page)}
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
})
