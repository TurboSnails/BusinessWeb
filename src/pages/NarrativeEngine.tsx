// 市场叙事引擎：自动发现、追踪、预测市场主题与担忧，按周回放验证。
// 数据：public/data/narrative-engine.json（scripts/narrative-fetch.mjs + scripts/narrative-engine.mjs）；方法：docs/narrative-engine.md
import { hold } from '../utils/hold'
import React, { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { LoadError, Page, PageDataFreshness, type DatasetFreshnessItem } from '../components/ui'
import { PageTabs, PageTitle, type TabItem } from '../components/ui/PageTabs'
import { parseNarrative, type NarrativeData } from '../features/narrative-engine/model'
import { BacktestPanel, ForecastPanel, GapsPanel, OverviewCard, OverviewPanel, ThemesPanel, TimelinePanel, WorriesPanel } from '../features/narrative-engine/Panels'
import { datasetErrorText, isAbortError, loadDataset } from '../utils/dataJson'
import { NARRATIVE_TAB_META } from '../features/narrative-engine/tabMeta'
import PlainFold from '../components/PlainFold'
import '../styles/narrative.css'

type TabId = 'overview' | 'themes' | 'worries' | 'gaps' | 'forecast' | 'timeline' | 'backtest'
const TABS: TabItem<TabId>[] = NARRATIVE_TAB_META.map(({ id, label }) => ({ id, label }))
const isTab = (v: string | null): v is TabId => TABS.some(t => t.id === v)

type Load =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ok'; data: NarrativeData; freshness: DatasetFreshnessItem['freshness'] }

export default function NarrativeEnginePage(): JSX.Element {
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab')
  const tab: TabId = isTab(raw) ? raw : 'overview'
  const go = (id: string): void => {
    const next = new URLSearchParams(params)
    if (id === 'overview') next.delete('tab'); else next.set('tab', id)
    setParams(next, { replace: false })
  }
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setLoad({ state: 'loading' })
    loadDataset('narrative-engine.json', {
      safeParse: (v: unknown) => {
        try { return { success: true as const, data: parseNarrative(v) } } catch (e) {
          return { success: false as const, error: { issues: [{ path: [], message: e instanceof Error ? e.message : String(e) }] } }
        }
      },
    }, { signal: controller.signal, fresh: retry > 0 })
      .then(res => setLoad({ state: 'ok', data: res.data, freshness: res.freshness }))
      .catch((error: unknown) => { if (!isAbortError(error)) setLoad({ state: 'error', message: datasetErrorText(error) }) })
    return () => controller.abort()
  }, [retry])

  const nameOf = useMemo(() => new Map(load.state === 'ok' ? load.data.themes.map(t => [t.code, t.name] as const) : []), [load])
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)

  return (
    <Page className="ne-page">
      <PageTitle>市场叙事引擎</PageTitle>
      {load.state === 'loading' && tab === 'overview' && <div className="plain-card hold-height" style={hold(505, 298)} role="status">正在读取叙事引擎数据…</div>}
      {load.state === 'ok' && tab === 'overview' && <OverviewCard data={load.data} />}
      <PlainFold id="ne-about" title="市场在讲什么故事，接下来会怎么讲" plain="用电脑按固定规则找热门题材和市场担心，只是研究线索，不是买卖信号。">
        <p className="ne-lead">
          {'自动从 300 多个同花顺概念指数里找出正在萌芽、扩张、过热和退潮的主题，用跨资产行情度量七类宏观担忧，'
            + '再把「市场定价」和「趋势证据」对照出预期差。每条预测都写明依据、置信度、验证时间和失效条件，'
            + '按周冻结、到期结算；同一套规则在过去十年逐周回放，只用当时已公开的数据。'}
        </p>
        <p className="ne-how">这是研究线索，不是买卖信号：概念指数不能直接买，生命周期是价格与成交量推断出来的，「基本面」现在只是看涨得稳不稳来猜的。</p>
      </PlainFold>
      <PageTabs label="叙事引擎栏目" items={TABS} value={tab} onChange={go} />
      {load.state === 'loading' && tab !== 'overview' && <p className="ne-empty" role="status">正在读取叙事引擎数据…</p>}
      {load.state === 'error' && <LoadError reason={load.message} onRetry={() => setRetry(n => n + 1)} />}
      {load.state === 'ok' && (
        <>
          <PageDataFreshness
            datasets={[{ label: '周线', freshness: load.freshness }]}
            note={`${load.data.week} 周${load.data.weekComplete ? '' : '（未收完）'}`}
          />
          {tab === 'overview' && <OverviewPanel data={load.data} nameOf={nameOf} goTab={go} />}
          {tab === 'themes' && <ThemesPanel data={load.data} nameOf={nameOf} />}
          {tab === 'worries' && <WorriesPanel data={load.data} />}
          {tab === 'gaps' && <GapsPanel data={load.data} />}
          {tab === 'forecast' && <ForecastPanel data={load.data} today={today} />}
          {tab === 'timeline' && <TimelinePanel data={load.data} />}
          {tab === 'backtest' && <BacktestPanel data={load.data} today={today} />}
        </>
      )}
    </Page>
  )
}
