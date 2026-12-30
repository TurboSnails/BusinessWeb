import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  ArrowRight, BookOpen, BriefcaseBusiness, Building2, ChartLine, ChevronDown, ChevronRight, ChevronsDownUp,
  ChevronsUpDown, Compass, Flame, FlaskConical, Flower2, History, Layers, LayoutGrid, Network, Newspaper,
  NotebookPen, Search, SearchX, Workflow, X, Zap,
} from 'lucide-react'
import { Dialog, Page } from '../components/ui'
import { LakeHeader } from '../features/sky/LakeHeader'
import SmartLink from '../components/SmartLink'
import { INVEST_DESKS, SEARCHABLE_PAGES, investSearchExtras, searchPages, type SearchablePage } from '../data/siteMap'
import '../styles/directory.css'

const icons: Record<string, typeof Search> = {
  plan: BriefcaseBusiness, company: Building2, industry: Workflow, midterm: Flame, shortterm: Zap, market: ChartLine, news: Newspaper, funds: Layers, lab: FlaskConical, library: BookOpen,
}
// 旧版 ?section= 参数：估值分析、候选与跟踪已并入公司研究
const legacySection: Record<string, string> = { tools: 'company', follow: 'company' }
const categories = [
  ...INVEST_DESKS.map(({ id, title }) => ({ id, title, icon: icons[id] })),
  { id: 'ai', title: 'AI实验室', icon: Network },
  { id: 'life', title: '自由之路', icon: Flower2 },
  { id: 'read', title: '阅读与笔记', icon: NotebookPen },
  { id: 'history', title: '历史存档', icon: History },
]

const sections = new Map(INVEST_DESKS.flatMap(d => d.groups.flatMap(g => g.links.map(l => [l.path, d.id] as const))))
// 目录搜索也认旧页名、用途词和旧任务名
const extras = new Map(INVEST_DESKS.flatMap(d => d.groups.flatMap(g => g.links.map(l => [l.path, investSearchExtras(l.path, g.id)] as const))))
const hints: Record<string, string> = {
  '/explore': '互动地图', '/knowledge': '云端需访问码', '/valuation': '需本机服务',
  '/invest/my-rules': '作者规则', '/invest/my-plan': '作者持仓', '/life/ai-video-studio': '蓝图', '/life/ai-short-drama': '策划', '/life/opportunities': '研究记录',
  '/first-book': '正念投资', '/invest/verified': '未纳入策略',
}

function firstVisitLabel(page: SearchablePage): ReactNode {
  const duration = page.desc?.match(/\d+ 分钟/)?.[0]
  return <><span>第一次来？</span><span>{duration ? `先用 ${duration}` : '先'}</span><span>看看自己适合哪条投资路线</span></>
}

function categoryOf(page: SearchablePage): string {
  if (page.archived || page.path === '/invest/bond-fund-report') return 'history'
  const [base] = page.path.split('?')
  if (base === '/ai' || base.startsWith('/ai/')) return 'ai'
  if (base === '/life' || base.startsWith('/life/')) return 'life'
  if (base === '/invest' || base === '/invest/start') return 'plan'
  if (base === '/grid-trading/records') return 'funds'
  if (base === '/first-book/slow-is-fast') return 'library'
  return sections.get(page.path) ?? sections.get(base) ?? 'read'
}

// 和全站搜索共用登记表，只补充目录中的分类名称和访问条件。
const pages = SEARCHABLE_PAGES.filter(p => p.path !== '/directory').map(p => {
  const category = categoryOf(p)
  return { ...p, group: [p.group, categories.find(c => c.id === category)?.title, hints[p.path], extras.get(p.path)].join(' ') }
})

const all = { id: '', title: '全部分类', icon: LayoutGrid }

function DirectoryLinks({ items, browsing }: { items: SearchablePage[]; browsing: boolean }) {
  return <ul>{items.map(page => {
    const start = browsing && page.path === '/invest/start'
    return (
      <li key={page.path} className={start ? 'directory-start' : undefined}>
        <SmartLink to={page.path}>
          {start && <Compass size={19} aria-hidden="true" />}
          <span>{start ? firstVisitLabel(page) : page.label}</span>
          {hints[page.path] && <small>{hints[page.path]}</small>}
          {start ? <ArrowRight size={16} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
        </SmartLink>
      </li>
    )
  })}</ul>
}

export default function Directory(): JSX.Element {
  const [params, setParams] = useSearchParams()
  const section = params.get('section') ?? ''
  const selected = categories.find(c => c.id === (legacySection[section] ?? section)) ?? all
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [collapsed, setCollapsed] = useState<string[]>([])

  // 先回显输入，路由还没渲染时也能连续输入或切换分类。
  const pending = useRef(params)
  const [query, setQuery] = useState(params.get('q') ?? '')
  useLayoutEffect(() => {
    pending.current = params
    setQuery(params.get('q') ?? '')
  }, [params])

  function change(values: { q?: string; section?: string }) {
    const next = new URLSearchParams(pending.current)
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    if (values.q !== undefined) setQuery(values.q)
    pending.current = next
    setCollapsed([])
    setParams(next, { replace: true })
  }

  function select(id: string, clearQuery = false) {
    setPickerOpen(false)
    change(clearQuery ? { section: id, q: '' } : { section: id })
    // 长列表中途换分类也从第一项开始。
    if (window.scrollY) window.scrollTo({ top: 0, behavior: 'instant' })
  }

  // 先全站匹配，再按分类显示，切换分类前就知道各有几条结果。
  const matches = searchPages(query, pages)
  const groups = new Map<string, SearchablePage[]>()
  const browsing = !query.trim()
  for (const page of matches) {
    const id = categoryOf(page)
    const group = groups.get(id) ?? []
    if (browsing && page.path === '/invest/start') group.unshift(page)
    else group.push(page)
    groups.set(id, group)
  }
  const visible = categories.filter(c => (!selected.id || c === selected) && groups.has(c.id))
  const count = selected.id ? groups.get(selected.id)?.length ?? 0 : matches.length
  const filtered = !!(query || selected.id)
  const allClosed = visible.every(c => collapsed.includes(c.id))

  function toggleAll() {
    setCollapsed(allClosed ? [] : visible.map(c => c.id))
    if (list.current && list.current.getBoundingClientRect().top < 0) {
      list.current.scrollIntoView({ block: 'start', behavior: 'instant' })
    }
  }

  const filters = (
    <div className="directory-filters" role="group" aria-label="按用途筛选">
      {[all, ...categories].map(({ id, title, icon: Icon }) => {
        const total = id ? groups.get(id)?.length ?? 0 : matches.length
        return (
          <button key={id} type="button" aria-pressed={selected.id === id} aria-description={`${total} 个入口`} onClick={() => select(id)}>
            <Icon size={17} aria-hidden="true" />
            <span>{title}</span>
            <small aria-hidden="true">{total}</small>
          </button>
        )
      })}
    </div>
  )

  return (
    <Page className="directory">
      <LakeHeader title="全站目录" landmark="signpost" subtitle={`${categories.length} 个分类，${pages.length} 个入口`}>
        <div className="directory-search">
          <Search size={19} aria-hidden="true" />
          <input type="search" ref={input} value={query} aria-label="筛选目录" placeholder="页面名或拼音首字母"
            onChange={e => change({ q: e.target.value })} />
          {query && <button type="button" aria-label="清除搜索" onClick={() => { change({ q: '' }); input.current?.focus() }}>
            <X size={17} aria-hidden="true" />
          </button>}
        </div>
      </LakeHeader>

      <div className="directory-layout">
        <div className="directory-sidebar">{filters}</div>
        <div className="directory-main" ref={list}>
          <div className={`directory-bar${filtered ? ' is-filtered' : ''}`}>
            <button className="directory-choose" type="button" aria-haspopup="dialog" aria-expanded={pickerOpen} aria-label={`选择分类，当前${selected.title}`}
              onClick={() => setPickerOpen(true)}>
              <selected.icon size={17} aria-hidden="true" />{selected.title}<ChevronDown size={15} aria-hidden="true" />
            </button>
            <span role="status">{count} 个入口</span>
            {filtered ? (
              <button type="button" onClick={() => select('', true)}><X size={16} aria-hidden="true" />清空筛选</button>
            ) : (
              <button type="button" onClick={toggleAll}>
                {allClosed ? <ChevronsUpDown size={16} aria-hidden="true" /> : <ChevronsDownUp size={16} aria-hidden="true" />}
                {allClosed ? '展开全部' : '收起全部'}
              </button>
            )}
          </div>
          <nav className="directory-results" aria-label="目录结果">
            {visible.map(({ id, title, icon: Icon }) => {
              const items = groups.get(id)!
              const closed = collapsed.includes(id)
              return (
                <section key={id} className="directory-group" aria-labelledby={'dir-' + id}>
                  <h2>
                    <button type="button" aria-expanded={!closed} aria-controls={'links-' + id}
                      onClick={() => setCollapsed(ids => closed ? ids.filter(i => i !== id) : [...ids, id])}>
                      <Icon size={20} aria-hidden="true" />
                      <span id={'dir-' + id}>{title}</span>
                      <small>{items.length}<span className="visually-hidden"> 个入口</span></small>
                      <ChevronDown size={17} aria-hidden="true" />
                    </button>
                  </h2>
                  <div id={'links-' + id} hidden={closed}>
                    <DirectoryLinks items={items} browsing={browsing} />
                  </div>
                </section>
              )
            })}
            {!count && (
              <div className="directory-empty">
                <SearchX size={30} aria-hidden="true" />
                <h2>{selected.id ? `「${selected.title}」里没有匹配的页面` : '没找到匹配的页面'}</h2>
                {matches.length ? (
                  <button type="button" className="ss-btn ss-btn--primary" onClick={() => select('')}>
                    查看其他分类的 {matches.length} 个结果 <ArrowRight size={16} aria-hidden="true" />
                  </button>
                ) : <p>试试更短的关键词，或输入页面名的拼音首字母。</p>}
              </div>
            )}
          </nav>
        </div>
      </div>
      <Dialog className="directory-picker" open={pickerOpen} onClose={() => setPickerOpen(false)}
        title="选择分类" actions={<button type="button" className="ss-btn ss-btn--ghost" onClick={() => setPickerOpen(false)}>取消</button>}>
        {filters}
      </Dialog>
    </Page>
  )
}
