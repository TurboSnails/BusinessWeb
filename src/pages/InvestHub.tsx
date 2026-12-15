import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import SmartLink from '../components/SmartLink'
import {
  Activity, ArrowRight, BookOpen, Bot, Building2, Calculator, Calendar, CalendarCheck,
  Car, ChartLine, ClipboardCheck, CircuitBoard, Compass, Cpu, Factory, Gauge, Grid3x3,
  Landmark, ListChecks, MessagesSquare, Microscope, PieChart, Pill, Rocket, RotateCw,
  Sparkles, TrainFront, TrendingUp, Umbrella, type LucideIcon,
} from 'lucide-react'
import { INVEST_GROUPS, entryLabel, tabFamily, tabLabel, topLevelLinks, type HubGroup, type HubLink } from '../data/siteMap'
import { loadLocal } from '../features/candidates/store'
import { InkHero, SectionHead, Page, EntryCard, Fold } from '../components/ui'
import '../styles/hub-pages.css'
import '../styles/invest-hub.css'

const CN_NO = ['一', '二', '三', '四', '五']
const FIVE_IDS = ['portfolio', 'today', 'research', 'candidates', 'tools']

/** 每组一句话说明（约 30 字以内） */
const GROUP_DESC: Record<string, string> = {
  portfolio: '你的持仓、仓位与检查日，只存在本机。',
  today: '到检查日看一眼综合策略的结论就够。',
  research: '从公司库查起，按产业格局看清生意。',
  candidates: '研究筛出的和自己挑的放一起跟踪。',
  tools: '估值看贵不贵，网格管节奏，ETF 选品。',
}

const ICONS: Record<string, LucideIcon> = {
  '/first-book': BookOpen,
  '/invest/my-plan': CalendarCheck,
  '/invest/my-rules': ListChecks,
  '/invest/review': ClipboardCheck,
  '/invest/strategy': Compass,
  '/train/': TrainFront,
  '/daily-analysis': Calendar,
  '/sector-rotation': RotateCw,
  '/limit-up-analysis': TrendingUp,
  '/market-mood': Activity,
  '/ths-mood': Gauge,
  '/research-notes': Building2,
  '/industry-landscape': Factory,
  '/future-trends': Rocket,
  '/invest/us-data': ChartLine,
  '/invest/national-team': Landmark,
  '/invest/ai-token-economics': TrendingUp,
  '/candidates': ListChecks,
  '/dcf': Calculator,
  '/invest/index-valuation': ChartLine,
  '/invest/etf': PieChart,
  '/grid-trading': Grid3x3,
  '/invest/blogger-views': MessagesSquare,
  '/invest/fundamental-quant': BookOpen,
  '/invest/factor-lab': Sparkles,
  '/invest/bear-market-options': Umbrella,
  '/invest/cbond-double-low-guide': ListChecks,
  '/invest/mid-term/ai': Cpu,
  '/invest/mid-term/oncology': Microscope,
  '/invest/mid-term/adas': Car,
  '/invest/mid-term/robotics': Bot,
  '/invest/mid-term/cn-semis': CircuitBoard,
  '/invest/mid-term/biotech-global': Pill,
}

const grp = (id: string): HubGroup => INVEST_GROUPS.find(g => g.id === id)!

function entryIcon(l: HubLink): JSX.Element {
  const Icon = ICONS[l.path] ?? ArrowRight
  return <Icon size={19} />
}

/** 取出页签组（排除组长自身）供 EntryCard 的 tabs 属性 */
function buildTabs(g: HubGroup, l: HubLink): Array<{ label: string; to: string }> | undefined {
  const fam = tabFamily(g, l)
  if (!fam || fam.length <= 1) return undefined
  return fam.filter(t => t.path !== l.path).map(t => ({ label: tabLabel(t), to: t.path }))
}

/** 五件事中的一组 */
function FiveSection({ g, index, suffix, extra }: {
  g: HubGroup
  index: number
  suffix?: Record<string, string>
  extra?: React.ReactNode
}): JSX.Element {
  const top = topLevelLinks(g)
  const main = top.filter(l => !l.minor)
  const minor = top.filter(l => l.minor)
  const first = main[0]
  const rest = main.slice(1)
  // 「候选与决策」主入口的页签单独成卡（研究筛出、机会雷达、财报日历是三件不同的事，藏在小字里不好找）
  const spread = g.id === 'candidates' && first ? (tabFamily(g, first) ?? []).filter(t => t.path !== first.path) : []
  const foldLabel = g.id === 'today'
    ? `盘面细节（先别开）· ${minor.length} 项`
    : `其余 ${minor.length} 项`

  return (
    <section className="ss-section" id={`invest-${g.id}`} aria-labelledby={`invest-${g.id}-title`}>
      <SectionHead title={g.title} titleId={`invest-${g.id}-title`} no={CN_NO[index]} aside={GROUP_DESC[g.id]} />
      <ul className="ss-grid">
        {first && (
          <EntryCard
            icon={entryIcon(first)}
            title={entryLabel(first)}
            titleHref={first.path}
            desc={first.family?.short ?? first.short}
            tabs={spread.length ? undefined : buildTabs(g, first)}
            main
            count={suffix?.[first.path] || undefined}
          />
        )}
        {spread.map(t => (
          <EntryCard
            key={t.path}
            icon={entryIcon(t)}
            title={tabLabel(t)}
            titleHref={t.path}
            desc={t.short ?? t.desc}
          />
        ))}
        {rest.map(l => (
          <EntryCard
            key={l.path}
            icon={entryIcon(l)}
            title={entryLabel(l)}
            titleHref={l.path}
            desc={l.family?.short ?? l.short}
            tabs={buildTabs(g, l)}
          />
        ))}
        {extra}
      </ul>
      {minor.length > 0 && (
        <Fold summary={foldLabel}>
          <ul className="ss-grid">
            {minor.map(l => (
              <EntryCard
                key={l.path}
                icon={entryIcon(l)}
                title={entryLabel(l)}
                titleHref={l.path}
                desc={l.family?.short ?? l.short}
              />
            ))}
          </ul>
        </Fold>
      )}
    </section>
  )
}

/** 另册中的一行 */
function AppendixRow({ g }: { g: HubGroup }): JSX.Element {
  return (
    <div className="ss-row" id={`invest-${g.id}`}>
      <b>{g.title}</b>
      <span className="ss-chips">
        {g.links.map(l => (
          <SmartLink key={l.path} to={l.path} className="ss-chip" title={l.desc}>{l.label}</SmartLink>
        ))}
      </span>
    </div>
  )
}

export default function InvestHub(): JSX.Element {
  const book = grp('rules').links[0]
  const archived = grp('archived')
  const [mine] = useState(() => { try { return loadLocal().length } catch { return 0 } })

  return (
    <Page className="hub-page invest-hub">
      {/* 1. 卷首两栏：InkHero + 主角卡 */}
      <div className="ss-top">
        <InkHero
          variant="sub"
          title="投资"
          stamp="守正"
          line="按五件事用：管组合、看今天、研究公司、定候选、核估值。"
          hand={<>我自己每个月只打开<Link to="/invest/my-rules">「我的策略」</Link>那一页，照四条规则做一次。其余的不用急着看完。</>}
          birds={false}
        />
        <section className="ss-focus ss-focus--side" aria-label="今天做什么">
          <p className="ss-focus__kicker">今天做什么</p>
          <Link to="/invest/strategy" className="ss-focus__big">
            综合策略 <ArrowRight size={26} aria-hidden="true" />
          </Link>
          <p className="ss-focus__desc">仓位怎么定，一页给结论。到检查日看这一页就够。</p>
          <div className="ss-focus__links">
            <Link to="/invest/my-rules" className="ss-pill ss-pill--solid">我的策略</Link>
            <Link to="/research-notes" className="ss-pill">查一家公司</Link>
            <Link to="/candidates" className="ss-pill">复查我的候选{mine > 0 ? `（本机 ${mine} 家）` : ''}</Link>
            <Link to="/invest/start" className="ss-pill">第一次来？从这里开始</Link>
          </div>
        </section>
      </div>

      {/* 2. 页内目录条 */}
      <nav className="ss-steps">
        {FIVE_IDS.map((id, i) => (
          <a key={id} href={`#invest-${id}`}><b>{CN_NO[i]}</b>{grp(id).title}</a>
        ))}
      </nav>

      {/* 3. 书条 */}
      <Link to={book.path} className="ss-strip" aria-label={`先读书：${book.short}`}>
        <BookOpen size={18} aria-hidden="true" />
        <span className="ss-strip__label">先读书</span>
        <b>{book.short}</b>
        <span className="ss-strip__go">去读 →</span>
      </Link>

      {/* 4. 五件事 */}
      <FiveSection g={grp('portfolio')} index={0} />

      <FiveSection
        g={grp('today')}
        index={1}
        extra={
          <EntryCard
            icon={<Activity size={19} />}
            title="牛熊周期"
            titleHref="/monitor?tab=market-cycle"
            desc="按周 / 月复核五大指数的六维证据"
          />
        }
      />

      <FiveSection g={grp('research')} index={2} />

      <FiveSection
        g={grp('candidates')}
        index={3}
        suffix={{ '/candidates': mine > 0 ? `${mine} 家` : '' }}
      />

      <FiveSection g={grp('tools')} index={4} />

      {/* 5. 另册 */}
      <section className="ss-appendix" aria-labelledby="invest-annex-title">
        <h2 id="invest-annex-title">另册</h2>
        <p>研究记录和参照页，不影响当下怎么做。</p>
        <AppendixRow g={grp('midterm')} />
        <AppendixRow g={grp('verify')} />
        <AppendixRow g={grp('lab-observe')} />
        <AppendixRow g={grp('third-party')} />
        <AppendixRow g={grp('related')} />
      </section>

      {/* 6. 已舍弃 */}
      <Fold summary={archived.title} id="invest-archived">
        {archived.hint && <p className="ss-hero__hand">{archived.hint}</p>}
        <div className="ss-chips">
          {archived.links.map(l => (
            <Link key={l.path} to={l.path} className="ss-chip" title={l.desc}>{l.label}</Link>
          ))}
        </div>
      </Fold>
    </Page>
  )
}
