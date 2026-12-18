import { TABS as TAB_DATA, type TabId } from './InvestmentPlan2026.data'
import React, { useLayoutEffect, useMemo, useRef } from 'react'
import { SIGNALS } from '../features/macro/stages'
import { signalValues } from '../features/macro/indicators'
import { useMacroSnapshot } from '../features/macro/useMacroSnapshot'
import { useLocation, useSearchParams } from 'react-router-dom'
import { PageTabs, PageTitle } from '../components/ui/PageTabs'
import { CalendarDays, ClipboardCheck, Factory, Filter, Gauge, LayoutDashboard, PieChart, Thermometer } from 'lucide-react'
import { Page } from '../components/ui'
import IndustryTrend from '../features/plan/IndustryTrend'
import { ExampleBanner } from '../features/plan/ExampleBanner'
import { dayDiff } from '../features/investment-plan/planFormat'
import { CALENDAR } from '../features/investment-plan/plan2026Data'
import { Overview } from '../features/investment-plan/components/Plan2026Overview'
import { Allocation } from '../features/investment-plan/components/Plan2026Allocation'
import { Dashboard } from '../features/investment-plan/components/Plan2026Dashboard'
import { ScreeningFlow } from '../features/investment-plan/components/Plan2026Screening'
import { CalendarTab } from '../features/investment-plan/components/Plan2026Calendar'
import { Sentiment } from '../features/investment-plan/components/Plan2026Sentiment'
import { Review } from '../features/investment-plan/components/Plan2026Review'
import { PlanDrafts } from '../features/investment-plan/components/planUi'
import '../styles/plan.css'
import '../styles/annual-plan.css'

/* ───────────────────────── 页面 ───────────────────────── */

const tabIcons = {
  'overview': <LayoutDashboard size={17} />,
  'industry': <Factory size={17} />,
  'screening': <Filter size={17} />,
  'allocation': <PieChart size={17} />,
  'dashboard': <Gauge size={17} />,
  'calendar': <CalendarDays size={17} />,
  'sentiment': <Thermometer size={17} />,
  'review': <ClipboardCheck size={17} />,
}
const TABS = TAB_DATA.map(tab => ({ ...tab, icon: tabIcons[tab.id] }))

const InvestmentPlan2026 = () => {
  // 页签记在 URL 里：刷新、分享、浏览器返回都停在同一处；默认「总览」
  const [urlParams, setUrlParams] = useSearchParams()
  const tab: TabId = TABS.some(t => t.id === urlParams.get('tab')) ? (urlParams.get('tab') as TabId) : 'overview'
  const setTab = (id: TabId) =>
    setUrlParams(prev => {
      const next = new URLSearchParams(prev)
      if (id === 'overview') next.delete('tab')
      else next.set('tab', id)
      next.delete('sec')
      return next
    })
  // 从长文中途点吸顶导航时，避免下一栏目停在原来的滚动深度。带锚点的链接交给站内定位。
  const panel = useRef<HTMLDivElement>(null)
  const { hash } = useLocation()
  const section = urlParams.get('sec')
  useLayoutEffect(() => {
    const node = panel.current
    if (!node || hash || node.getBoundingClientRect().top >= 0) return
    node.scrollIntoView({ block: 'start', behavior: 'instant' })
  }, [tab, section, hash])
  const today = useMemo(() => new Date(), [])

  const { snap, live, refresh } = useMacroSnapshot()
  const auto = useMemo(() => (snap ? signalValues(snap) : {}), [snap])
  const dates = useMemo(() => (snap ? Object.fromEntries(SIGNALS.flatMap(sig => { const d = snap.series[sig.id as keyof typeof snap.series]?.latest?.date; return d ? [[sig.id, d]] : [] })) : {}), [snap])
  const nextEvent = CALENDAR.find(e => dayDiff(new Date(e.date + 'T00:00:00'), today) >= 0)

  return (
    <Page className="plan-page">
      <PageTitle>投资计划</PageTitle>
      <ExampleBanner />
      <PageTabs label="投资计划栏目" items={TABS} value={tab} onChange={setTab} />
      <PlanDrafts>
        <div ref={panel} className="annual-panel" data-view={tab}>
          {tab === 'overview' && <Overview values={auto} generatedAt={snap?.generatedAt ?? ''} live={live} today={today} nextEvent={nextEvent} onOpen={setTab} />}
          {tab === 'industry' && <IndustryTrend />}
          {tab === 'screening' && <ScreeningFlow />}
          {tab === 'allocation' && <Allocation />}
          {tab === 'dashboard' && <Dashboard values={auto} dates={dates} generatedAt={snap?.generatedAt ?? ''} live={live} onRefresh={() => void refresh()} />}
          {tab === 'calendar' && <CalendarTab today={today} />}
          {tab === 'sentiment' && <Sentiment />}
          {tab === 'review' && <Review />}

          <details className="plan-revisions">
            <summary>计划修订说明 · 2026-10-04</summary>
            旧版按月份预测衰退并安排做空。本版保留财报日历与情绪解读，按信号检查风险预算，并在年末复盘原有判断。
          </details>
          <p className="plan-foot">
            本页为个人投资纪律与学习工具，阈值与比例均为示例，不构成投资建议。投资有风险，决策请结合自身情况。
          </p>
        </div>
      </PlanDrafts>
    </Page>
  )
}

export default InvestmentPlan2026
