import { TABS as TAB_DATA, type TabId } from './InvestmentPlan2026.data'
import React, { useMemo } from 'react'
import { SIGNALS, computeStage } from '../features/macro/stages'
import { signalValues } from '../features/macro/indicators'
import { useMacroSnapshot } from '../features/macro/useMacroSnapshot'
import { useSearchParams } from 'react-router-dom'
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
import '../styles/plan.css'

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
    }, { replace: true })
  const today = useMemo(() => new Date(), [])

  const { snap, live, refresh } = useMacroSnapshot()
  const auto = useMemo(() => (snap ? signalValues(snap) : {}), [snap])
  const dates = useMemo(() => (snap ? Object.fromEntries(SIGNALS.flatMap(sig => { const d = snap.series[sig.id as keyof typeof snap.series]?.latest.date; return d ? [[sig.id, d]] : [] })) : {}), [snap])
  const { stage, entered } = computeStage(Object.fromEntries(Object.entries(auto).map(([k, v]) => [k, String(v)])))
  const nextEvent = CALENDAR.find(e => dayDiff(new Date(e.date), today) >= 0)

  return (
    <Page className="plan-page">
      <PageTitle>投资计划</PageTitle>
      <ExampleBanner />
      <PageTabs label="投资计划栏目" items={TABS} value={tab} onChange={setTab} />
      <div>
      <div className="page-toolbar">
        <span className="page-toolbar__note">不预测，先划线：用事前写好的规则代替年初的剧本</span>
        <span>风险阶段：<b className="plan-ink">{entered < 3 ? '待填写' : stage.name}</b></span>
        <span>{snap ? `宏观快照：${snap.generatedAt}` : '宏观快照：未取到'} · 计划修订：2026-10-04</span>
      </div>
      <details className="plan-revisions">
        <summary >修订说明</summary>
        旧版是1月写成的“衰退预警 + 做空”月度剧本，多数日期与读数已过期，也与“不预测、不加杠杆”的原则冲突。本版保留有用的工具（财报日历、情绪解读），其余改为情景触发、风险预算和年度复盘。
      </details>

      {tab === 'overview' && <Overview stage={stage} entered={entered} today={today} nextEvent={nextEvent} />}
      {tab === 'industry' && <IndustryTrend />}
      {tab === 'screening' && <ScreeningFlow />}
      {tab === 'allocation' && <Allocation />}
      {tab === 'dashboard' && <Dashboard values={auto} dates={dates} generatedAt={snap?.generatedAt ?? ''} live={live} onRefresh={() => void refresh()} />}
      {tab === 'calendar' && <CalendarTab today={today} />}
      {tab === 'sentiment' && <Sentiment />}
      {tab === 'review' && <Review />}

      <p className="plan-foot">
        本页为个人投资纪律与学习工具，阈值与比例均为示例，不构成投资建议。投资有风险，决策请结合自身情况。
      </p>
      </div>
    </Page>
  )
}

export default InvestmentPlan2026
