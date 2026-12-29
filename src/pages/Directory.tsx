import React from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowUpRight, BookOpen, Bot, BriefcaseBusiness, Building2, ChartLine, Layers, Compass, Flame, FlaskConical, History, Network, Newspaper, Search, X, Zap } from 'lucide-react'
import { Page } from '../components/ui'
import { glueNumbers } from '../utils/plainWrap'
import SmartLink from '../components/SmartLink'
import { INVEST_DESKS, SEARCHABLE_PAGES, investSearchExtras, searchPages, type SearchablePage } from '../data/siteMap'
import '../styles/directory.css'

const icons: Record<string, typeof Search> = {
  plan: BriefcaseBusiness, company: Building2, industry: Network, midterm: Flame, shortterm: Zap, market: ChartLine, news: Newspaper, funds: Layers, lab: FlaskConical, library: BookOpen,
}
// 旧版 ?section= 参数：估值分析、候选与跟踪已并入公司研究
const legacySection: Record<string, string> = { tools: 'company', follow: 'company' }
const categories = [
  ...INVEST_DESKS.map(({ id, title }) => ({ id, title, icon: icons[id] })),
  { id: 'ai', title: 'AI实验室', icon: Bot },
  { id: 'life', title: '自由之路', icon: Compass },
  { id: 'read', title: '阅读与笔记', icon: BookOpen },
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

function firstVisitLabel(page: SearchablePage): React.ReactNode {
  const duration = page.desc?.match(/\d+ 分钟/)?.[0]
  return glueNumbers(`第一次来？先${duration ? `用 ${duration}` : ''}看看自己适合哪条投资路线`)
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
  return { ...p, category, group: [p.group, categories.find(c => c.id === category)?.title, hints[p.path], extras.get(p.path)].join(' ') }
})

export default function Directory(): JSX.Element {
  const [params, setParams] = useSearchParams()
  const section = params.get('section') ?? ''
  const selected = categories.find(c => c.id === (legacySection[section] ?? section))?.id
  const query = params.get('q') ?? ''
  const matches = searchPages(query, pages.filter(p => !selected || p.category === selected))
  function change(key: 'section' | 'q', value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }

  return (
    <Page className="directory">
      <h1 data-scene="journal">全站目录</h1>
      <div className="directory-bar">
        <label className="directory-search">
          <Search size={18} aria-hidden="true" />
          <input type="search" value={query} aria-label="筛选目录" placeholder="输入页面名、关键词或拼音首字母" onChange={e => change('q', e.target.value)} />
        </label>
        <span role="status">{matches.length} 个入口</span>
        {(query || selected) && <button type="button" onClick={() => setParams({}, { replace: true })}><X size={15} aria-hidden="true" />清空筛选</button>}
      </div>
      <div className="directory-filters" role="group" aria-label="按用途筛选">
        <button type="button" aria-pressed={!selected} onClick={() => change('section', '')}>全部</button>
        {categories.map(c => <button key={c.id} type="button" aria-pressed={selected === c.id} onClick={() => change('section', c.id)}>{c.title}</button>)}
      </div>
      <nav className="directory-results" aria-label="目录结果">
        {categories.map(({ id, title, icon: Icon }) => {
          const group = matches.filter(p => categoryOf(p) === id)
          if (!group.length) return null
          const firstVisit = !query.trim() && id === 'plan'
          if (firstVisit) group.sort((a, b) => Number(b.path === '/invest/start') - Number(a.path === '/invest/start'))
          return (
            <section key={id} aria-labelledby={'dir-' + id}>
              <h2 id={'dir-' + id}><Icon size={20} aria-hidden="true" />{title}</h2>
              <ul>{group.map(page => (
                <li key={page.path}>
                  <SmartLink to={page.path}>
                    <span>{firstVisit && page.path === '/invest/start' ? firstVisitLabel(page) : page.label}</span>
                    {hints[page.path] && <small>{hints[page.path]}</small>}
                    <ArrowUpRight size={15} aria-hidden="true" />
                  </SmartLink>
                </li>
              ))}</ul>
            </section>
          )
        })}
        {!matches.length && <p>没找到匹配的页面。试试其他关键词，或清空筛选查看全部入口。</p>}
      </nav>
    </Page>
  )
}
