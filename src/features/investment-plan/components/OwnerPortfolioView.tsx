// 作者公开组合按收益、风险承受能力、持仓依据与复盘规则阅读。
// 2026-12-06 起不再用 25% 回撤线：压力测试不标超线，组合层不另设上限，改为按新目标报告（OwnerObjectiveCard）。
// 对所有访客一样显示，不读本机计划；两块共用一个主题筛选：在主题表或「按主题」环形图点主题，上面的持仓表只看这个主题。
import React, { useCallback, useMemo, useState } from 'react'
import InvestmentOutline from '../../../components/InvestmentOutline'
import { Link } from 'react-router-dom'
import { holdingLink, useCompanyRefIndex } from '../../master-holdings/links'
import { CHINA_RESERVE, OWNER_LINES, ownerPlanDocument, ownerTiers } from '../ownerPortfolio'
import { useOwnerMarks } from './useOwnerMarks'
import { ObservationRoom, OwnerKellyDetails, OwnerSeats } from './OwnerSeats'
import { ModelTrackingView } from './ModelTrackingView'
import { OwnerBooksSection } from './OwnerBooksSection'
import { OwnerObjectiveCard } from './OwnerObjectiveCard'
import { OwnerValuationSection } from './OwnerValuationSection'
import { PositionSizingSection, type SizingLine } from './PositionSizingSection'
import { StressSection } from './StressSection'
import { ThemeRiskView } from './ThemeRiskView'

// 先看收益和各仓，再按「风险检查 → 持仓依据 → 规则复盘」往下读；每个小节仍保留原锚点
const OUTLINE = [
  { id: 'ip-holdings-title', label: '收益与各仓', group: '收益与持仓' },
  { id: 'ip-themes-title', label: '集中度', group: '风险检查' },
  { id: 'ip-owner-stress-title', label: '压力测试', group: '风险检查' },
  { id: 'ip-sizing-title', label: '仓位控制', group: '风险检查' },
  { id: 'ip-owner-valuation-title', label: '估值财报', group: '持仓依据' },
  { id: 'ip-kelly', label: '半凯利测算', group: '持仓依据' },
  { id: 'ip-owner-books-title', label: '两本账', group: '持仓依据' },
  { id: 'ip-owner-objective-title', label: '旧组合回顾', group: '规则复盘' },
  { id: 'ip-owner-rules-title', label: '策略规则', group: '规则复盘' },
  { id: 'ip-watch', label: '观察室', group: '规则复盘' },
] as const

/** 一组相邻章节的起点：轻量标签，不是标题层级（页面 h2 的顺序不变） */
function GroupLabel({ id, title, hint }: { id: string; title: string; hint: string }): JSX.Element {
  return (
    <div id={id} className="invest-group">
      <p className="invest-group__label">{title}<span>{hint}</span></p>
    </div>
  )
}

export function OwnerPortfolioView(): JSX.Element {
  const marks = useOwnerMarks()
  const doc = useMemo(() => ownerPlanDocument(), [])
  const tiers = useMemo(() => ownerTiers(), [])
  const [theme, setTheme] = useState<string | null>(null)
  // 公司名 → 站内公司页（公司库有的去研究页，没有的美股代码去个股分析）
  const companyIndex = useCompanyRefIndex()
  const linkFor = useCallback((code: string) => {
    if (code === 'SLV') return null
    return holdingLink({ ticker: code }, companyIndex)
  }, [companyIndex])
  const sizingLines = useMemo<SizingLine[]>(
    () => OWNER_LINES.map(l => ({ code: l.code, name: l.name, theme: l.theme, label: `${l.code} ${l.name}`, target: l.target, ...(l.kind ? { kind: l.kind } : {}) })),
    [],
  )
  // 从下面「仓位分布与风险」点主题：筛选后把焦点移到持仓表上方的筛选栏（顺带滚过去）
  const pickFromBelow = useCallback((t: string | null) => {
    setTheme(t)
    if (t === null) return
    requestAnimationFrame(() => {
      const el = document.getElementById('ip-holdings-filter')
      if (!el) return
      el.focus({ preventScroll: true })
      el.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
    })
  }, [])

  return (
    <>
      <InvestmentOutline label="组合复盘目录" items={OUTLINE} />
      <section className="ip-holdings" aria-labelledby="ip-holdings-title">
        <div className="ip-public-heading">
          <h2 id="ip-holdings-title" className="ip-h2">我的持仓与收益</h2>
          <nav aria-label="持仓快捷查看">
            <Link to="#ip-holdings-filter">证券明细</Link>
            <Link to="#ip-themes-title">仓位分布</Link>
            <Link to="#ip-owner-stress-title">压力测试</Link>
          </nav>
        </div>
        <ModelTrackingView marks={marks} doc={doc} themeFilter={theme} onThemeFilter={setTheme} tiers={tiers} pendingSlot={CHINA_RESERVE} linkFor={linkFor}>
          {rows => <OwnerSeats marks={marks} holdings={rows} linkFor={linkFor} />}
        </ModelTrackingView>
      </section>
      <GroupLabel id="ip-group-risk" title="风险检查" hint="集中在哪、历史危机下会怎样、单只该多重" />
      <ThemeRiskView marks={marks} doc={doc} allowThemeCaps={false} currency="USD" activeTheme={theme} onThemePick={pickFromBelow} />
      <section className="ip-owner-stress" aria-labelledby="ip-owner-stress-title">
        <StressSection
          doc={doc}
          title={
            <h2 id="ip-owner-stress-title" className="ip-h2">
              如果历史重演：这些持仓放回过去的危机
            </h2>
          }
        />
      </section>
      <PositionSizingSection marks={marks} doc={doc} lines={sizingLines} />
      <GroupLabel id="ip-group-basis" title="持仓依据" hint="估值与财报、长线与波段两本账" />
      <OwnerValuationSection marks={marks} linkFor={linkFor} />
      <OwnerKellyDetails />
      <OwnerBooksSection linkFor={linkFor} />
      <GroupLabel id="ip-group-review" title="规则复盘" hint="旧组合怎么看、现行策略规则" />
      <OwnerObjectiveCard />
      <section className="ip-owner-rules" aria-labelledby="ip-owner-rules-title">
        <h2 id="ip-owner-rules-title" className="ip-h2">我的策略</h2>
        <p>宏观攻守 v2.2、可转债双低、谷底回补 + 管理期货补位、A 股 ETF 择时：这个月要做什么、每条的读数和代价，放在单独一页。<Link to="/invest/my-rules">打开「我的策略」</Link></p>
      </section>
      <ObservationRoom linkFor={linkFor} />
    </>
  )
}
