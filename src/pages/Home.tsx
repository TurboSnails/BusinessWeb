import { ALERT_LABEL } from '../features/candidates/alerts'
import { useCandidateCounts } from '../features/invest-home/useCandidateCounts'
import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight, ChevronRight, MoonStar, BookMarked, CalendarDays, NotebookPen, BookOpen, LayoutGrid,
  Building2, Calculator, ChartLine, ChartColumnDecreasing, Flower2, Grid3x3, ListChecks, Network, Search, Star, Thermometer,
  type LucideIcon,
} from 'lucide-react'
import { SECTIONS, WORKBENCH_TOOLS, findSearchablePage, type SearchablePage } from '../data/siteMap'
import { readRecent } from '../features/recent-pages/store'
import { summarizeLocalRecords } from '../features/workbench/localRecords'
import { loadLocal } from '../features/candidates/store'
import { useCommandPalette } from '../components/CommandPalette'
import { RATING_REVIEW_HREF } from '../features/signals/rating-review-anchor'
import { localToday } from '../features/invest-start/checks'
import { PlanSummaryCard } from '../features/investment-plan/components/PlanSummaryCard'
import { usePlan } from '../features/investment-plan/usePlan'
import investArt from '../assets/section-invest.webp'
import aiArt from '../assets/section-ai.webp'
import lifeArt from '../assets/section-life.webp'
import blogArt from '../assets/section-blog.webp'
import bookCover from '../assets/home-book.webp'
import '../styles/home.css'
import '../styles/investment-plan.css'
import { Page, Seal, Signature, InkHero, SectionHead } from '../components/ui'
import { useNearViewport } from '../hooks/useNearViewport'
import { RECENT_STUDIES, type RecentStudy } from '../data/recentStudies'
import { publishedPosts } from '../features/blog/catalog'
import { cnDate, greeting, solarTerm, termLabel } from '../utils/almanac'
import { homeScene, loadScene, type HomeScene } from '../utils/homeArtwork'
import { DayTrack } from '../features/sky/DayTrack'
import { phaseAt } from '../features/sky/sky'
import { useSky } from '../features/sky/useSky'
import { usePins } from '../features/pins/store'
import { hold } from '../utils/hold'

const sectionArt = { invest: investArt, ai: aiArt, life: lifeArt, blog: blogArt }

const MonthRuleRows = React.lazy(() => import('../features/invest-home/MonthRuleRows'))
const HomeToday = React.lazy(()=>import('../features/invest-home/HomeToday').then(m=>({default:m.HomeToday})))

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

const SEAL_TEXT: Record<RecentStudy['status'], string> = { pass: '通过', partial: '部分成立', fail: '不通过', note: '记录' }

const cnMonth = (iso: string): string => {
  const m = Number(iso.slice(5, 7))
  return `${['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'][m]}月`
}

const mmdd = (iso: string): string => `${Number(iso.slice(5, 7))} 月 ${Number(iso.slice(8, 10))} 日`

function MonthRules(): JSX.Element {
  const marker = React.useRef<HTMLElement>(null)
  const near = useNearViewport(marker)
  return (
    <section ref={marker} className="ss-section home-rules hold-height" style={hold(370, 235)} aria-labelledby="home-rules-title">
      <SectionHead
        title={<><CalendarDays aria-hidden="true" />这个月，规则这样说</>}
        titleId="home-rules-title"
        aside="这是我自己的月度检查清单。"
        more={<Link to="/invest/my-rules" aria-label="查看规则，了解每条规则的读数和代价">查看规则 <ArrowRight size={16} aria-hidden="true" /></Link>}
      />
      {near && <React.Suspense fallback={null}><MonthRuleRows /></React.Suspense>}
    </section>
  )
}

function RecentStudies({ year }: { year: number }): JSX.Element {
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
            <Link to={s.href} className="home-study">
              <time dateTime={s.date}>{Number(s.date.slice(0, 4)) !== year && s.date.slice(0, 4) + ' 年 '}{mmdd(s.date)}</time>
              <Seal tone={s.status}>{SEAL_TEXT[s.status]}</Seal>
              <span>{s.title}</span>
              <ChevronRight size={17} aria-hidden="true" />
            </Link>
          </li>
        ))}
        <li className="home-study-review"><Link to={RATING_REVIEW_HREF}>看最新评级复盘 <ArrowRight size={15} aria-hidden="true" /></Link></li>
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
        aside="常看的页面，点页面右上角的星标就能放到首页。"
        more={<Link to="/directory">全站目录 <ArrowRight size={16} aria-hidden="true" /></Link>}
      />
      <ul className="home-tools__list ui-tones">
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
function RecentPosts({ year }: { year: number }): JSX.Element | null {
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
              {Number(p.publishedAt.slice(0, 4)) !== year && p.publishedAt.slice(0, 4) + ' 年 '}{cnMonth(p.publishedAt)}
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


function TodayStrip(): JSX.Element | null {
  const [items] = useState(() => loadLocal())
  const {counts,kinds,coverageGap}=useCandidateCounts(items)
  if (!items.length) return null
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
  const sky = useSky()
  const pins = usePins()
  // 拖着太阳看别的时刻：天色、窗景和问候跟着走，松手回到现在
  const [held, setHeld] = useState<number | null>(null)
  const [ready, setReady] = useState<HomeScene | null>(null)
  const scene = sky.theme === 'dark' ? 'night' : sky.mode === 'day' ? 'desk' : homeScene(now.getHours())
  const wanted = held === null ? scene : homeScene(Math.floor(held / 60))
  useEffect(() => {
    if (wanted === scene) return
    let alive = true
    void loadScene(wanted).then(() => { if (alive) setReady(wanted) })
    return () => { alive = false }
  }, [wanted, scene])
  const DateIcon = scene === 'night' ? MoonStar : CalendarDays
  const { snapshot: planSnap } = usePlan()
  const today = localToday()
  const hasPlan =
    !!planSnap.document || planSnap.mode === 'corrupt' || (planSnap.unsaved && planSnap.mode === 'unavailable')
  const seen = new Date(now)
  if (held !== null) seen.setHours(Math.floor(held / 60), held % 60)
  const hi = greeting(seen)

  return (
    <Page className="home">
      {/* 卷首 */}
      <InkHero
        artwork={wanted === ready ? wanted : scene}
        sky={held === null ? true : phaseAt(Math.floor(held / 60))}
        title={hi.hello}
        date={<><DateIcon size={16} aria-hidden="true" />{cnDate(now)} · {termLabel(solarTerm(now))}</>}
        line={hi.line}
        intro="这是我用规则做投资的笔记本，也记录 AI 项目和工作之外的生活。"
        acts={<>
          <Link to={hasPlan ? '/invest/my-plan?view=local' : '/invest/start'} className="ss-btn ss-btn--primary">
            {hasPlan ? '查看我的计划' : '投资入门'} <ArrowRight size={16} aria-hidden="true" />
          </Link>
          <button type="button" className="ss-search" aria-label="搜索全站" onClick={palette.open}>
            <Search size={16} aria-hidden="true" />
            <span>搜索全站</span>
          </button>
        </>}
      >
        <DayTrack onPreview={setHeld} />
      </InkHero>

      {pins.length > 0 && (
        <nav className="home-pins" aria-label="我的常用">
          <Star size={17} aria-hidden="true" />
          {pins.map(p => <Link key={p.path} to={p.path}>{p.label}</Link>)}
        </nav>
      )}

      <React.Suspense fallback={<div className="hold-height" style={hold(374, 309)}><Link to="/invest/daily">每日决策中心</Link></div>}><HomeToday/></React.Suspense>

      <nav aria-label="浏览栏目" className="home-doors">
        {SECTIONS.map(d => (
          <Link key={d.path} to={d.path} className="ss-card ss-door">
            <img className="ss-door__art" src={sectionArt[d.art]} alt="" width={300} height={200} loading="lazy" />
            <span><b>{d.label}</b><small>{d.short}</small></span>
            <ChevronRight size={17} aria-hidden="true" />
          </Link>
        ))}
      </nav>

      {/* 我的计划、今日待办 */}
      {hasPlan && (
        <section className="home-plan ss-section" aria-label="我的计划">
          <PlanSummaryCard snapshot={planSnap} today={today} />
        </section>
      )}

      <TodayStrip />
      <MonthRules />

      <div className="ss-section home-workbench">
        <RecentStudies year={now.getFullYear()} />
        <HomeTools />
      </div>

      {/* 写在路上 */}
      <RecentPosts year={now.getFullYear()} />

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
        <Link to="/first-book" className="ss-book__cover" aria-label="《正念投资》书籍介绍"><img src={bookCover} width={480} height={320} loading="lazy" alt="" /></Link>
        <div>
          <small>我写的一本书</small>
          <h2 id="home-book-title">《正念投资》</h2>
          <p>不盯盘、不预测的普通人投资方法。这个站上的规则、工具和研究，都是从这本书里长出来的。</p>
          <div className="ss-hero__acts">
            <Link to="/first-book" className="ss-btn ss-btn--primary">开始阅读 <ArrowRight size={16} aria-hidden="true" /></Link>
            <Link to="/first-book/slow-is-fast" className="ss-btn ss-btn--ghost">看目录</Link>
          </div>
        </div>
      </section>

      {/* 落款 */}
      <Signature>{mmdd(today)}</Signature>
    </Page>
  )
}
