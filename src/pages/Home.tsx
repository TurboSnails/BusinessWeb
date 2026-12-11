import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight, BookMarked, Building2, Calculator, ChartLine, Flower2, Grid3x3, ListChecks, Network, Search, Thermometer,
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
import { Page, Seal, Signature } from '../components/ui'
import { useMonthTodo } from '../features/investment-plan/components/OwnerRulesCard'
import { LAB_STUDIES, labSearch, routeOfStudyTab, type LabStudy } from './StrategyLab.data'
import { publishedPosts } from '../features/blog/catalog'
import { cnDate, greeting, solarTerm, termLabel } from '../utils/almanac'
import { paletteShortcut } from '../utils/shortcut'
import { loadDataJson } from '../utils/dataJson'

const SHORTCUT = paletteShortcut()

const TOOL_ICONS: Record<string, LucideIcon> = {
  '/invest/strategy': ChartLine,
  '/candidates': ListChecks,
  '/research-notes': Building2,
  '/valuation': Calculator,
  '/dcf': ChartLine,
  '/grid-trading': Grid3x3,
  '/watch': Thermometer,
  '/knowledge': Network,
  '/explore': Flower2,
  '/first-book': BookMarked,
}

const COLUMNS = [
  { to: '/invest', title: '投资', desc: '规则、观察盘、分析筛选、候选池与工具。普通人用规则代替盯盘。' },
  { to: '/ai', title: 'AI实验室', desc: '把书里的框架做成小产品，边学边做。' },
  { to: '/life', title: '自由之路', desc: '从 *** 到目标 400 万；不辞职经营一人公司，在路上修身践行，向着远方的自由生活前行。' },
]

/** 「这个月，规则这样说」只放规则名和要做的事；规则名去掉序号圈 */
const ruleName = (rule: string): string => rule.replace(/^[①②③④⑤]\s*/, '')

const studyHref = (s: LabStudy): string => `/invest/strategy-lab${labSearch(routeOfStudyTab(s.tab))}#${s.id}`

/** 最近完成的研究：按日期倒序取前 3 条 */
const RECENT_STUDIES: LabStudy[] = [...(LAB_STUDIES as readonly LabStudy[])]
  .sort((a, b) => b.date.localeCompare(a.date))
  .slice(0, 3)

const SEAL_TEXT: Record<LabStudy['status'], string> = { pass: '通过', partial: '部分成立', fail: '不通过', note: '记录' }

const mmdd = (iso: string): string => `${Number(iso.slice(5, 7))} 月 ${Number(iso.slice(8, 10))} 日`

function MonthRules(): JSX.Element {
  const rows = useMonthTodo()
  return (
    <section className="home-block home-rules" aria-labelledby="home-rules-title">
      <h2 id="home-rules-title" className="home-h2">这个月，规则这样说</h2>
      <p className="home-aside">我自己选用的四条规则，每个月照读数做一次，其余时间不看盘。</p>
      <ol className="home-rules__list">
        {rows.map(row => (
          <li key={row.rule} className="home-rule">
            <span className="home-rule__name">{ruleName(row.rule)}</span>
            <span className="home-rule__todo">{row.todo}</span>
          </li>
        ))}
      </ol>
      <Link to="/invest/my-rules" className="home-more">每条规则的读数和代价<ArrowRight size={14} aria-hidden="true" /></Link>
    </section>
  )
}

function RecentStudies(): JSX.Element {
  return (
    <section className="home-block" aria-labelledby="home-study-title">
      <h2 id="home-study-title" className="home-h2">我最近在研究</h2>
      <p className="home-aside">每条都先写好规则再看结果，不通过的也照实留着。</p>
      <ul className="home-studies">
        {RECENT_STUDIES.map(s => (
          <li key={s.id}>
            <Link to={studyHref(s)} className="home-study">
              <time className="home-study__date" dateTime={s.date}>{mmdd(s.date)}</time>
              <span className="home-study__title">{s.title}</span>
              <Seal tone={s.status} className="home-study__seal">{SEAL_TEXT[s.status]}</Seal>
            </Link>
          </li>
        ))}
      </ul>
      <Link to="/invest/strategy-lab" className="home-more">全部研究<ArrowRight size={14} aria-hidden="true" /></Link>
    </section>
  )
}

/** 构建时打包的文章（在线文章要登录后在博客页读取，首页不等它） */
function RecentPosts(): JSX.Element {
  const posts = publishedPosts().slice(0, 3)
  return (
    <section className="home-block" aria-labelledby="home-blog-title">
      <h2 id="home-blog-title" className="home-h2">写在路上</h2>
      <p className="home-aside">投资、AI 与自由生活的实践笔记。把思考写下来，把日子过明白。</p>
      {posts.length > 0 && <ul className="home-posts">
        {posts.map(p => (
          <li key={p.slug}>
            <Link to={`/blog/${p.slug}`} className="home-post">
              <time className="home-post__date" dateTime={p.publishedAt.slice(0, 10)}>{mmdd(p.publishedAt)}</time>
              <span className="home-post__title">{p.title}</span>
            </Link>
          </li>
        ))}
      </ul>}
      <Link to="/blog" className="home-more">走进博客<ArrowRight size={14} aria-hidden="true" /></Link>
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
  // 本机到期复查随时可判；依赖外部摘要的当前命中在覆盖不足时暂停，并不断言没有待办
  const dcfGap = !tools.auto ? '自动 DCF 读取中，进入买入区稍后核对' : !tools.auto.size ? '自动 DCF 暂无可用数据，进入买入区只按本机 DCF 核对' : ''
  const researchGap = refs.status === 'loading' ? '研究条件价依据读取中，相关命中暂停，请到候选池核对'
    : refs.status === 'error' ? '研究条件价依据读取失败，相关命中暂停，请到候选池核对'
    : researchItems.length && !refs.complete ? '研究条件价依据不完整，相关命中暂停，请到候选池核对' : ''
  const coverageGap = [dcfGap, researchGap].filter(Boolean).join('；')
  return (
    <section className="home-block" aria-labelledby="home-today-title">
      <h2 id="home-today-title" className="home-block__title">今日待办</h2>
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
  // 首页不预渲染、不水合，首次渲染直接同步读本机数据，避免闪烁
  const [recent] = useState(() => readRecent().map(findSearchablePage).filter((p): p is SearchablePage => p !== null))
  const [records] = useState(() => summarizeLocalRecords())
  const [now] = useState(() => new Date())
  const { snapshot: planSnap } = usePlan()
  const today = localToday()
  const hasPlan =
    !!planSnap.document || planSnap.mode === 'corrupt' || (planSnap.unsaved && planSnap.mode === 'unavailable')
  const hi = greeting(now)

  return (
    <Page className="home">
      <header className="home-letter">
        <p className="home-letter__date">{cnDate(now)} · {termLabel(solarTerm(now))}</p>
        <div className="home-letter__body">
          <h1 className="home-letter__hello">{hi.hello}</h1>
          <p className="home-letter__line">{hi.line}</p>
          <p className="home-letter__intro">
            这里是我用规则做投资的笔记本：不盯盘，不预测，研究写在明处，结论好坏都留着。
            {!hasPlan && (
              <Link to="/invest/start" className="home-orient__start">
                第一次来？从这里开始
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            )}
          </p>
          <button type="button" className="home-jump" aria-label="搜索全站" onClick={palette.open}>
            <Search size={18} aria-hidden="true" />
            <span className="home-jump__text">想找什么？页面、文章、正文和公司都能搜</span>
            <kbd className="home-jump__kbd">{SHORTCUT.keys}</kbd>
          </button>
        </div>
        <a className="home-letter__continue" href="#home-rules-title">
          看本月规则
          <span aria-hidden="true">↓</span>
        </a>
      </header>

      {hasPlan && (
        <section className="home-block home-plan" aria-label="我的计划">
          <PlanSummaryCard snapshot={planSnap} today={today} />
        </section>
      )}

      <TodayStrip />

      <div className="home-journal">
        <MonthRules />
        <RecentStudies />
      </div>

      {(recent.length > 0 || records.length > 0) && (
        <div className="home-personal">
          {recent.length > 0 && (
            <section className="home-block" aria-labelledby="home-recent-title">
              <h2 id="home-recent-title" className="home-block__title">最近访问</h2>
              <ul className="home-recent">
                {recent.map(page => (
                  <li key={page.path}>
                    <Link to={page.path} className="home-recent__link">{page.label}</Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {records.length > 0 && (
            <section className="home-block" aria-labelledby="home-records-title">
              <h2 id="home-records-title" className="home-block__title">我的记录</h2>
              <ul className="home-records">
                {records.map(r => (
                  <li key={r.kind}>
                    <Link to={r.path} className="home-record">
                      <span className="home-record__head">
                        <span className="home-record__label">{r.label}</span>
                        <span className="home-record__count">{r.count} 条</span>
                      </span>
                      <span className="home-record__latest">
                        最近：{r.latestName}
                        {r.latestDate && <> · <time dateTime={r.latestDate}>{r.latestDate}</time></>}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      <section className="home-block" aria-labelledby="home-tools-title">
        <h2 id="home-tools-title" className="home-block__title">常用工具</h2>
        <ul className="home-tools">
          {WORKBENCH_TOOLS.map(tool => {
            const Icon = TOOL_ICONS[tool.path] ?? ArrowRight
            return (
              <li key={tool.path}>
                <Link to={tool.path} className="home-tool">
                  <span className="home-tool__icon" aria-hidden="true"><Icon size={18} /></span>
                  <span className="home-tool__text">
                    <span className="home-tool__label">{tool.label}</span>
                    <span className="home-tool__desc">{tool.desc}</span>
                  </span>
                </Link>
              </li>
            )
          })}
        </ul>
      </section>
      <nav className="home-tools__more" aria-label="最新评级复盘">
        <Link to={RATING_REVIEW_HREF} className="home-review-link">
          看最新评级复盘<ArrowRight size={14} aria-hidden="true" />
        </Link>
      </nav>

      <section className="home-book-band" aria-labelledby="home-book-title">
        <div className="home-book-band__copy">
          <p className="home-book-band__kicker">我写的一本书</p>
          <h2 id="home-book-title">《正念投资》</h2>
          <p className="home-book-band__subtitle">不盯盘、不预测的普通人投资方法</p>
          <p className="home-book-band__why">这个站上的规则、工具和研究，都是从这本书里长出来的。</p>
          <div className="home-book-band__actions">
            <Link to="/first-book" className="home-read">开始阅读<ArrowRight size={18} aria-hidden="true" /></Link>
            <Link to="/first-book/slow-is-fast" className="home-contents">看目录<ArrowRight size={16} aria-hidden="true" /></Link>
            <Link to="/invest/start" className="home-contents">不懂投资？从这里开始<ArrowRight size={16} aria-hidden="true" /></Link>
          </div>
        </div>
        <Link to="/first-book" className="home-book" aria-hidden="true" tabIndex={-1}>
          <span className="home-book__cover">
            <span className="home-book__brand">Live</span>
            <span className="home-book__title">正念投资</span>
            <span className="home-book__note">不盯盘 · 不预测</span>
          </span>
        </Link>
      </section>

      <div className="home-closing">
        <RecentPosts />

        <section className="home-columns" aria-labelledby="home-columns-title">
          <h2 id="home-columns-title" className="home-h2">三个栏目</h2>
          <div className="home-columns__grid">
            {COLUMNS.map(c => (
              <Link key={c.to} to={c.to} className="home-column">
                <span className="home-column__heading">
                  <span className="home-column__title">{c.title}</span>
                  <ArrowRight size={20} aria-hidden="true" />
                </span>
                <span className="home-column__desc">{c.desc}</span>
              </Link>
            ))}
          </div>
        </section>
      </div>

      <Signature>{mmdd(today)}</Signature>
    </Page>
  )
}
