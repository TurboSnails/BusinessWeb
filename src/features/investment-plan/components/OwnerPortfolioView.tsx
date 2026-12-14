// /invest/my-plan 顶部八块：作者写死的持仓（ownerPortfolio.ts）——「我的持仓与收益」（公司名链到站内公司页）、「我的策略」入口、「仓位分布与风险」、「估值与财报」、「两本账」（长线 / 波段、理由与证伪条件）、按新目标的评估、历史情景压力测试和「仓位控制建议」。
// 2026-12-06 起不再用 25% 回撤线：压力测试不标超线，组合层不另设上限，改为按新目标报告（OwnerObjectiveCard）。
// 对所有访客一样显示，不读本机计划；两块共用一个主题筛选：在主题表或「按主题」环形图点主题，上面的持仓表只看这个主题。
import React, { useCallback, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { holdingLink, useCompanyRefIndex } from '../../master-holdings/links'
import { OWNER_LINES, OWNER_THEME_CAP_BPS, ownerPlanDocument, ownerThemeCaps, ownerTiers } from '../ownerPortfolio'
import { ModelTrackingView } from './ModelTrackingView'
import { OwnerBooksSection } from './OwnerBooksSection'
import { OwnerObjectiveCard } from './OwnerObjectiveCard'
import { OwnerValuationSection } from './OwnerValuationSection'
import { PositionSizingSection, type SizingLine } from './PositionSizingSection'
import { StressSection } from './StressSection'
import { ThemeRiskView } from './ThemeRiskView'

export function OwnerPortfolioView(): JSX.Element {
  const doc = useMemo(() => ownerPlanDocument(), [])
  const caps = useMemo(() => ownerThemeCaps(doc.research), [doc])
  const tiers = useMemo(() => ownerTiers(), [])
  const [theme, setTheme] = useState<string | null>(null)
  // 公司名 → 站内公司页（公司库有的去研究页，没有的美股代码去个股分析）
  const companyIndex = useCompanyRefIndex()
  const linkFor = useCallback((code: string) => {
    // 港股 ADR（TCEHY、SOTGY）直接去公司库里的港股条目
    const ref = OWNER_LINES.find(l => l.code === code)?.research
    if (ref) return { href: `/research-notes/${ref.market}/${ref.code}`, title: '打开站内研究页' }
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
      <section className="ip-holdings" aria-labelledby="ip-holdings-title">
        <h2 id="ip-holdings-title" className="ip-h2">
          我的持仓与收益
        </h2>
        <ModelTrackingView doc={doc} themeFilter={theme} onThemeFilter={setTheme} tiers={tiers} linkFor={linkFor} />
      </section>
      <section className="ip-owner-rules" aria-labelledby="ip-owner-rules-title">
        <h2 id="ip-owner-rules-title" className="ip-h2">我的策略</h2>
        <p>宏观攻守 v2.2、可转债双低、谷底回补 + 管理期货补位、A 股 ETF 择时：这个月要做什么、每条的读数和代价，放在单独一页。<Link to="/invest/my-rules">打开「我的策略」</Link></p>
      </section>
      <ThemeRiskView doc={doc} fixedCaps={caps} currency="USD" activeTheme={theme} onThemePick={pickFromBelow} />
      <OwnerValuationSection linkFor={linkFor} />
      <OwnerBooksSection linkFor={linkFor} />
      <OwnerObjectiveCard />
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
      <PositionSizingSection doc={doc} lines={sizingLines} themeCap={OWNER_THEME_CAP_BPS / 10000} />
    </>
  )
}
