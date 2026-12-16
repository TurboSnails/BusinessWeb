import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight, ArrowUpRight, ChevronRight, MoonStar, BookMarked, CalendarDays, ChartPie, Coins, Compass, NotebookPen, BookOpen, LayoutGrid, ChartSpline,
  Building2, Calculator, ChartLine, ChartColumnDecreasing, Flower2, Grid3x3, ListChecks, Network, Search, Thermometer,
  type LucideIcon,
} from 'lucide-react'
import { WORKBENCH_TOOLS, findSearchablePage, type SearchablePage } from '../data/siteMap'
import { readRecent } from '../features/recent-pages/store'
import { summarizeLocalRecords } from '../features/workbench/localRecords'
import { loadLocal } from '../features/candidates/store'
import { lookupByResearchKey } from '../features/candidates/identity'
import { candidateKey, type CandidateItem } from '../features/candidates/validation'
import { useToolSources } from '../features/candidates/useToolSources'
import { ALERT_LABEL, candidateAlerts, countAlerts, type AlertKind } from '../features/candidates/alerts'
import { localDay } from '../utils/date'
import { useCommandPalette } from '../components/CommandPalette'
import { RATING_REVIEW_HREF } from '../features/signals/rating-review-anchor'
import { localToday } from '../features/invest-start/checks'
import { PlanSummaryCard } from '../features/investment-plan/components/PlanSummaryCard'
import { usePlan } from '../features/investment-plan/usePlan'
import '../styles/home.css'
import '../styles/investment-plan.css'
import { Page, Seal, Signature, InkHero, SectionHead } from '../components/ui'
import { useMonthTodo } from '../features/investment-plan/components/OwnerRulesCard'
import { LAB_STUDIES, labSearch, routeOfStudyTab, type LabStudy } from './StrategyLab.data'
import { publishedPosts } from '../features/blog/catalog'
import { cnDate, greeting, solarTerm, termLabel } from '../utils/almanac'
import { loadDataJson } from '../utils/dataJson'

const TOOL_ICONS: Record<string, LucideIcon> = {
  '/invest/strategy': ChartLine,
  '/candidates': ListChecks,
  '/research-notes': Building2,
  '/valuation': Calculator,
  '/dcf': ChartColumnDecreasing,
  '/grid-trading': Grid3x3,
  '/watch': Thermometer,
  '/knowledge': Network,
  '/explore': Flower2,
  '/first-book': BookMarked,
}

const DOORS: Array<{ to: string; title: string; desc: string; art: string }> = [
  { to: '/invest', title: '投资', desc: '规则、观察盘、候选池与工具。普通人用规则代替盯盘。', art: 'invest' },
  { to: '/ai', title: 'AI实验室', desc: '把书里的框架做成小产品，边学边做。', art: 'ai' },
  { to: '/life', title: '自由之路', desc: '从 *** 到目标 400 万；不辞职经营一人公司，向着远方的自由生活前行。', art: 'life' },
  { to: '/blog', title: '博客', desc: '投资、AI 与自由生活的实践笔记。把思考写下来。', art: 'blog' },
]

/** 「这个月，规则这样说」只放规则名和要做的事；规则名去掉序号圈 */
const ruleName = (rule: string): string => rule.replace(/^[①②③④⑤]\s*/, '')

const RULE_ICONS = {
  'rule-posture': ChartPie,
  'rule-cbond': Coins,
  'rule-refill': ChartSpline,
  'rule-broad': Compass,
}

const studyHref = (s: LabStudy): string => `/invest/strategy-lab${labSearch(routeOfStudyTab(s.tab))}#${s.id}`

/** 最近完成的研究：按日期倒序取前 3 条 */
const RECENT_STUDIES: LabStudy[] = [...(LAB_STUDIES as readonly LabStudy[])]
  .sort((a, b) => b.date.localeCompare(a.date))
  .slice(0, 3)

const SEAL_TEXT: Record<LabStudy['status'], string> = { pass: '通过', partial: '部分成立', fail: '不通过', note: '记录' }

const cnMonth = (iso: string): string => {
  const m = Number(iso.slice(5, 7))
  return `${['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'][m]}月`
}

const mmdd = (iso: string): string => `${Number(iso.slice(5, 7))} 月 ${Number(iso.slice(8, 10))} 日`

function MonthRules(): JSX.Element {
  const rows = useMonthTodo()
  return (
    <section className="ss-section home-rules" aria-labelledby="home-rules-title">
      <SectionHead
        title={<><CalendarDays aria-hidden="true" />这个月，规则这样说</>}
        titleId="home-rules-title"
        aside="每月看一次，其余时间不盯盘。"
        more={<Link to="/invest/my-rules" aria-label="查看规则，了解每条规则的读数和代价">查看规则 <ArrowRight size={16} aria-hidden="true" /></Link>}
      />
      <ol className="home-rules__list">
        {rows.map(row => {
          const Icon = RULE_ICONS[row.id]
          return (
            <li key={row.id} className="home-rule">
              <h3>
                <span className="home-rule__icon" aria-hidden="true"><Icon size={21} /></span>
                <Link to={`/invest/my-rules#${row.id}`}>
                  {ruleName(row.rule)}
                  <ArrowUpRight size={16} aria-hidden="true" />
                </Link>
              </h3>
              <p>{row.todo}</p>
              {row.todo === '不用动' && <small>{row.reading}</small>}
            </li>
          )
        })}
      </ol>
    </section>
  )
}

function RecentStudies(): JSX.Element {
  return (
    <section className="home-studies" aria-labelledby="home-study-title">
      <SectionHead
        title={<><BookOpen aria-hidden="true" />我最近在研究</>}
        titleId="home-study-title"
        more={<Link to="/invest/strategy-lab">全部研究 <ArrowRight size={16} aria-hidden="true" /></Link>}
      />
      <ul className="home-studies__list">
        {RECENT_STUDIES.map(s => (
          <li key={s.id}>
            <Link to={studyHref(s)} className="home-study">
              <time dateTime={s.date}>{mmdd(s.date)}</time>
              <Seal tone={s.status}>{SEAL_TEXT[s.status]}</Seal>
              <span>{s.title}</span>
              <ChevronRight size={17} aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

function HomeTools(): JSX.Element {
  return (
    <section className="home-tools" aria-labelledby="home-tools-title">
      <SectionHead
        title={<><LayoutGrid aria-hidden="true" />常用工具</>}
        titleId="home-tools-title"
        more={<Link to={RATING_REVIEW_HREF}>看最新评级复盘 <ArrowRight size={16} aria-hidden="true" /></Link>}
      />
      <ul className="home-tools__list">
        {WORKBENCH_TOOLS.map(tool => {
          const Icon = TOOL_ICONS[tool.path] ?? ArrowRight
          return (
            <li key={tool.path}>
              <Link to={tool.path} aria-description={tool.desc} className="home-tool">
                <Icon size={20} aria-hidden="true" />
                <span>{tool.label}</span>
                <small aria-hidden="true">{tool.desc}</small>
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** 构建时打包的文章（在线文章要登录后在博客页读取，首页不等它） */
function RecentPosts(): JSX.Element | null {
  const posts = publishedPosts().slice(0, 3)
  if (posts.length === 0) return null
  return (
    <section className="ss-section" aria-labelledby="home-blog-title">
      <SectionHead
        title={<><NotebookPen aria-hidden="true" />写在路上</>}
        titleId="home-blog-title"
        more={<Link to="/blog">走进博客 →</Link>}
      />
      <div className="ss-card">
        {posts.map((p, i) => (
          <Link key={p.slug} to={`/blog/${p.slug}`} className={`ss-post${i === 0 ? ' ss-post--lead' : ''}`}>
            <time className="ss-day" dateTime={p.publishedAt.slice(0, 10)}>
              <b>{String(Number(p.publishedAt.slice(8, 10))).padStart(2, '0')}</b>
              {cnMonth(p.publishedAt)}
            </time>
            <span>
              <h3>{p.title}</h3>
            </span>
          </Link>
        ))}
      </div>
    </section>
  )
}


type RefsState = { status: 'idle' | 'loading' | 'ready' | 'error'; values: Map<string, boolean>; complete: boolean }
const hasResearchAnchor = (item: CandidateItem): boolean => item.alert?.anchor.type === 'research-bear' || item.alert?.anchor.type === 'research-base'

/** 候选池今天需要动手的事项计数；明细（含评级变化）在候选池页 */
function TodayStrip(): JSX.Element | null {
  const [items] = useState(() => loadLocal())
  const tools = useToolSources()
  const researchItems = items.filter(hasResearchAnchor)
  const [refs, setRefs] = useState<RefsState>(() => ({ status: researchItems.length ? 'loading' : 'idle', values: new Map(), complete: false }))
  useEffect(() => {
    const research = items.filter(hasResearchAnchor)
    if (!research.length) return
    let active = true
    setRefs({ status: 'loading', values: new Map(), complete: false })
    const load = async (): Promise<void> => {
      try {
        const body = await loadDataJson<{ version?: unknown; items?: unknown }>('company-refs.json')
        if (body.version !== 1 || !body.items || typeof body.items !== 'object' || Array.isArray(body.items)) throw new Error('invalid')
        const records = new Map(Object.entries(body.items as Record<string, { v?: unknown }>))
        const values = new Map<string, boolean>()
        let complete = true
        for (const item of research) {
          const key = candidateKey(item)
          const value = lookupByResearchKey(records, item)?.v
          if (typeof value === 'boolean') values.set(key, value)
          else { values.set(key, false); complete = false }
        }
        if (active) setRefs({ status: 'ready', values, complete })
      } catch {
        if (active) setRefs({ status: 'error', values: new Map(), complete: false })
      }
    }
    void load()
    return () => { active = false }
  }, [items])
  if (!items.length) return null
  const reliability = researchItems.length
    ? new Map(researchItems.map(item => [candidateKey(item), refs.status === 'ready' ? refs.values.get(candidateKey(item)) ?? false : false]))
    : undefined
  const counts = countAlerts(candidateAlerts(items, tools, localDay(), undefined, undefined, reliability))
  const kinds = (Object.keys(counts) as AlertKind[])
  const dcfGap = !tools.auto ? '自动 DCF 读取中，进入买入区稍后核对' : !tools.auto.size ? '自动 DCF 暂无可用数据，进入买入区只按本机 DCF 核对' : ''
  const researchGap = refs.status === 'loading' ? '研究条件价依据读取中，相关命中暂停，请到候选池核对'
    : refs.status === 'error' ? '研究条件价依据读取失败，相关命中暂停，请到候选池核对'
    : researchItems.length && !refs.complete ? '研究条件价依据不完整，相关命中暂停，请到候选池核对' : ''
  const coverageGap = [dcfGap, researchGap].filter(Boolean).join('；')
  return (
    <section className="home-today-section" aria-labelledby="home-today-title">
      <h2 id="home-today-title" className="home-today__heading">今日待办</h2>
      <Link to="/candidates" className="home-today">
        {kinds.length
          ? <span className="home-today__items">{kinds.map(k => <span key={k} className="home-today__item">{ALERT_LABEL[k]} <strong>{counts[k]}</strong></span>)}{coverageGap && <span className="home-today__item">{coverageGap}</span>}</span>
          : <span className="home-today__items">{coverageGap ? `候选池 ${items.length} 家，今天没有到期复查；${coverageGap}` : `候选池 ${items.length} 家，今天没有到期复查或进入买入区的公司`}</span>}
        <span className="home-today__go">去候选池 <ArrowRight size={14} aria-hidden="true" /></span>
      </Link>
    </section>
  )
}

export default function Home(): JSX.Element {
  const palette = useCommandPalette()
  const [recent] = useState(() => readRecent().map(findSearchablePage).filter((p): p is SearchablePage => p !== null))
  const [records] = useState(() => summarizeLocalRecords())
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    // 问候、日期和插画共用本地时间，标签页重新可见时立即校准。
    const refresh = () => setNow(new Date())
    const next = new Date(now)
    next.setHours(now.getHours() + 1, 0, 0, 0)
    const timer = window.setTimeout(refresh, next.getTime() - Date.now())
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [now])
  const night = now.getHours() < 5 || now.getHours() >= 19
  const DateIcon = night ? MoonStar : CalendarDays
  const { snapshot: planSnap } = usePlan()
  const today = localToday()
  const hasPlan =
    !!planSnap.document || planSnap.mode === 'corrupt' || (planSnap.unsaved && planSnap.mode === 'unavailable')
  const hi = greeting(now)

  return (
    <Page className="home">
      {/* 卷首 */}
      <InkHero
        artwork={night ? 'night' : 'desk'}
        title={hi.hello}
        date={<><DateIcon size={16} aria-hidden="true" />{cnDate(now)} · {termLabel(solarTerm(now))}</>}
        line={hi.line}
        intro="这是我用规则做投资的笔记本。"
        acts={<>
          <Link to={hasPlan ? '/invest/my-plan' : '/invest/start'} className="ss-btn ss-btn--primary">
            {hasPlan ? '查看我的计划' : '第一次来？从这里开始'} <ArrowRight size={16} aria-hidden="true" />
          </Link>
          <button type="button" className="ss-search" aria-label="搜索全站" onClick={palette.open}>
            <Search size={16} aria-hidden="true" />
            <span>搜索全站</span>
          </button>
        </>}
      />

      {/* 主角：这个月，规则这样说 */}
      <MonthRules />

      {/* 我的计划、今日待办 */}
      {hasPlan && (
        <section className="home-plan ss-section" aria-label="我的计划">
          <PlanSummaryCard snapshot={planSnap} today={today} />
        </section>
      )}

      <TodayStrip />

      <div className="ss-section home-workbench">
        <RecentStudies />
        <HomeTools />
      </div>

      {/* 写在路上 */}
      <RecentPosts />

      {/* 最近访问、我的记录 */}
      {recent.length > 0 && (
        <section className="ss-section" aria-labelledby="home-recent-title">
          <h2 id="home-recent-title" className="home-section-label">最近访问</h2>
          <div className="ss-chips">
            {recent.map(page => (
              <Link key={page.path} to={page.path} className="ss-chip">{page.label}</Link>
            ))}
          </div>
        </section>
      )}

      {records.length > 0 && (
        <section className="ss-section" aria-labelledby="home-records-title">
          <h2 id="home-records-title" className="home-section-label">我的记录</h2>
          <ul className="ss-grid ss-grid--3">
            {records.map(r => (
              <li key={r.kind}>
                <Link to={r.path} className="ss-card ss-entry home-record-entry">
                  <span>
                    <span className="ss-entry__title">{r.label} <span className="ss-entry__count">{r.count} 条</span></span>
                    <span className="ss-entry__desc">最近：{r.latestName}{r.latestDate && <> · <time dateTime={r.latestDate}>{r.latestDate}</time></>}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* 书 */}
      <section className="ss-book ss-section" aria-labelledby="home-book-title">
        <Link to="/first-book" className="ss-book__cover" aria-label="《正念投资》书籍介绍" />
        <div>
          <small>我写的一本书</small>
          <h2 id="home-book-title">《正念投资》</h2>
          <p>不盯盘、不预测的普通人投资方法。这个站上的规则、工具和研究，都是从这本书里长出来的。</p>
          <div className="ss-hero__acts">
            <Link to="/first-book" className="ss-btn ss-btn--primary">开始阅读 <ArrowRight size={16} aria-hidden="true" /></Link>
            <Link to="/first-book/slow-is-fast" className="ss-btn ss-btn--ghost">看目录</Link>
            <Link to="/invest/start" className="ss-btn ss-btn--ghost">不懂投资？从这里开始</Link>
          </div>
        </div>
      </section>

      {/* 四个去处 */}
      <section className="ss-section" aria-labelledby="home-doors-title">
        <SectionHead title={<><Compass aria-hidden="true" />四个去处</>} titleId="home-doors-title" />
        <div className="ss-grid">
          {DOORS.map(d => (
            <Link key={d.to} to={d.to} className="ss-card ss-door">
              <span className={`ss-door__art ss-hero__art--${d.art}`} aria-hidden="true" />
              <h3>{d.title} <ArrowRight size={20} aria-hidden="true" /></h3>
              <p>{d.desc}</p>
            </Link>
          ))}
        </div>
      </section>

      {/* 落款 */}
      <Signature>{mmdd(today)}</Signature>
    </Page>
  )
}
