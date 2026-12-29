import { TABS, type TabId } from './IndexValuation.data'
import React, { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { PageTabs, PageTitle, Segmented, type TabItem } from '../components/ui/PageTabs'
import { LoadError, Page } from '../components/ui'
import { PageDataFreshness } from '../components/ui/PageDataFreshness'
import SmartLink from '../components/SmartLink'
import ValuationPlainCard from '../features/macro/ValuationPlainCard'
import { ValuationView } from '../features/macro/ValuationView'
import type { IndexSnapshot } from '../features/macro/valuation'
import { SpreadView } from '../features/macro/SpreadView'
import type { SpreadSnapshot } from '../features/macro/spread'
import { UsSpreadView } from '../features/macro/UsSpreadView'
import type { UsSpreadSnapshot } from '../features/macro/usSpread'
import BogleView from '../features/bogle-formula/BogleView'
import LookthroughView from '../features/dividend-lowvol/LookthroughView'
import '../styles/monitor.css'
import { loadDataJson } from '../utils/dataJson'


type SpreadMarket = 'cn' | 'us'
const SPREAD_MARKETS: TabItem<SpreadMarket>[] = [
  { id: 'cn', label: 'A 股 · 沪深300' },
  { id: 'us', label: '美股 · 标普500' },
]

// 与其它页面共享请求与会话缓存；失败不缓存，重试按钮会重新请求
const load = <T,>(file: string): Promise<T> => loadDataJson<T>(file)

let indexCache: IndexSnapshot | null = null
let spreadCache: SpreadSnapshot | null = null
let usSpreadCache: UsSpreadSnapshot | null = null

/** 测试用：清掉模块级缓存，避免用例互相污染 */
export function resetIndexValuationCaches(): void {
  indexCache = null
  spreadCache = null
  usSpreadCache = null
}

export const INDEX_VALUATION_LEAD =
  '看各大指数现在贵不贵。四个页签：和自己过去比、和买国债比、估算以后每年大概能赚多少、把红利低波拆到每家公司算。贵不是卖出信号。'

export default function IndexValuation(): JSX.Element {
  const [params, setParams] = useSearchParams()
  const [indexes, setIndexes] = useState<IndexSnapshot | null>(indexCache)
  const [indexError, setIndexError] = useState(false)
  const [spread, setSpread] = useState<SpreadSnapshot | null>(spreadCache)
  const [spreadError, setSpreadError] = useState(false)
  const [usSpread, setUsSpread] = useState<UsSpreadSnapshot | null>(usSpreadCache)
  const [usSpreadError, setUsSpreadError] = useState(false)
  const [indexRetry, setIndexRetry] = useState(0)
  const [spreadRetry, setSpreadRetry] = useState(0)
  const [usSpreadRetry, setUsSpreadRetry] = useState(0)
  const spreadMarket: SpreadMarket = params.get('mkt') === 'us' ? 'us' : 'cn'
  const tabParam = params.get('tab')
  const tab: TabId = TABS.some(t => t.id === tabParam) ? (tabParam as TabId) : 'valuation'

  const go = (patch: Record<string, string | null>): void => setParams(prev => {
    const next = new URLSearchParams(prev)
    Object.entries(patch).forEach(([k, v]) => (v === null ? next.delete(k) : next.set(k, v)))
    return next
  }, { replace: true })

  const retryIndexes = (): void => {
    indexCache = null
    setIndexes(null)
    setIndexError(false)
    setIndexRetry(n => n + 1)
  }
  const retrySpread = (): void => {
    spreadCache = null
    setSpread(null)
    setSpreadError(false)
    setSpreadRetry(n => n + 1)
  }
  const retryUsSpread = (): void => {
    usSpreadCache = null
    setUsSpread(null)
    setUsSpreadError(false)
    setUsSpreadRetry(n => n + 1)
  }

  useEffect(() => {
    if (tab !== 'valuation') return
    // 共享读取器按 ETag 向服务器确认（本次会话内已读过则直接复用）；失败不缓存，重试会重新请求
    load<IndexSnapshot>('index-history.json')
      .then(d => { indexCache = d; setIndexes(d); setIndexError(false) })
      .catch(() => setIndexError(true))
  }, [tab, indexRetry])

  useEffect(() => {
    if (tab !== 'spread') return
    if (spreadMarket === 'us') {
      load<UsSpreadSnapshot>('us-equity-bond-spread.json')
        .then(d => { usSpreadCache = d; setUsSpread(d); setUsSpreadError(false) })
        .catch(() => setUsSpreadError(true))
    } else {
      load<SpreadSnapshot>('equity-bond-spread.json')
        .then(d => { spreadCache = d; setSpread(d); setSpreadError(false) })
        .catch(() => setSpreadError(true))
    }
  }, [tab, spreadMarket, spreadRetry, usSpreadRetry])

  return (
    <Page>
      <PageTitle>指数估值</PageTitle>
      <header className="page-head">
        <p data-testid="iv-head-lead">{INDEX_VALUATION_LEAD}</p>
        <p className="page-related" role="navigation" aria-label="相关页面">
          <SmartLink to="/index-panorama/">指数全景</SmartLink>
          <span aria-hidden="true"> · </span>
          <Link to="/invest/market-radar">市场雷达</Link>
          <span className="page-related__note">（估值只是其中一个维度）</span>
        </p>
      </header>
      <PageTabs
        label="指数估值栏目"
        items={TABS}
        value={tab}
        onChange={id => go({
          tab: id === 'valuation' ? null : id,
          mkt: id === 'spread' ? (spreadMarket === 'us' ? 'us' : null) : null,
        })}
      />
      {tab === 'valuation' && <ValuationPlainCard />}
      {tab === 'valuation' && indexes && (
        <PageDataFreshness
          checkedAt={indexes.checkedAt}
          dataLabel="指数数据日期"
          dataDates={Object.values(indexes.indexes).flatMap(index => [index.latest.date, index.agg?.date])}
        />
      )}
      <div>
        {tab === 'valuation' && (
          indexes
            ? <ValuationView key={params.get('index')} initialIndex={params.get('index')} data={indexes} onData={d => { indexCache = d }} />
            : indexError
              ? <LoadError reason="指数估值这份读数现在拿不到。" onRetry={retryIndexes} />
              : <p role="status" className="macro-muted">正在加载指数数据…</p>
        )}
        {tab === 'spread' && (
          <>
            <div className="macro-spread__market">
              <Segmented
                label="股债息差市场"
                items={SPREAD_MARKETS}
                value={spreadMarket}
                onChange={id => go({ mkt: id === 'cn' ? null : id })}
              />
            </div>
            {spreadMarket === 'cn' && (
              spread
                ? <SpreadView data={spread} />
                : spreadError
                  ? <LoadError reason="股债息差这份读数现在拿不到。" onRetry={retrySpread} />
                  : <p role="status" className="macro-muted">正在加载股债息差数据…</p>
            )}
            {spreadMarket === 'us' && (
              usSpread
                ? <UsSpreadView data={usSpread} />
                : usSpreadError
                  ? <LoadError reason="美股股债息差这份读数现在拿不到。" onRetry={retryUsSpread} />
                  : <p role="status" className="macro-muted">正在加载美股股债息差数据…</p>
            )}
          </>
        )}
        {tab === 'bogle' && <BogleView />}
        {tab === 'lookthrough' && <LookthroughView />}
      </div>
    </Page>
  )
}
