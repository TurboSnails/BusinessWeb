import { TABS, AREAS, REGIONS, CYCLES, type TabId } from './Monitor.data'
import React, { lazy, Suspense, useRef } from 'react'
import { useMacroSnapshot } from '../features/macro/useMacroSnapshot'
import { RefreshCw } from 'lucide-react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { PageTabs, PageTitle, Segmented, type TabItem } from '../components/ui/PageTabs'
import { CyclesView } from '../features/macro/CycleViews'
import { ChinaView, GuideView, HkView, OverviewView, StagesView, UsView } from '../features/macro/MacroViews'
import { LoadError, Page } from '../components/ui'
import { PageDataFreshness } from '../components/ui/PageDataFreshness'
import '../styles/monitor.css'

export { mergeSnapshot } from '../features/macro/useMacroSnapshot'

const MarketCycleView = lazy(() => import('../features/market-cycle/MarketCycleView'))
const UsMarketView = lazy(() => import('../features/us-market/UsMarketView'))
const CnMarketView = lazy(() => import('../features/cn-market/CnMarketView'))

type MethodId = 'stages' | 'guide'
// 旧地址 ?tab=stages / guide 落到方法子项；「旧版存档」已删除，?tab=archive 落到阶段与动作
const LEGACY_METHOD: Record<string, MethodId> = { stages: 'stages', guide: 'guide', archive: 'stages' }

const METHOD_ITEMS: TabItem<MethodId>[] = [
  { id: 'stages', label: '阶段与动作' },
  { id: 'guide', label: '指标说明' },
]

export default function Monitor(): JSX.Element {
  const [params, setParams] = useSearchParams()
  const tabParam = params.get('tab')
  const redirectToValuation = tabParam === 'valuation'
  const redirectToSpread = tabParam === 'spread'
  const legacyMethod = !redirectToValuation && !redirectToSpread && tabParam && Object.hasOwn(LEGACY_METHOD, tabParam)
    ? LEGACY_METHOD[tabParam]
    : null
  const tab: TabId = legacyMethod
    ? 'method'
    : TABS.some(t => t.id === tabParam) ? (tabParam as TabId) : 'overview'
  const methodParam = params.get('m')
  const method: MethodId = legacyMethod
    ?? (METHOD_ITEMS.some(m => m.id === methodParam) ? (methodParam as MethodId) : 'stages')
  const needsData = tab !== 'market-cycle' && tab !== 'us-market' && tab !== 'cn-market'
  const { data, error, retry: retrySnapshots, live, refresh, notice } = useMacroSnapshot({
    enabled: needsData && !redirectToValuation && !redirectToSpread, auto: false,
  })
  const refreshing = live === 'loading'
  const region = REGIONS.find(item => item.id === tab)
  const cycle = CYCLES.find(item => item.id === tab)
  const area = region ? 'us' : cycle ? 'market-cycle' : tab === 'method' ? 'method' : 'overview'
  const last = useRef<Partial<Record<TabId, TabId>>>({})
  const activeSnapshot = tab === 'cn' ? data?.cn : tab === 'hk' ? data?.hk : data?.us
  const go = (patch: Record<string, string | null>): void => setParams(prev => {
    const next = new URLSearchParams(prev)
    Object.entries(patch).forEach(([k, v]) => (v === null ? next.delete(k) : next.set(k, v)))
    return next
  }, { replace: true })

  if (redirectToValuation) {
    return <Navigate to="/invest/index-valuation" replace />
  }
  if (redirectToSpread) {
    const next = new URLSearchParams()
    next.set('tab', 'spread')
    const mkt = params.get('mkt')
    if (mkt) next.set('mkt', mkt)
    return <Navigate to={`/invest/index-valuation?${next}`} replace />
  }

  const snap = data?.us
  return (
    <Page className="temperature-page">
      <PageTitle>宏观温度</PageTitle>
      <PageTabs<(typeof AREAS)[number]['id']>
        label="宏观温度栏目"
        items={[...AREAS]}
        value={area}
        onChange={id => {
          last.current[area] = tab
          go({ tab: id === 'overview' ? null : last.current[id] ?? id, m: null })
        }}
      />
      {region && <Segmented label="地区数据" items={REGIONS} value={region.id} onChange={id => go({ tab: id })} />}
      {cycle && <Segmented label="经济周期" items={CYCLES} value={cycle.id} onChange={id => go({ tab: id })} />}
      <div>
        {tab === 'cn-market' && <Suspense fallback={<p role="status">正在加载中国市场…</p>}><CnMarketView /></Suspense>}
        {tab === 'us-market' && <Suspense fallback={<p role="status">正在加载美股市场…</p>}><UsMarketView /></Suspense>}
        {tab === 'market-cycle' && <Suspense fallback={<p role="status">正在加载牛熊周期面板…</p>}><MarketCycleView /></Suspense>}
        {needsData && !snap && (error
          ? <LoadError reason="宏观温度这份读数现在拿不到。" onRetry={retrySnapshots} />
          : <p role="status" className="macro-muted">正在加载宏观数据…</p>)}
        {/* 周期位置页的阶段划分是人工常量，刷新不会改变判断；读数各自带日期与来源，所以不显示快照日期与刷新条 */}
        {snap && data && activeSnapshot && needsData && tab !== 'cycles' && (
          <div className="temperature-tools">
            <details>
              <summary>{activeSnapshot.fetchedAt ? '拉取 ' + activeSnapshot.fetchedAt.slice(0, 10) : '快照日期 ' + activeSnapshot.generatedAt.slice(0, 10)}</summary>
              <PageDataFreshness checkedAt={activeSnapshot.fetchedAt ?? activeSnapshot.checkedAt} dataLabel="指标观测日期"
                dataDates={(region ? [activeSnapshot] : [data.us, data.cn, data.hk]).flatMap(section => Object.values(section?.series ?? {}).map(d => d.latest.date))}
                note="各指标发布时间不同，请以每项的观测日期为准。" />
            </details>
            <button type="button" className="tool-btn" onClick={() => void refresh()} disabled={refreshing}>
              <RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} aria-hidden="true" />{refreshing ? '正在拉取…' : '刷新最新数据'}
            </button>
            {notice && <span role="status">{notice}</span>}
          </div>
        )}
        {snap && data && tab === 'overview' && <OverviewView snap={snap} cn={data.cn} hk={data.hk} onRefresh={refresh} />}
        {snap && tab === 'us' && <UsView snap={snap} />}
        {snap && tab === 'cn' && (data?.cn ? <ChinaView snap={data.cn} /> : <LoadError reason="中国宏观数据这份读数现在拿不到。" onRetry={retrySnapshots} />)}
        {snap && tab === 'hk' && (data?.hk ? <HkView snap={data.hk} /> : <LoadError reason="港股宏观数据这份读数现在拿不到。" onRetry={retrySnapshots} />)}
        {snap && data && tab === 'cycles' && <CyclesView us={snap} cn={data.cn} hk={data.hk} />}
        {tab === 'method' && (
          <>
            <Segmented
              label="方法子栏目"
              items={METHOD_ITEMS}
              value={method}
              onChange={id => go({ tab: 'method', m: id === 'stages' ? null : id })}
            />
            {snap && method === 'stages' && <StagesView snap={snap} />}
            {snap && data && method === 'guide' && <GuideView snap={snap} cn={data.cn} hk={data.hk} />}
          </>
        )}
      </div>
      <Link className="temperature-return" to="/watch">← 返回市场快览</Link>
    </Page>
  )
}
