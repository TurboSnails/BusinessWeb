import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import SmartLink from '../components/SmartLink'
import {
  Activity, ArrowRight, BookOpen, Bot, Building2, Calculator, Calendar, CalendarCheck, Car, ChartLine, ChevronDown, ClipboardCheck, CircuitBoard, Compass, Cpu, Factory, Gauge, Grid3x3,
  Landmark, ListChecks, MessagesSquare, Microscope, PieChart, Pill, Rocket, RotateCw, Sparkles, Umbrella, TrainFront, TrendingUp, type LucideIcon,
} from 'lucide-react'
import { INVEST_GROUPS, entryLabel, tabFamily, tabLabel, topLevelLinks, type HubGroup, type HubLink } from '../data/siteMap'
import { loadLocal } from '../features/candidates/store'
import '../styles/hub-pages.css'
import { Note, Page } from '../components/ui'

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

const group = (id: string): HubGroup => INVEST_GROUPS.find(g => g.id === id)!

function Card({ l }: { l: HubLink }): JSX.Element {
  const Icon = ICONS[l.path] ?? ArrowRight
  return (
    <SmartLink to={l.path} className="inv-card">
      <span className="inv-card__icon" aria-hidden="true"><Icon size={20} /></span>
      <span className="inv-card__text">
        <span className="inv-card__title">{entryLabel(l)}</span>
        <span className="inv-card__desc">{l.family?.short ?? l.short ?? l.desc}</span>
      </span>
    </SmartLink>
  )
}

/** 页签组的卡片：上面是组长卡片，下面一行列出整组页签（进入后在切换条里也是这一组） */
function FamilyCard({ l, tabs }: { l: HubLink; tabs: HubLink[] }): JSX.Element {
  return (
    <div className="inv-family">
      <Card l={l} />
      <ul className="inv-family__tabs" aria-label={`${entryLabel(l)}的页签`}>
        {tabs.map(t => (
          <li key={t.path}>
            <SmartLink to={t.path} className="inv-family__tab" title={t.short}>{tabLabel(t)}</SmartLink>
          </li>
        ))}
      </ul>
    </div>
  )
}

function GroupHead({ g, titleId }: { g: HubGroup; titleId: string }): JSX.Element {
  return (
    <div className="inv-group__head">
      {g.step && <span className="inv-group__step" aria-hidden="true">{g.step}</span>}
      <h2 id={titleId}>{g.title}</h2>
      {g.hint && <p className="inv-group__hint">{g.hint}</p>}
    </div>
  )
}

/** 卡片组：主入口是卡片（页签组占两格，下挂页签行）；次要入口（minor）收进组内折叠区 */
function CardGroup({ g, foldTitle, children }: { g: HubGroup; foldTitle?: string; children?: React.ReactNode }): JSX.Element {
  const titleId = `invest-${g.id}-title`
  const top = topLevelLinks(g)
  const main = top.filter(l => !l.minor)
  const minor = top.filter(l => l.minor)
  return (
    <section className="inv-group" id={`invest-${g.id}`} aria-labelledby={titleId}>
      <GroupHead g={g} titleId={titleId} />
      <ul className={main.length === 1 ? 'inv-cards inv-cards--single' : 'inv-cards'}>
        {main.map(l => {
          const family = tabFamily(g, l)
          return family
            ? <li key={l.path} className="inv-cards__wide"><FamilyCard l={l} tabs={family} /></li>
            : <li key={l.path}><Card l={l} /></li>
        })}
      </ul>
      {minor.length > 0 && (
        <details className="inv-minor">
          <summary className="summary-plain">{foldTitle ?? '更多'}<span className="inv-minor__count">{minor.length}</span><ChevronDown size={16} aria-hidden="true" /></summary>
          <ul className="inv-cards inv-cards--minor">
            {minor.map(l => <li key={l.path}><Card l={l} /></li>)}
          </ul>
        </details>
      )}
      {children}
    </section>
  )
}

/** 一个主入口横条 + 下面一排小卡（我的组合、候选与决策）：小卡是主入口的页签或组内次要入口 */
function PoolGroup({ g, title, count, desc }: { g: HubGroup; title: string; count?: string; desc: string }): JSX.Element {
  const titleId = `invest-${g.id}-title`
  const [head, ...rest] = g.links
  const sides = tabFamily(g, head)?.slice(1) ?? rest
  const Icon = ICONS[head.path] ?? ArrowRight
  return (
    <section className="inv-group" id={`invest-${g.id}`} aria-labelledby={titleId}>
      <GroupHead g={g} titleId={titleId} />
      <div className="inv-pool">
        <Link to={head.path} className="inv-pool__main">
          <span className="inv-card__icon" aria-hidden="true"><Icon size={22} /></span>
          <span className="inv-pool__text">
            <span className="inv-pool__title">{title}</span>
            {count && <span className="inv-pool__count">{count}</span>}
            <span className="inv-card__desc">{desc}</span>
          </span>
          <ArrowRight size={18} className="inv-book__arrow" aria-hidden="true" />
        </Link>
        {sides.length > 0 && (
          <ul className="inv-pool__sides">
            {sides.map(l => (
              <li key={l.path}>
                <SmartLink to={l.path} className="inv-pool__side">
                  <span className="inv-pool__title">{tabLabel(l)}</span>
                  <span className="inv-card__desc">{l.short ?? l.desc}</span>
                </SmartLink>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

export default function InvestHub(): JSX.Element {
  const book = group('rules').links[0]
  const related = group('related')
  const archived = group('archived')
  // 只读本机缓存的条数，不触发云同步；读不到就当 0
  const [mine] = useState(() => { try { return loadLocal().length } catch { return 0 } })

  return (
    <Page className="hub-page invest-hub">
      <header className="page-head hub-cover">
        <h1>投资</h1>
        <p>按五件事用：管好我的组合，到检查日看今天做什么，研究一家公司，把候选写成决策，再用估值工具核对价格。</p>
        <nav className="hub-jump-nav invest-tasks" aria-label="常用投资任务">
          <Link to="/invest/strategy">今天做什么</Link>
          <Link to="/research-notes">查一家公司</Link>
          <Link to="/candidates">复查我的候选{mine > 0 ? `（本机 ${mine} 家）` : ''}</Link>
          <Link to="/invest/start">第一次来？从这里开始 →</Link>
        </nav>
        <Note>
          <p>我自己每个月只打开<Link to="/invest/my-rules">我的策略</Link>那一页，照四条规则做一次。下面其余的是研究、工具和我边看边记的东西，不用急着看完。</p>
        </Note>
      </header>

      {/* 规则：书放在五件事之前 */}
      <section className="inv-rules inv-rules--single" aria-labelledby="invest-rules-title">
        <h2 id="invest-rules-title" className="visually-hidden">{group('rules').title}</h2>
        <Link to={book.path} className="inv-book">
          <span className="inv-book__icon" aria-hidden="true"><BookOpen size={24} /></span>
          <span className="inv-book__text">
            <span className="inv-book__kicker">规则 · 读这本书</span>
            <span className="inv-book__title">{book.short}</span>
            <span className="inv-book__hint">{group('rules').hint}</span>
          </span>
          <ArrowRight size={20} className="inv-book__arrow" aria-hidden="true" />
        </Link>
      </section>

      {/* 中线题材：6–15 个月的主题跟踪页，不属于五件事，不编号 */}
      <CardGroup g={group('midterm')} />

      <PoolGroup g={group('portfolio')} title="我的计划与持仓" desc="预算、配置类别、研究持仓与检查日，只存在本机（可云同步）；组合视图看币种与市场敞口" />

      <CardGroup g={group('today')} foldTitle="盘面细节（先别开）">
        <p className="inv-related"><Link to="/monitor?tab=market-cycle">牛熊周期</Link><span>按周 / 月复核沪深300、恒生指数、恒生科技、标普500、纳指100的六维证据、趋势与策略风险预算</span></p>
      </CardGroup>

      <CardGroup g={group('research')} />

      <PoolGroup g={group('candidates')} title="我的候选池" count={mine > 0 ? `${mine} 家` : '还没有公司'} desc="排序、写备注和决策记录、云同步；每家一键进入估值、DCF、网格" />

      <CardGroup g={group('tools')} />

      {/* 研究与检验：规则从哪来、每项检验的记录；不影响当下仓位，不编号 */}
      <CardGroup g={group('verify')} />

      {/* 实验观察：研究中的独立观察页，未验证，不编号 */}
      <CardGroup g={group('lab-observe')} />

      {/* 三方平台：参照第三方 App 做的页面，不属于五件事，不编号 */}
      <CardGroup g={group('third-party')} />

      <p className="inv-related">
        <span className="inv-related__label">{related.title}</span>
        {related.links.map(l => (
          <Link key={l.path} to={l.path} className="inv-related__link" title={l.desc}>
            <Sparkles size={14} aria-hidden="true" />{l.label}
          </Link>
        ))}
      </p>

      <details className="hub-group hub-group--fold" id="invest-archived">
        <summary className="summary-plain">{archived.title}<ChevronDown size={18} aria-hidden="true" /></summary>
        {archived.hint && <p className="hub-group__hint">{archived.hint}</p>}
        <div className="ui-cluster">
          {archived.links.map(l => (
            <Link key={l.path} to={l.path} className="ui-chip" title={l.desc}>
              {l.label}
            </Link>
          ))}
        </div>
      </details>
    </Page>
  )
}
