import { TABS, type TabId } from './Monitor.data'
import React, { lazy, Suspense, useEffect, useState } from 'react'
import { loadDataJson } from '../utils/dataJson'
import { RefreshCw } from 'lucide-react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { PageTabs, PageTitle, Segmented, type TabItem } from '../components/ui/PageTabs'
import { CyclesView } from '../features/macro/CycleViews'
import { ChinaView, GuideView, HkView, OverviewView, StagesView, UsView } from '../features/macro/MacroViews'
import type { MacroSnapshot } from '../features/macro/indicators'
import type { CnKey } from '../features/macro/china'
import type { HkKey } from '../features/macro/hk'
import { LoadError, Page } from '../components/ui'
import VerdictBar from '../features/combined-strategy/VerdictBar'
import { stageFromSnapshot } from '../features/macro/indicators'
import { PageDataFreshness } from '../components/ui/PageDataFreshness'
import '../styles/monitor.css'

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

// 快照只请求一次，切走再回来直接用
type Snapshots = { us: MacroSnapshot; cn: MacroSnapshot<CnKey> | null; hk: MacroSnapshot<HkKey> | null }
let snapshotCache: Snapshots | null = null
// 与宏观攻守、大师读数共享请求与会话缓存（macro-us.json 只下载一次）；失败不缓存，重试会重新请求
const load = <T,>(file: string): Promise<T> => loadDataJson<T>(file)
// 本地开发由 Vite 中间件在本机拉取；Vercel 走同源函数；GitHub Pages 通过 VITE_API_BASE 调 Vercel
const apiBase = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '')

/** 实时结果覆盖快照；某项没拉到时沿用快照里的旧值 */
export function mergeSnapshot<T extends MacroSnapshot<string>>(old: T | null, fresh: T | undefined): T | null {
  if (!fresh || !Object.keys(fresh.series).length) return old
  const series = { ...(old?.series ?? {}), ...fresh.series }
  for (const [key, previous] of Object.entries(old?.series ?? {})) {
    const incoming = fresh.series[key]
    if (previous.long && incoming && (!incoming.long || incoming.long.length < previous.long.length)) series[key] = { ...incoming, long: previous.long }
  }
  return { ...fresh, series } as T
}
const timeText = (iso: string) => new Date(iso).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })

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
  const [data, setData] = useState<Snapshots | null>(snapshotCache)
  const [error, setError] = useState('')
  const [retryKey, setRetryKey] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const [notice, setNotice] = useState('')
  const loadsMacro = !redirectToValuation && !redirectToSpread && tab !== 'us-market' && tab !== 'cn-market'

  const retrySnapshots = (): void => {
    snapshotCache = null
    setData(null)
    setError('')
    setRetryKey(n => n + 1)
  }

  /** 拉取实时数据；成功返回新快照（AI 解读会先调用它，保证解读的是最新数据） */
  const refresh = async (): Promise<Snapshots | null> => {
    setRefreshing(true); setNotice('')
    try {
      const res = await fetch(`${apiBase}/api/macro`, { cache: 'no-store' })
      const body = await res.json().catch(() => null)
      if (!res.ok || !body?.us) throw new Error(body?.error || '数据源暂时不可用')
      const us = mergeSnapshot(data?.us ?? null, body.us)!
      snapshotCache = { us, cn: mergeSnapshot(data?.cn ?? null, body.cn), hk: mergeSnapshot(data?.hk ?? null, body.hk) }
      setData(snapshotCache)
      const missing = (body.warnings as string[] | undefined)?.length ?? 0
      setNotice(`已刷新：实时数据拉取于 ${timeText(body.us.fetchedAt)}${missing ? `；${missing} 项没拉到，沿用快照` : ''}`)
      return snapshotCache
    } catch (e) {
      setNotice(`刷新失败：${e instanceof Error ? e.message : '数据源暂时不可用'}，仍显示快照数据`)
      return null
    } finally { setRefreshing(false) }
  }

  useEffect(() => {
    if (snapshotCache || !loadsMacro) return
    // 中国数据失败不影响美国部分
    Promise.all([load<MacroSnapshot>('macro-us.json'), load<MacroSnapshot<CnKey>>('macro-cn.json').catch(() => null), load<MacroSnapshot<HkKey>>('macro-hk.json').catch(() => null)])
      .then(([us, cn, hk]) => { snapshotCache = { us, cn, hk }; setData(snapshotCache) })
      .catch(() => setError('宏观数据加载失败'))
  }, [loadsMacro, retryKey])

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

  const needsData = tab !== 'market-cycle' && tab !== 'us-market' && tab !== 'cn-market'
  const snap = data?.us
  const stage = snap ? stageFromSnapshot(snap).stage : undefined
  return (
    <Page>
      <PageTitle>宏观温度</PageTitle>
      <VerdictBar stage={stage} />
      <PageTabs
        label="宏观温度栏目"
        items={TABS}
        value={tab}
        onChange={id => go({ tab: id === 'overview' ? null : id, m: null })}
      />
      {needsData && tab !== 'cycles' && snap && <PageDataFreshness checkedAt={[data.us, data.cn, data.hk].map(section => section?.checkedAt ?? section?.fetchedAt).filter(Boolean).sort().at(-1)} dataLabel="指标观测日期" dataDates={[...Object.values(snap.series).map(series => series.latest.date), ...Object.values(data?.cn?.series ?? {}).map(series => series.latest.date), ...Object.values(data?.hk?.series ?? {}).map(series => series.latest.date)]} note="各指标观测日期不同；页面显示本次核验日与可用数据日期。" />}
      <div>
        {tab === 'cn-market' && <Suspense fallback={<p role="status">正在加载中国市场…</p>}><CnMarketView /></Suspense>}
        {tab === 'us-market' && <Suspense fallback={<p role="status">正在加载美股市场…</p>}><UsMarketView /></Suspense>}
        {tab === 'market-cycle' && <Suspense fallback={<p role="status">正在加载牛熊周期面板…</p>}><MarketCycleView /></Suspense>}
        {needsData && !snap && (error
          ? <LoadError reason="宏观温度这份读数现在拿不到。" detail={error} onRetry={retrySnapshots} />
          : <p role="status" className="macro-muted">正在加载宏观数据…</p>)}
        {/* 周期位置页的阶段划分是人工常量，刷新不会改变判断；读数各自带日期与来源，所以不显示快照日期与刷新条 */}
        {snap && needsData && tab !== 'cycles' && (
          <div className="page-toolbar">
            <span className="page-toolbar__note" role="status">{notice || (snap.fetchedAt ? `实时数据 · 拉取于 ${timeText(snap.fetchedAt)}` : `当前为 ${snap.generatedAt.slice(0, 10)} 的快照，可刷新获取最新读数`)}</span>
            <button type="button" className="tool-btn tool-btn--primary" onClick={() => void refresh()} disabled={refreshing}>
              <RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} aria-hidden="true" />{refreshing ? '正在拉取…' : '刷新最新数据'}
            </button>
          </div>
        )}
        {snap && tab === 'overview' && <OverviewView snap={snap} cn={data.cn} hk={data.hk} onRefresh={refresh} />}
        {snap && tab === 'us' && <UsView snap={snap} />}
        {snap && tab === 'cn' && (data.cn ? <ChinaView snap={data.cn} /> : <LoadError reason="中国宏观数据这份读数现在拿不到。" onRetry={retrySnapshots} />)}
        {snap && tab === 'hk' && (data.hk ? <HkView snap={data.hk} /> : <LoadError reason="港股宏观数据这份读数现在拿不到。" onRetry={retrySnapshots} />)}
        {snap && tab === 'cycles' && <CyclesView us={snap} cn={data.cn} hk={data.hk} />}
        {tab === 'method' && (
          <>
            <Segmented
              label="方法子栏目"
              items={METHOD_ITEMS}
              value={method}
              onChange={id => go({ tab: 'method', m: id === 'stages' ? null : id })}
            />
            {snap && method === 'stages' && <StagesView snap={snap} />}
            {snap && method === 'guide' && <GuideView snap={snap} cn={data.cn} hk={data.hk} />}
          </>
        )}
      </div>
    </Page>
  )
}
