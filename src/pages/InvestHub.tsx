import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Details } from '../components/ui/Details'
import { Link, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import {
  Activity, Archive, ArrowLeftRight, Banknote, BookOpen, Bot, BriefcaseBusiness,
  Building2, Calculator, CalendarDays, Car, ChartColumn, ChartLine, ChartNoAxesCombined, ChartPie,
  ChevronRight, CircleCheck, ClipboardCheck, Compass, Cpu, Database, Dna, Factory, FileChartColumn, FlaskConical,
  Gauge, GitCompareArrows, Globe2, Grid3X3, HeartPulse, History, Landmark, Layers, Library, ListChecks, ListFilter,
  Microscope, Network, Newspaper, NotebookPen, PanelTop, PieChart, Radar, RefreshCw, Scale, Search, ShieldCheck,
  Sparkles, Star, Target, Telescope, Timer, TrendingUp, Wallet, Waves, X, type LucideIcon, Zap,
} from 'lucide-react'
import { useListReturn } from '../hooks/useListReturn'
import SmartLink from '../components/SmartLink'
import { DESK_ICONS } from '../components/invest-menu/deskIcons'
import { CompanyIcon } from '../components/CompanyIcon'
import { Page } from '../components/ui'
import { INVEST_DESKS, INVEST_GROUPS, SEARCHABLE_PAGES, investSearchExtras, resolveInvestTarget, searchPages, type HubGroup, type HubLink, type SearchablePage } from '../data/siteMap'
import { isAbsoluteUrl, withBase } from '../data/notesLinks'
import { OWNER_LINES, OWNER_SLOTS } from '../features/investment-plan/ownerPortfolio'
import { readLocalCandidates } from '../features/research-review/myReview'
import { HomeMarket } from '../features/invest-desk/HomeMarket'
import { HomeHero } from '../features/invest-home/HomeHero'
import { DailyActions } from '../features/strategy-guide/DailyActions'
import { PersonalOverview } from '../features/invest-home/PersonalOverview'
import { Lake } from '../features/sky/Lake'
import { useSky } from '../features/sky/useSky'
import { cnDate } from '../utils/almanac'
import { useMinuteClock } from '../utils/useMinuteClock'
import { DEEP_LIMIT, companyCodeHits, deepInvestHits, mergeDeepHits, titleMatches, useCompanyCodes, useDeepIndex, type DeepHit } from '../features/invest-search/deepSearch'
import '../styles/hub-pages.css'
import '../styles/refine.css'
import '../styles/invest-home-refine.css'

const TopicDesk = React.lazy(() => import('../features/mid-term/TopicDesk'))
const ShortTermDesk = React.lazy(() => import('../features/short-term-theme/ShortTermDesk'))

const planSections = [
  // 与今日决策和日程下方的页面顺序一致
  ['mandate', '市场信号'], ['personal', '我的投资'], ['position-rules', '仓位规则'], ['portfolio', '作者示例'],
] as const

function InvestMast({ query, filter, mine }: { query: string; filter: (q: string) => void; mine: number }) {
  const { phase } = useSky()
  const now = useMinuteClock()
  const input = useRef<HTMLInputElement>(null)
  return (
    <header className="lake-mast inv-mast">
      <div className="lake-view inv-view" data-sky={phase}>
        <Lake phase={phase} landmark="lighthouse" />
        <div className="inv-title">
          <h1>投资</h1>
          <span>{cnDate(now)}</span>
        </div>
        <div className="inv-search">
          <Search size={18} aria-hidden="true" />
          <input ref={input} type="search" placeholder="搜公司、代码、工具或研究" aria-label="搜索全部投资页面"
            value={query} onChange={e => filter(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Escape' && query) { e.preventDefault(); filter('') }
            }} />
          {query && <button type="button" aria-label="清空搜索" onClick={() => {
            filter('')
            input.current?.focus()
          }}><X size={17} aria-hidden="true" /></button>}
        </div>
      </div>
      {!query.trim() && <nav className="inv-quick" aria-label="投资快捷入口">
        <Link to="/research-notes"><Building2 aria-hidden="true" />公司查询</Link>
        <Link to="/invest/news"><Newspaper aria-hidden="true" />财经热点</Link>
        <Link to="/candidates"><Star aria-hidden="true" />候选池{mine > 0 && <span>{mine}</span>}</Link>
        <Link to="/earnings"><CalendarDays aria-hidden="true" />财报日历</Link>
        <Link to="/watch"><Radar aria-hidden="true" />市场快览</Link>
        <Link to="/invest/start"><Compass aria-hidden="true" />入门自测</Link>
      </nav>}
    </header>
  )
}

/** 窄屏仅滚动分类栏，让选中项可见，保留页面的纵向阅读位置。 */
function InvestCategories({ current }: { current: string }) {
  const rail = useRef<HTMLElement>(null)
  useEffect(() => {
    const nav = rail.current
    const active = nav?.querySelector<HTMLElement>('[aria-current]')
    if (!nav || !active) return
    const reveal = () => { nav.scrollLeft = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2 }
    reveal()
    window.addEventListener('resize', reveal)
    return () => window.removeEventListener('resize', reveal)
  }, [current])
  return <nav ref={rail} className="rf-panel inv-rail" aria-label="投资分类">
    {INVEST_DESKS.map(d => {
      const Icon = DESK_ICONS[d.id]
      return <Link key={d.id} to={'?section=' + d.id} preventScrollReset aria-label={d.title} aria-current={current === d.id ? 'page' : undefined}>
        <Icon className="rf-icon" aria-hidden="true" /><span>{d.title}</span>
      </Link>
    })}
  </nav>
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
  '/invest/mid-term/biotech-global': Microscope, '/invest/short-term-theme': Zap, '/dcf': Calculator, '/invest/comprehensive-valuation': Scale,
  '/valuation': PanelTop, '/candidates': Star, '/watch': Radar, '/pulse': Globe2, '/monitor': Gauge,
  '/invest/macro-masters': BriefcaseBusiness, '/invest/polymarket': ChartPie, '/daily-analysis': CalendarDays,
  '/sector-rotation': RefreshCw, '/limit-up-analysis': TrendingUp, '/market-mood': Activity, '/ths-mood': ChartColumn,
  '/invest/index-valuation': ChartLine, '/index-panorama/': Grid3X3, '/jixing': Star, '/invest/etf': Layers,
  '/industry-etf': ListFilter, '/invest/tech-etf-compare': GitCompareArrows, '/notes': NotebookPen,
  '/grid-trading': Grid3X3, '/train/': Target, '/invest/train-backtests': History,
  '/invest/cbond-double-low-guide': Banknote, '/invest/bear-market-options': ShieldCheck,
  '/invest/strategies': Library, '/invest/strategy-lab': FlaskConical, '/invest/strategy-health': HeartPulse, '/invest/verified': CircleCheck,
  '/invest/factor-lab': Microscope, '/invest/fundamental-quant': ListFilter, '/lab/portfolio-rebalance': Scale,
  '/lab/etf-timing': Timer, '/lab/etf-signal-plans': GitCompareArrows, '/lab/etf-macd-good': ChartNoAxesCombined,
  '/lab/etf-hs300-timing': Landmark, '/lab/etf-flow': ArrowLeftRight, '/lab/etf-uptrend': TrendingUp,
  '/lab/etf-watch-pool': Radar, '/first-book': BookOpen, '/invest/blogger-views': Newspaper,
  '/ai/ai-skills': Bot, '/invest/review': ClipboardCheck, '/invest/bond-fund-report': FileChartColumn,
  '/money-freedom': Wallet, '/invest/start': Compass,
}

interface HubItem extends SearchablePage { short?: string }

const entryTitle = (link: HubLink) => {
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
  return <ChevronRight className="inv-go" size={16} aria-hidden="true" />
}

function Entry({ path, title, detail, tag, note }: { path: string; title: string; detail?: string; tag?: string; note?: string }) {
  const Icon = entryIcons[path] ?? (tag ? Archive : Library)
  return (
    <SmartLink to={path} className="inv-entry">
      <span className="rf-mono"><Icon className="rf-icon" aria-hidden="true" /></span>
      <span><strong>{title}{tag && <em className="rf-tag">{tag}</em>}</strong>{detail && <small className="rf-sub">{detail}</small>}
        {note && <small className="rf-sub">{note}</small>}</span>
      <Arrow />
    </SmartLink>
  )
}

function DeepEntry({ hit }: { hit: DeepHit }) {
  const company = hit.path.match(/^\/research-notes\/(us|ndx|adr|hk|cn)\/([^/?#]+)$/)
  const stock = company ?? hit.path.match(/^\/invest\/us-data\?tab=(stock)&s=([^&]+)$/)
  const body = <>
    {stock && <CompanyIcon market={company ? stock[1] : 'us'} code={decodeURIComponent(stock[2])} />}
    <span>
      <strong>{hit.title}{hit.archived && <em className="rf-tag">已舍弃</em>}</strong>
      <small className="rf-sub">{[hit.kind, hit.parent && '在「' + hit.parent + '」'].filter(Boolean).join(' · ')}</small>
      <small className="rf-sub">{hit.where}</small>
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
  const items = [...mains, ...minors].map(link => ({ link, subs: subsOf(link.path) }))
  // 两列排布：带页签的入口占整行；落单的一项也占整行，不留空格
  let half = false
  const rows = items.map((item, i) => {
    const next = items[i + 1]
    const wide = item.subs.length > 0 || (!half && (!next || next.subs.length > 0))
    const right = half && !wide
    half = !wide && !half
    return { ...item, side: wide ? ' inv-item--wide' : right ? ' inv-item--right' : '' }
  })
  return <ul className="inv-list ui-tones">
    {rows.map(({ link: l, subs, side }) => <li key={l.path} className={'inv-item' + side}>
      <Entry path={l.path} title={entryTitle(l)} detail={entryDetail(l)} tag={l.archived ? '已舍弃' : undefined}
        note={l.path === '/invest/my-plan' ? `${OWNER_SLOTS.length} 个已配置仓位 · ${OWNER_LINES.length} 只证券` : undefined} />
      {subs.length > 0 && <ul className="inv-subs" aria-label={l.label + ' 的页签'}>
        {subs.map(s => <li key={s.path}><Entry path={s.path} title={s.label} detail={s.short} /></li>)}
      </ul>}
    </li>)}
  </ul>
}

export default function InvestHub(): JSX.Element {
  const { search, hash, key } = useLocation()
  const navType = useNavigationType()
  const params = new URLSearchParams(search)
  const query = params.get('q') ?? ''
  const [decisionReady, setDecisionReady] = useState(false)
  const onDecisionReady = useCallback(() => setDecisionReady(true), [])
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
    const next = new URLSearchParams()
    if (desk.id !== 'plan' || params.has('section')) next.set('section', desk.id)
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
  const resultList = (items: HubItem[]) => <ul className="rf-panel inv-list inv-list--results ui-tones">
    {items.map(r => <li key={r.path} className="inv-item">
      <Entry path={r.path} title={r.label} detail={[r.group, r.short].filter(Boolean).join(' · ')} tag={r.archived ? '已舍弃' : undefined} />
    </li>)}
  </ul>
  const deepSection = deep.length > 0 && <section className="inv-group inv-deep" aria-label="页签、章节与研究">
    <h3 className="rf-h2">页签、章节与研究 <span className="rf-sub">{deep.length}</span></h3>
    <ul className="rf-panel inv-list inv-list--results ui-tones">
      {shown.map((h, i) => <li key={h.path} ref={i === DEEP_LIMIT ? firstAdded : undefined} className="inv-item">
        <DeepEntry hit={h} />
      </li>)}
    </ul>
    {deep.length > DEEP_LIMIT && <button type="button" className="rf-btn inv-more" aria-expanded={expanded}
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
    <Page className="rf hub-page invest-hub">
      <InvestMast query={query} filter={filter} mine={mine} />
      {desk.id === 'plan' && !results && <HomeHero onDecisionReady={onDecisionReady} />}
      {!results && <InvestCategories current={desk.id} />}
      {!results && (desk.id === 'plan' || desk.id === 'lab') && <DailyActions key={desk.id} compact enabled={desk.id === 'lab' || decisionReady} />}
      <div className="inv-body" ref={list.root} onClickCapture={e => (results || desk.id === 'midterm') && list.remember(e, { expanded })}>
          <div className="rf-head inv-head">
            <h2 className="rf-h2">{results ? '搜索结果' : desk.title}</h2>
            {!results && desk.id === 'plan' && <nav className="inv-links" aria-label="持仓快捷入口">
              <Link to="/invest/strategies">策略总览</Link>
              <Link to="/invest/returns">持仓账本</Link>
              <Link to="/invest/portfolio-risk">组合风险</Link>
            </nav>}
            {!results && steps.length > 1 && <nav className="inv-links inv-jump" aria-label={desk.title + '的研究步骤'}>
              {steps.map((step, i) => <Link key={step.name} to={{ search: '?section=' + desk.id, hash: '#invest-' + step.first }} preventScrollReset><b>{i + 1}</b>{step.name}</Link>)}
            </nav>}
          </div>
          {!results && desk.id !== 'plan' && desk.id !== 'midterm' && <p className="rf-sub inv-question">{desk.question}</p>}
          {!results && desk.groups.length > 1 && (
            <nav className="inv-links inv-index" aria-label={desk.title + '分组导航'}>
              <strong className="rf-sub">本页目录</strong>
              {desk.id === 'plan' ? planSections.map(([id, title]) => (
                <Link key={id} to={{ search, hash: '#invest-' + id }} preventScrollReset
                  aria-current={groupId === id ? 'location' : undefined}>{title}</Link>
              )) : desk.groups.map(group => (
                <Link key={group.id} to={{ search: '?section=' + desk.id, hash: '#invest-' + group.id }}
                  preventScrollReset aria-current={groupId === group.id ? 'location' : undefined}>
                  <span>{group.title}</span>
                  <span className="rf-sub" aria-hidden="true">{group.links.length}</span>
                </Link>
              ))}
            </nav>
          )}
          {results ? <>
            <div className="inv-feedback">
              <p className="rf-sub" role="status">{status}</p>
              {failed && <button type="button" className="rf-btn" onClick={() => {
                if (deepIndex.status === 'error') retry()
                if (company.failed) company.retry()
              }}>重试</button>}
            </div>
            {exact.length > 0 && <section className="inv-group inv-deep" aria-label="证券代码匹配">
              <h3 className="rf-h2">证券代码匹配</h3>
              <ul className="rf-panel inv-list inv-list--results ui-tones">
                {exact.map(hit => <li key={hit.path} className="inv-item"><DeepEntry hit={hit} /></li>)}
              </ul>
            </section>}
            {strong.length > 0 && resultList(strong)}
            {deepFirst && deepSection}
            {weak.length > 0 && <>
              {(strong.length > 0 || deepFirst) && <h3 className="rf-sub inv-weak">说明里提到</h3>}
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
            {desk.id === 'plan' && <div id="invest-mandate">
              <HomeMarket enabled={decisionReady}><PersonalOverview candidates={candidates} enabled={decisionReady} /></HomeMarket>
            </div>}
            {desk.groups.map(group => {
              if (group.id === 'personal' || group.id === 'mandate') return null
              const stageIndex = steps.findIndex(step => step.first === group.id)
              return <section key={group.id} id={'invest-' + group.id}
                className={'inv-group inv-category' + (groupId === group.id ? ' is-target' : '')}>
                {stageIndex >= 0 && <p className="inv-stage"><b>{stageIndex + 1}</b>{steps[stageIndex].name}</p>}
                {group.collapsed || group.id === 'portfolio'
                  ? <Details foldId={`group-${group.id}`} className="rf-panel rf-fold" open={group.id === groupId}>
                      <summary>
                        <span className="rf-mono">{group.collapsed ? <Archive className="rf-icon" aria-hidden="true" /> : <PieChart className="rf-icon" aria-hidden="true" />}</span>
                        <span>
                          <strong>{group.title} · {group.links.length} 项</strong>
                          {group.hint && <small className="rf-sub">{group.hint}</small>}
                        </span>
                        <ChevronRight className="rf-chevron" size={16} aria-hidden="true" />
                      </summary>
                      <GroupEntries group={group} />
                    </Details>
                  : <>
                      <div className="inv-heading">
                        <h3 className="rf-h2">{group.title}</h3>
                        {group.hint && <p className="rf-sub">{group.hint}</p>}
                      </div>
                      <div className="rf-panel"><GroupEntries group={group} /></div>
                      {group.id === 'shortterm' && <React.Suspense fallback={null}><ShortTermDesk /></React.Suspense>}
                    </>}
              </section>
            })}
          </>}
      </div>
    </Page>
  )
}
