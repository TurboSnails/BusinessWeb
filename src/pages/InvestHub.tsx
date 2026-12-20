import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import {
  Activity, Archive, ArrowLeftRight, ArrowRight, ArrowUpRight, Banknote, BookOpen, Bot, BriefcaseBusiness,
  Building2, Calculator, CalendarDays, Car, ChartColumn, ChartLine, ChartNoAxesCombined, ChartPie, ChevronDown,
  ChevronRight, CircleCheck, ClipboardCheck, Compass, Cpu, Database, Dna, Factory, FileChartColumn, Flame, FlaskConical,
  Gauge, GitCompareArrows, Globe2, Grid3X3, HeartPulse, History, Landmark, Layers, Library, ListChecks, ListFilter,
  Microscope, Network, Newspaper, NotebookPen, PanelTop, PieChart, Radar, RefreshCw, Scale, Search, ShieldCheck,
  Sparkles, Star, Target, Telescope, Timer, TrendingUp, Wallet, Waves, X, type LucideIcon,
} from 'lucide-react'
import { useListReturn } from '../hooks/useListReturn'
import SmartLink from '../components/SmartLink'
import { Page } from '../components/ui'
import { INVEST_DESKS, INVEST_GROUPS, SEARCHABLE_PAGES, investSearchExtras, resolveInvestTarget, searchPages, type HubGroup, type HubLink, type SearchablePage } from '../data/siteMap'
import { isAbsoluteUrl, withBase } from '../data/notesLinks'
import { OWNER_LINES, OWNER_SLOTS } from '../features/investment-plan/ownerPortfolio'
import { readLocalCandidates } from '../features/research-review/myReview'
import { HomeMarket } from '../features/invest-desk/HomeMarket'
import { PersonalOverview } from '../features/invest-home/PersonalOverview'
import { DEEP_LIMIT, companyCodeHits, deepInvestHits, mergeDeepHits, titleMatches, useCompanyCodes, useDeepIndex, type DeepHit } from '../features/invest-search/deepSearch'
import '../styles/hub-pages.css'
import '../styles/invest-hub.css'
import '../features/invest-home/daily.css'

const TopicDesk = React.lazy(() => import('../features/mid-term/TopicDesk'))

const planSections = [
  // 2026-12-21 起先看自己的持仓与复查，再看市场与仓位规则
  ['personal', '我的投资'], ['mandate', '市场信号'], ['position-rules', '仓位规则'], ['portfolio', '作者示例'],
] as const

const icons: Record<string, LucideIcon> = {
  plan: PieChart, company: Building2, industry: Network, midterm: Flame, market: ChartLine, news: Newspaper, funds: Layers, lab: FlaskConical, library: BookOpen,
}

// 按目标地址统一入口图标，目录与搜索结果共用。
const entryIcons: Record<string, LucideIcon> = {
  '/candidates?tab=research': ListChecks, '/radar': Radar, '/earnings': CalendarDays, '/invest/news': Newspaper, '/invest/macro-calendar': Landmark,
  '/invest/index-valuation?tab=bogle': Calculator, '/monitor?tab=market-cycle': RefreshCw,
  '/invest/my-rules': ShieldCheck, '/investment-plan-2026': CalendarDays, '/invest/my-plan': PieChart,
  '/research-notes': Building2, '/invest/us-data': Database, '/invest/national-team': Landmark,
  '/industry-landscape': Factory, '/future-trends': Telescope, '/invest/narrative': Waves,
  '/invest/ai-token-economics': Network, '/invest/mid-term/ai': Sparkles, '/invest/mid-term/oncology': Dna,
  '/invest/mid-term/adas': Car, '/invest/mid-term/robotics': Bot, '/invest/mid-term/cn-semis': Cpu,
  '/invest/mid-term/biotech-global': Microscope, '/dcf': Calculator, '/invest/comprehensive-valuation': Scale,
  '/valuation': PanelTop, '/candidates': Star, '/watch': Radar, '/pulse': Globe2, '/monitor': Gauge,
  '/invest/macro-masters': BriefcaseBusiness, '/invest/polymarket': ChartPie, '/daily-analysis': CalendarDays,
  '/sector-rotation': RefreshCw, '/limit-up-analysis': TrendingUp, '/market-mood': Activity, '/ths-mood': ChartColumn,
  '/invest/index-valuation': ChartLine, '/index-panorama/': Grid3X3, '/jixing': Star, '/invest/etf': Layers,
  '/industry-etf': ListFilter, '/invest/tech-etf-compare': GitCompareArrows, '/notes': NotebookPen,
  '/grid-trading': Grid3X3, '/train/': Target, '/invest/train-backtests': History,
  '/invest/cbond-double-low-guide': Banknote, '/invest/bear-market-options': ShieldCheck,
  '/invest/strategy-lab': FlaskConical, '/invest/strategy-health': HeartPulse, '/invest/verified': CircleCheck,
  '/invest/factor-lab': Microscope, '/invest/fundamental-quant': ListFilter, '/lab/portfolio-rebalance': Scale,
  '/lab/etf-timing': Timer, '/lab/etf-signal-plans': GitCompareArrows, '/lab/etf-macd-good': ChartNoAxesCombined,
  '/lab/etf-hs300-timing': Landmark, '/lab/etf-flow': ArrowLeftRight, '/lab/etf-uptrend': TrendingUp,
  '/lab/etf-watch-pool': Radar, '/first-book': BookOpen, '/invest/blogger-views': Newspaper,
  '/ai/ai-skills': Bot, '/invest/review': ClipboardCheck, '/invest/bond-fund-report': FileChartColumn,
  '/money-freedom': Wallet, '/invest/start': Compass,
}

interface HubItem extends SearchablePage { short?: string }

const entryTitle = (link: HubLink) => {
  if (link.path === '/invest/my-plan') return '作者模拟持仓'
  if (link.path === '/invest/my-rules') return '作者的策略'
  if (link.path === '/research-notes') return '公司库与个股查询'
  return link.label
}
const entryDetail = (link: HubLink) => link.path === '/research-notes' ? '查业务、评级与林奇分类' : link.short
const pages = new Map(SEARCHABLE_PAGES.map(page => [page.path, page]))
// 搜索范围：每个入口的名称、短说明、完整用途、旧页名、拼音首字母，以及它所在的工作区与组
const searchable = INVEST_DESKS.flatMap(desk => desk.groups.flatMap(group => group.links.map(link => {
  const page = pages.get(link.path)
  return {
    ...page, path: link.path, label: entryTitle(link), group: desk.title + ' · ' + group.title, short: entryDetail(link),
    desc: [link.short, link.desc, page?.label, investSearchExtras(link.path, group.id)].join(' '),
  }
}))).concat([{ ...pages.get('/invest/start')!, short: undefined, desc: '入门自测 新手 定投 从这里开始' }]) as HubItem[]

// 页面入口组已列出的地址，深层结果不再重复
const HUB_PATHS: ReadonlySet<string> = new Set([...INVEST_GROUPS.flatMap(g => g.links.map(l => l.path)), '/invest/start'])

function Arrow() {
  return <ArrowUpRight size={16} aria-hidden="true" />
}

function Entry({ path, title, detail, tag }: { path: string; title: string; detail?: string; tag?: string }) {
  const Icon = entryIcons[path] ?? (tag ? Archive : Library)
  return (
    <SmartLink to={path} className="inv-entry">
      <Icon className="inv-symbol" size={21} aria-hidden="true" />
      <span><strong>{title}{tag && <em>{tag}</em>}</strong>{detail && <small>{detail}</small>}</span>
      <Arrow />
    </SmartLink>
  )
}

function DeepEntry({ hit }: { hit: DeepHit }) {
  const body = <>
    <span>
      <strong>{hit.title}{hit.archived && <em>已舍弃</em>}</strong>
      <small>{[hit.kind, hit.parent && '在「' + hit.parent + '」'].filter(Boolean).join(' · ')}</small>
      <small>{hit.where}</small>
    </span>
    <Arrow />
  </>
  // 索引标了需整页加载的地址（站外或静态页）用普通链接，并补部署前缀
  if (hit.full && !isAbsoluteUrl(hit.path)) return <a href={withBase(hit.path)} className="inv-entry">{body}</a>
  return <SmartLink to={hit.path} className="inv-entry">{body}</SmartLink>
}

/** 一组入口：页签（tabOf）收在主入口下方，次要入口放最后 */
function GroupEntries({ group }: { group: HubGroup }) {
  const subsOf = (path: string) => group.links.filter(l => l.tabOf === path)
  const mains = group.links.filter(l => !l.tabOf && !l.minor)
  const minors = group.links.filter(l => !l.tabOf && l.minor)
  const row = (l: HubLink) => {
    if (l.path === '/invest/my-plan') {
      return <li key={l.path} className="inv-item inv-item--wide">
        <Link to={l.path} className="inv-entry inv-holdings">
          <PieChart size={24} aria-hidden="true" />
          <span><strong>{entryTitle(l)}</strong><small>{l.short}</small></span>
          <span className="inv-holdings__count">{OWNER_SLOTS.length} 个已配置仓位 · {OWNER_LINES.length} 只证券</span>
          <ArrowRight size={19} aria-hidden="true" />
        </Link>
      </li>
    }
    const subs = subsOf(l.path)
    return <li key={l.path} className="inv-item">
      <Entry path={l.path} title={entryTitle(l)} detail={entryDetail(l)} tag={l.archived ? '已舍弃' : undefined} />
      {subs.length > 0 && <ul className="inv-subs" aria-label={l.label + ' 的页签'}>
        {subs.map(s => <li key={s.path}><Entry path={s.path} title={s.label} detail={s.short} /></li>)}
      </ul>}
    </li>
  }
  return <ul className="inv-list">
    {mains.map(row)}
    {minors.map(row)}
  </ul>
}

export default function InvestHub(): JSX.Element {
  const { search, hash, key } = useLocation()
  const navType = useNavigationType()
  const params = new URLSearchParams(search)
  const query = params.get('q') ?? ''
  const [candidates, setCandidates] = useState(readLocalCandidates)
  const mine = candidates.status === 'ok' ? candidates.items.length : 0
  useEffect(() => {
    const refresh = () => setCandidates(readLocalCandidates())
    let day = new Date().toDateString()
    const timer = window.setInterval(() => {
      const next = new Date().toDateString()
      if (next !== day) { day = next; refresh() }
    }, 60000)
    window.addEventListener('focus', refresh)
    window.addEventListener('storage', refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [])
  const anchor = hash === '#invest-annex-title' ? 'verify' : hash.replace(/^#invest-/, '')
  const { desk, groupId: resolvedGroup } = resolveInvestTarget(params.get('section'), anchor)
  const groupId = desk.id === 'plan' && anchor === 'position-rules' ? anchor : resolvedGroup
  const results = useMemo(() => query.trim() ? searchPages(query, searchable) as HubItem[] : null, [query])
  const { state: deepIndex, retry } = useDeepIndex(query.trim())
  const company = useCompanyCodes(query.trim())
  const companies = company.state.status === 'ready' ? company.state.index : null
  const exact = useMemo(() => {
    const codes = companyCodeHits(query, companies).filter(h => !HUB_PATHS.has(h.path))
    // CBRS、SLV 等持仓可能还没有公司档案，给精确代码一个直接可用的行情入口。
    const holding = OWNER_LINES.find(l => l.code === query.trim().toUpperCase())
    if (!codes.length && holding) {
      codes.push({ path: '/invest/us-data?tab=stock&s=' + encodeURIComponent(holding.code),
        title: holding.code + ' ' + holding.name, kind: '持仓行情', where: '市场观察 · 美股数据中心', strong: true })
    }
    return codes
  }, [companies, query])
  const deep = useMemo(() => {
    if (!results || deepIndex.status !== 'ready') return []
    const other = deepInvestHits(query, deepIndex.index, HUB_PATHS)
    return mergeDeepHits(exact, other).slice(exact.length)
  }, [results, deepIndex, exact, query])
  const list = useListReturn<{ expanded: boolean }, HTMLDivElement>()
  const [expanded, setExpanded] = useState(list.view?.expanded ?? false)
  useEffect(() => setExpanded(list.view?.expanded ?? false), [query, list.view])
  const firstAdded = useRef<HTMLLIElement>(null)
  const shown = expanded ? deep : deep.slice(0, DEEP_LIMIT)
  const navigate = useNavigate()
  function filter(q: string) {
    const next = new URLSearchParams({ section: desk.id })
    if (desk.id === 'plan' && params.has('market')) next.set('market',params.get('market')!)
    if (q) next.set('q', q)
    navigate({ search: next.toString(), hash }, { replace: true, preventScrollReset: true })
  }

  // 旧的 ?section=tools / follow、步骤跳转和 #invest-<组> 锚点：滚到对应的组
  useEffect(() => {
    if (results || (desk.id === 'midterm' && navType === 'REPLACE')) return
    // 在原位置切换市场，不把已滚动的页面拉回顶部。
    if (desk.id === 'plan' && navType === 'REPLACE' && !groupId) return
    if (groupId) {
      document.getElementById('invest-' + groupId)?.scrollIntoView?.({ block: 'start' })
    } else if (navType !== 'POP' && !hash) {
      // 从侧栏切换分类时，避免沿用上一分类的阅读位置。
      window.scrollTo(0, 0)
    }
  }, [desk.id, groupId, results, key, navType, hash])

  // 研究步骤（相邻同名的组并为一步）：{ 名称, 第一个组 }
  const steps = desk.groups.flatMap(g => {
    const name = desk.stages?.[g.id]
    return name && !desk.groups.slice(0, desk.groups.indexOf(g)).some(x => desk.stages?.[x.id] === name) ? [{ name, first: g.id }] : []
  })
  const strong = results?.filter(r => titleMatches(query, r.label, r.p)) ?? []
  const weak = results?.filter(r => !strong.includes(r)) ?? []
  const deepFirst = deep.some(h => h.strong)
  const total = results?.length ?? 0
  const hitCount = deep.length + exact.length
  const failed = deepIndex.status === 'error' || company.failed
  const status = [
    total && hitCount ? `找到 ${total} 个入口，另有 ${hitCount} 条页签、章节与研究`
      : total ? `找到 ${total} 个入口`
      : hitCount ? `找到 ${hitCount} 条页签、章节与研究`
      : deepIndex.status === 'loading' || company.state.status === 'loading' ? '正在查找页签、章节与研究…'
      : failed ? '' : '没有找到匹配的页面，试试公司、估值或 ETF。',
    deepIndex.status === 'error' && '页签与章节暂时没载入',
    company.failed && '公司索引暂时没载入',
  ].filter(Boolean).join('，')
  const resultList = (items: HubItem[]) => <ul className="inv-list inv-list--results">
    {items.map(r => <li key={r.path} className="inv-item">
      <Entry path={r.path} title={r.label} detail={[r.group, r.short].filter(Boolean).join(' · ')} tag={r.archived ? '已舍弃' : undefined} />
    </li>)}
  </ul>
  const deepSection = deep.length > 0 && <section className="inv-group inv-deep" aria-label="页签、章节与研究">
    <h3>页签、章节与研究 <span>{deep.length}</span></h3>
    <ul className="inv-list inv-list--results">
      {shown.map((h, i) => <li key={h.path} ref={i === DEEP_LIMIT ? firstAdded : undefined} className="inv-item">
        <DeepEntry hit={h} />
      </li>)}
    </ul>
    {deep.length > DEEP_LIMIT && <button type="button" className="inv-more" aria-expanded={expanded}
      onClick={e => {
        const button = e.currentTarget
        setExpanded(!expanded)
        const keyboard = e.detail === 0
        if (expanded || keyboard) requestAnimationFrame(() => {
          const target = expanded ? button : firstAdded.current?.querySelector('a')
          if (keyboard) target?.focus({ preventScroll: true })
          target?.scrollIntoView?.({ block: expanded ? 'center' : 'nearest', behavior: 'instant' })
        })
      }}>
      {expanded ? '收起，只看前 ' + DEEP_LIMIT + ' 条' : `查看更多（已显示 ${DEEP_LIMIT} / 共 ${deep.length} 条）`}
    </button>}
  </section>

  return (
    <Page className="hub-page invest-hub">
      <div className="inv-mast">
        <h1>投资</h1>
        <div className="inv-search">
          <Search size={17} aria-hidden="true" />
          <input type="search" placeholder="搜公司、代码、工具或研究" aria-label="搜索全部投资页面" value={query} onChange={e => filter(e.target.value)} />
          {query && <button type="button" aria-label="清空搜索" onClick={() => filter('')}><X size={16} /></button>}
        </div>
        <nav className="inv-quick" aria-label="投资快捷入口">
          <Link to="/research-notes"><Building2 size={17} aria-hidden="true" />公司查询</Link>
          <Link to="/invest/news"><Newspaper size={17} aria-hidden="true" />财经热点</Link>
          <Link to="/candidates"><ListChecks size={17} aria-hidden="true" />候选池{mine > 0 && <span className="inv-quick__n"> · {mine}</span>}</Link>
          <Link to="/earnings"><ChartLine size={17} aria-hidden="true" />财报日历</Link>
          <Link to="/watch"><Layers size={17} aria-hidden="true" />市场快览</Link>
          <Link to="/invest/start" className="inv-quick__start"><Compass size={17} aria-hidden="true" />入门自测</Link>
        </nav>
      </div>
      <div className="inv-desk">
        <div className="inv-sidebar">
          <nav className="inv-rail" aria-label="投资分类">
            {INVEST_DESKS.map(d => {
              const Icon = icons[d.id]
              return <Link key={d.id} to={'?section=' + d.id} preventScrollReset aria-label={d.title} aria-current={!results && desk === d ? 'page' : undefined}>
                <Icon size={19} aria-hidden="true" /><span>{d.title}</span><ChevronRight size={15} aria-hidden="true" />
              </Link>
            })}
          </nav>
          {!results && desk.groups.length > 1 && (
            <nav className="inv-index" data-desk={desk.id} aria-label={desk.title + '分组导航'}>
              <strong>本页目录</strong>
              {desk.id === 'plan' ? planSections.map(([id, title]) => (
                <Link key={id} to={{ search, hash: '#invest-' + id }} preventScrollReset
                  aria-current={groupId === id ? 'location' : undefined}>{title}</Link>
              )) : desk.groups.map(group => (
                <Link key={group.id} to={{ search: '?section=' + desk.id, hash: '#invest-' + group.id }}
                  preventScrollReset aria-current={groupId === group.id ? 'location' : undefined}>
                  <span>{group.title}</span>
                  <span aria-hidden="true">{group.links.length}</span>
                </Link>
              ))}
            </nav>
          )}
        </div>
        <div className="inv-body" ref={list.root} onClickCapture={e => (results || desk.id === 'midterm') && list.remember(e, { expanded })}>
          <div className="inv-head">
            <h2>{results ? '搜索结果' : desk.title}</h2>
            {!results && desk.id === 'plan' && <nav className="inv-account" aria-label="持仓快捷入口">
              <Link to="/invest/returns"><Wallet size={16} aria-hidden="true" />持仓账本</Link>
              <Link to="/invest/portfolio-risk"><ShieldCheck size={16} aria-hidden="true" />组合风险</Link>
            </nav>}
            {!results && steps.length > 1 && <nav className="inv-jump" aria-label={desk.title + '的研究步骤'}>
              {steps.map((step, i) => <Link key={step.name} to={{ search: '?section=' + desk.id, hash: '#invest-' + step.first }} preventScrollReset><b>{i + 1}</b>{step.name}</Link>)}
            </nav>}
          </div>
          {results ? <>
            <div className="inv-feedback">
              <p className="inv-note" role="status">{status}</p>
              {failed && <button type="button" className="btn-ghost" onClick={() => {
                if (deepIndex.status === 'error') retry()
                if (company.failed) company.retry()
              }}>重试</button>}
            </div>
            {exact.length > 0 && <section className="inv-group inv-deep" aria-label="证券代码匹配">
              <h3>证券代码匹配</h3>
              <ul className="inv-list inv-list--results">
                {exact.map(hit => <li key={hit.path} className="inv-item"><DeepEntry hit={hit} /></li>)}
              </ul>
            </section>}
            {strong.length > 0 && resultList(strong)}
            {deepFirst && deepSection}
            {weak.length > 0 && <>
              {(strong.length > 0 || deepFirst) && <h3 className="inv-weak">说明里提到</h3>}
              {resultList(weak)}
            </>}
            {!deepFirst && deepSection}
          </> : desk.id === 'midterm' ? (
            <section id="invest-midterm" className={'inv-group' + (groupId === 'midterm' ? ' is-target' : '')} aria-label="热门题材研究">
              <React.Suspense fallback={<GroupEntries group={desk.groups[0]} />}>
                <TopicDesk />
              </React.Suspense>
            </section>
          ) : <>
            {desk.id === 'plan' ? <PersonalOverview candidates={candidates}>
              <div id="invest-mandate">
                <Link to="/invest/daily" className="inv-daily"><CalendarDays size={18} aria-hidden="true"/>每日决策中心 · 组合体检与模拟调仓 ↗</Link>
                <HomeMarket />
              </div>
            </PersonalOverview> : <p className="inv-question">{desk.question}</p>}
            {desk.groups.map((group, index) => {
              if (group.id === 'personal' || group.id === 'mandate') return null
              const stageIndex = steps.findIndex(step => step.first === group.id)
              return <section key={group.id} id={'invest-' + group.id} data-tone={index % 5}
                className={'inv-group inv-category' + (groupId === group.id ? ' is-target' : '')}>
                {stageIndex >= 0 && <p className="inv-stage"><b>{stageIndex + 1}</b>{steps[stageIndex].name}</p>}
                <div className="inv-panel">
                  {group.collapsed
                    ? <details open={group.id === groupId}>
                        <summary className="inv-heading">
                          <span>
                            <strong>{group.title} · {group.links.length} 项</strong>
                            {group.hint && <small>{group.hint}</small>}
                          </span>
                          <ChevronDown size={18} aria-hidden="true" />
                        </summary>
                        <GroupEntries group={group} />
                      </details>
                    : <>
                        <div className="inv-heading">
                          <h3>{group.title}</h3>
                          {group.hint && <p>{group.hint}</p>}
                        </div>
                        <GroupEntries group={group} />
                      </>}
                </div>
              </section>
            })}
          </>}
        </div>
      </div>
    </Page>
  )
}
