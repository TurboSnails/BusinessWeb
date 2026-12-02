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
import { Page } from '../components/ui'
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
  { to: '/life', title: '自由之路', desc: '从 *** 到目标 400 万，在路上修身践行，向着远方的自由生活前行。' },
]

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
  const { snapshot: planSnap } = usePlan()
  const today = localToday()
  const hasPlan =
    !!planSnap.document || planSnap.mode === 'corrupt' || (planSnap.unsaved && planSnap.mode === 'unavailable')

  return (
    <Page className="home">
      <header className="home-desk">
        <h1>工作台</h1>
        <button type="button" className="home-jump" aria-label="搜索全站" onClick={palette.open}>
          <Search size={18} aria-hidden="true" />
          <span className="home-jump__text">搜索页面、文章、正文和公司…</span>
          <kbd className="home-jump__kbd">{SHORTCUT.keys}</kbd>
        </button>
        <Link to="/explore" className="home-explore">全站蒲公英 →</Link>
      </header>

      {!hasPlan && (
        <p className="home-orient">
          用规则做投资的个人研究站。
          <Link to="/invest/start" className="home-orient__start">
            从这里开始
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </p>
      )}

      {hasPlan && (
        <section className="home-block home-plan" aria-label="我的计划">
          <PlanSummaryCard snapshot={planSnap} today={today} />
        </section>
      )}

      <TodayStrip />

      <nav className="home-block" aria-label="最新评级复盘">
        <Link to={RATING_REVIEW_HREF} className="home-review-link">
          看最新评级复盘<ArrowRight size={14} aria-hidden="true" />
        </Link>
      </nav>

      <section className="home-block" aria-labelledby="home-tools-title">
        <h2 id="home-tools-title" className="home-block__title">常用工具</h2>
        <ul className="home-tools">
          {WORKBENCH_TOOLS.map(tool => {
            const Icon = TOOL_ICONS[tool.path] ?? ArrowRight
            return (
              <li key={tool.path}>
                <Link to={tool.path} className="home-tool">
                  <span className="home-tool__icon" aria-hidden="true"><Icon size={20} /></span>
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

      <section className="home-book-band" aria-labelledby="home-book-title">
        <div className="home-book-band__copy">
          <h2 id="home-book-title">《正念投资》</h2>
          <p className="home-book-band__subtitle">不盯盘、不预测的普通人投资方法</p>
          <div className="home-book-band__actions">
            <Link to="/first-book" className="home-read">开始阅读<ArrowRight size={18} aria-hidden="true" /></Link>
            <Link to="/first-book/slow-is-fast" className="home-contents">看目录<ArrowRight size={16} aria-hidden="true" /></Link>
            <Link to="/invest/start" className="home-contents">不懂投资？从这里开始<ArrowRight size={16} aria-hidden="true" /></Link>
          </div>
          <p className="home-manifesto">上班，是为了有一天不上班；<br />生活，从来不该被工作定义。</p>
        </div>
        <div className="home-book" aria-hidden="true">
          <div className="home-book__cover">
            <span className="home-book__brand">Live</span>
            <span className="home-book__title">正念投资</span>
            <span className="home-book__note">不盯盘 · 不预测</span>
          </div>
        </div>
      </section>

      <section className="home-block" aria-labelledby="home-blog-title">
        <h2 id="home-blog-title" className="home-block__title">写在路上</h2>
        <p>投资、AI 与自由生活的实践笔记。把思考写下来，把日子过明白。</p>
        <Link to="/blog" className="home-read">走进博客 <ArrowRight size={18} aria-hidden="true" /></Link>
      </section>

      <section className="home-columns" aria-labelledby="home-columns-title">
        <h2 id="home-columns-title">三个栏目</h2>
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
    </Page>
  )
}
