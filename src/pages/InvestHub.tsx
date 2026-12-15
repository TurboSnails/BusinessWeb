import { useState } from 'react'
import { Link } from 'react-router-dom'
import SmartLink from '../components/SmartLink'
import { ArrowRight } from 'lucide-react'
import { INVEST_GROUPS, entryLabel, tabFamily, tabLabel, topLevelLinks, type HubGroup, type HubLink } from '../data/siteMap'
import { loadLocal } from '../features/candidates/store'
import '../styles/hub-pages.css'
import '../styles/invest-hub.css'
import { Masthead, Page } from '../components/ui'

const CN_NO = ['一', '二', '三', '四', '五']

/** 每组一句话说明（约 30 字以内，说人话） */
const GROUP_DESC: Record<string, string> = {
  portfolio: '你的持仓、仓位与检查日，只存在本机。',
  today: '到检查日看一眼综合策略的结论就够。',
  research: '从公司库查起，按产业格局看清生意。',
  candidates: '研究筛出的和自己挑的放一起跟踪。',
  tools: '估值看贵不贵，网格管节奏，ETF 选品。',
}

const group = (id: string): HubGroup => INVEST_GROUPS.find(g => g.id === id)!

/** 目录行：标题 + 说明 + 箭头 */
function TocRow({ l, featured, suffix }: { l: HubLink; featured?: boolean; suffix?: string }): JSX.Element {
  return (
    <SmartLink to={l.path} className={featured ? 'wen-toc__row ihub-toc-featured' : 'wen-toc__row'} title={l.desc}>
      <span className="wen-toc__title">{entryLabel(l)}{suffix ? ` ${suffix}` : ''}</span>
      <span className="wen-toc__desc">{l.family?.short ?? l.short ?? ''}</span>
      <span className="wen-toc__arrow" aria-hidden="true">→</span>
    </SmartLink>
  )
}

/** 页签行：跳过组长自身（已作为 TocRow 出现） */
function SubTabs({ g, l }: { g: HubGroup; l: HubLink }): JSX.Element | null {
  const tabs = tabFamily(g, l)
  if (!tabs || tabs.length <= 1) return null
  const others = tabs.filter(t => t.path !== l.path)
  if (others.length === 0) return null
  return (
    <ul className="wen-toc__sub" aria-label={`${entryLabel(l)}的页签`}>
      {others.map(t => (
        <li key={t.path}>
          <SmartLink to={t.path} title={t.short}>{tabLabel(t)}</SmartLink>
        </li>
      ))}
    </ul>
  )
}

/** 五件事中的一组 */
function FiveGroup({ g, index, suffixes, children }: { g: HubGroup; index: number; suffixes?: Record<string, string>; children?: React.ReactNode }): JSX.Element {
  const titleId = `invest-${g.id}-title`
  const top = topLevelLinks(g)
  const main = top.filter(l => !l.minor)
  const minor = top.filter(l => l.minor)
  const isPool = g.id === 'portfolio' || g.id === 'candidates'
  // 组内主入口（如"我的计划与持仓"）单独通栏，其余两栏排列
  const featured = isPool ? main.slice(0, 1) : []
  const rest = isPool ? main.slice(1) : main

  return (
    <section className="wen-section" id={`invest-${g.id}`} aria-labelledby={titleId}>
      <h2 id={titleId} className="wen-h">
        <span className="wen-h__no" aria-hidden="true">{CN_NO[index]}、</span>
        {g.title}
        {GROUP_DESC[g.id] && <span className="wen-h__aside">{GROUP_DESC[g.id]}</span>}
      </h2>
      {featured.length > 0 && (
        <ul className="wen-toc">
          {featured.map(l => (
            <li key={l.path}>
              <TocRow l={l} featured suffix={suffixes?.[l.path]} />
              <SubTabs g={g} l={l} />
            </li>
          ))}
        </ul>
      )}
      <ul className="wen-toc ihub-toc-cols">
        {rest.map(l => (
          <li key={l.path}>
            <TocRow l={l} suffix={suffixes?.[l.path]} />
            <SubTabs g={g} l={l} />
          </li>
        ))}
      </ul>
      {minor.length > 0 && (
        <details className="wen-fold">
          <summary>{g.id === 'today' ? '盘面细节（先别开）' : `其余 ${minor.length} 项`}</summary>
          <ul className="wen-toc">
            {minor.map(l => (
              <li key={l.path}>
                <TocRow l={l} />
              </li>
            ))}
          </ul>
        </details>
      )}
      {children}
    </section>
  )
}

/** 另册中的一行 wen-inline */
function InlineGroup({ g }: { g: HubGroup }): JSX.Element {
  const all = g.links
  return (
    <div className="wen-inline" id={`invest-${g.id}`}>
      <span className="wen-inline__label">{g.title}</span>
      <ul className="wen-inline__links">
        {all.map(l => (
          <li key={l.path}>
            <SmartLink to={l.path} title={l.desc}>{l.label}</SmartLink>
          </li>
        ))}
      </ul>
    </div>
  )
}

export default function InvestHub(): JSX.Element {
  const book = group('rules').links[0]
  const archived = group('archived')
  const [mine] = useState(() => { try { return loadLocal().length } catch { return 0 } })

  return (
    <Page className="hub-page invest-hub">
      <Masthead
        title="投资"
        stamp="守正"
        lead="按五件事用：管组合、看今天、研究公司、定候选、核估值。"
        note={<p>我自己每个月只打开<Link to="/invest/my-rules">我的策略</Link>那一页，照四条规则做一次。下面其余的是研究、工具和我边看边记的东西，不用急着看完。</p>}
      />

      {/* 版框：今天做什么 */}
      <div className="wen-lead" role="region" aria-label="今天做什么">
        <p className="ihub-hero__label wen-hand">今天做什么</p>
        <Link to="/invest/strategy" className="ihub-hero__main">
          <span className="ihub-hero__title">综合策略</span>
          <span className="ihub-hero__desc">仓位怎么定，一页给结论</span>
          <ArrowRight size={20} className="ihub-hero__arrow" aria-hidden="true" />
        </Link>
        <nav className="ihub-hero__links" aria-label="常用投资任务">
          <Link to="/invest/my-rules">我的策略</Link>
          <Link to="/research-notes">查一家公司</Link>
          <Link to="/candidates">复查我的候选{mine > 0 ? `（本机 ${mine} 家）` : ''}</Link>
          <Link to="/invest/start">第一次来？从这里开始 →</Link>
        </nav>
      </div>

      {/* 书条 */}
      <Link to={book.path} className="ihub-book" aria-label={`先读书：${book.short}`}>
        先读书：{book.short} <ArrowRight size={16} className="ihub-book__arrow" aria-hidden="true" />
      </Link>

      {/* 五件事 */}
      <FiveGroup g={group('portfolio')} index={0} />

      <FiveGroup g={group('today')} index={1}>
        <div className="ihub-cycle">
          <Link to="/monitor?tab=market-cycle">牛熊周期</Link>
          <span>按周 / 月复核沪深300、恒生指数、恒生科技、标普500、纳指100的六维证据、趋势与策略风险预算</span>
        </div>
      </FiveGroup>

      <FiveGroup g={group('research')} index={2} />

      <FiveGroup g={group('candidates')} index={3} suffixes={{ '/candidates': mine > 0 ? `${mine} 家` : '' }} />

      <FiveGroup g={group('tools')} index={4} />

      {/* 另册 */}
      <section className="wen-section" aria-labelledby="invest-annex-title">
        <h2 id="invest-annex-title" className="wen-h">
          另册
          <span className="wen-h__aside">研究记录和参照页，不影响当下怎么做。</span>
        </h2>
        <InlineGroup g={group('midterm')} />
        <InlineGroup g={group('verify')} />
        <InlineGroup g={group('lab-observe')} />
        <InlineGroup g={group('third-party')} />
        <InlineGroup g={group('related')} />
      </section>

      {/* 已舍弃 */}
      <details className="wen-fold" id="invest-archived">
        <summary>{archived.title}</summary>
        {archived.hint && <p className="wen-hand">{archived.hint}</p>}
        <ul className="wen-toc">
          {archived.links.map(l => (
            <li key={l.path}>
              <Link to={l.path} className="wen-toc__row" title={l.desc}>
                <span className="wen-toc__title">{l.label}</span>
                <span className="wen-toc__arrow" aria-hidden="true">→</span>
              </Link>
            </li>
          ))}
        </ul>
      </details>
    </Page>
  )
}
