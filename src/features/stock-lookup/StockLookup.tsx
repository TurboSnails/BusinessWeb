import React, { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Callout } from '../../components/ui'
import { stockLookupApi } from './api'
import type { AnalystData, NewsItem, Quote, StockLookupApi } from './types'
import { AnalystTablePanel } from './panels/AnalystTablePanel'
import { EarningsPanel } from './panels/EarningsPanel'
import { InsiderPanel } from './panels/InsiderPanel'
import { NewsCenter } from './panels/NewsCenter'
import { OffExchangePanel } from './panels/OffExchangePanel'
import { OptionsPanel } from './panels/OptionsPanel'
import { QuoteHeader } from './panels/QuoteHeader'
import { RatingDistribution } from './panels/RatingDistribution'
import { ShortInterestPanel } from './panels/ShortInterestPanel'
import { SymbolSearch } from './panels/SymbolSearch'
import { bestByName, hasChinese } from './panels/companySearch'
import { parseLookupSymbol } from './panels/symbolParse'
import { lookupMarketOf } from './marketTone'
import './stock-lookup.css'

// 共享入口：美股数据中心「个股」页签（/invest/us-data?tab=stock）与公司研究旧直链（/research-notes?tab=lookup，
// src/pages/ResearchNotes.tsx 直接加载本组件）都是这里。图表升级（指标面板、读数栏、对数、区间、全屏）与网址参数
// ind / cmp / log / range 由 ChartWorkbench 自己读写，在两处同样生效；本组件只读写 s（标的），切换标的时保留这些视图参数。
// 两处都只用已取到的 lookup-bars K 线计算，不增加请求；cmp 在比较开关关闭时只提示、不取数（回归见 chart/networkSurface.test.tsx）。
const ChartWorkbench = lazy(() => import('./chart/ChartWorkbench'))

export interface StockLookupProps {
  /** 测试注入；默认 stockLookupApi。开发环境可用 ?demo=1（生产忽略） */
  api?: StockLookupApi
}

/** 导出给测试：生产模式下 demo 查询参数不得启用演示 api */
export function resolveLookupApi(
  apiProp: StockLookupApi | undefined,
  opts: { demoParam: boolean; isDev: boolean; demoApi: StockLookupApi | null },
): { api: StockLookupApi; usingDemo: boolean } {
  if (apiProp) return { api: apiProp, usingDemo: false }
  if (opts.demoParam && opts.isDev && opts.demoApi) return { api: opts.demoApi, usingDemo: true }
  return { api: stockLookupApi, usingDemo: false }
}

export default function StockLookup({ api: apiProp }: StockLookupProps = {}): JSX.Element {
  const [params, setParams] = useSearchParams()
  const rawS = params.get('s')
  const symbol = useMemo(() => {
    if (!rawS) return null
    const trimmed = rawS.trim()
    if (!trimmed) return null
    return parseLookupSymbol(trimmed)?.symbol ?? trimmed
  }, [rawS])
  const wantDemo = params.get('demo') === '1'
  const [demoApi, setDemoApi] = useState<StockLookupApi | null>(null)

  // 仅 DEV 动态加载演示 api，生产构建不把 demoApi 打进默认路径
  useEffect(() => {
    if (!wantDemo || !import.meta.env.DEV || apiProp) {
      setDemoApi(null)
      return
    }
    let cancelled = false
    void import('./panels/demoApi').then(mod => {
      if (!cancelled) setDemoApi(mod.createDemoApi())
    })
    return () => { cancelled = true }
  }, [wantDemo, apiProp])

  const { api, usingDemo } = useMemo(
    () => resolveLookupApi(apiProp, {
      demoParam: wantDemo,
      isDev: import.meta.env.DEV,
      demoApi,
    }),
    [apiProp, wantDemo, demoApi],
  )

  const [quote, setQuote] = useState<Quote | null>(null)
  const [news, setNews] = useState<NewsItem[]>([])
  const [analysts, setAnalysts] = useState<AnalystData | null>(null)
  const [highlightId, setHighlightId] = useState<string | null>(null)

  const setSymbol = useCallback((next: string): void => {
    // 只改 s，tab 留给宿主页面：公司研究是 tab=lookup，美股数据中心是 tab=stock（改成 lookup 会被当成无效页签跳回默认页）；
    // 图表的 tf / ind / cmp / log / range 也原样保留
    setParams(prev => {
      const p = new URLSearchParams(prev)
      p.set('s', next)
      return p
    }, { replace: true })
    setQuote(null)
    setNews([])
    setAnalysts(null)
    setHighlightId(null)
  }, [setParams])

  // 网址里直接是中文名（旧链接）：先换成代码，绝不拿中文去请求行情
  const nameQuery = symbol && hasChinese(symbol) ? symbol : null
  const code = nameQuery ? null : symbol
  const [missingName, setMissingName] = useState<string | null>(null)
  useEffect(() => {
    if (!nameQuery) return
    let cancelled = false
    void bestByName(api, nameQuery).then(hit => {
      if (cancelled) return
      if (hit) setSymbol(hit.symbol)
      else setMissingName(nameQuery)
    })
    return () => { cancelled = true }
  }, [nameQuery, api, setSymbol])

  const onQuote = useCallback((q: Quote | null) => setQuote(q), [])
  const onNewsItems = useCallback((items: NewsItem[]) => setNews(items), [])
  const onAnalysts = useCallback((d: AnalystData | null) => setAnalysts(d), [])

  return (
    <div className="sl-page" data-market={code ? lookupMarketOf(code) : undefined}>
      {usingDemo ? (
        <Callout tone="warn" title="演示数据，非真实行情" className="sl-demo-banner">
          当前为开发环境演示接口：机构、媒体、人物与新闻均为虚构样本，不代表真实市场。去掉网址中的 demo 参数可走公开接口。
        </Callout>
      ) : null}
      <SymbolSearch api={api} onSelect={sym => setSymbol(sym)} showExamples={!symbol} />
      {!symbol && (
        <p className="sl-intro">
          输入公司名或股票代码（如 腾讯、茅台、MRVL），看价格、新闻和分析师看法；美股还能看财报预期、内部人买卖、做空和期权。公开数据整理，不构成买卖建议。
        </p>
      )}
      {nameQuery && (
        <p className="sl-intro" role="status">
          {missingName === nameQuery ? `没找到“${nameQuery}”，试试代码。` : '正在查找公司…'}
        </p>
      )}
      {code && (
        <>
          {/* key 跟着代码走：换一家公司时整块重建，不残留上一家的内容 */}
          <React.Fragment key={`head-${code}`}>
            <QuoteHeader symbol={code} api={api} quote={quote} onQuote={onQuote} />
          </React.Fragment>
          <Suspense fallback={<div className="sl-chart-placeholder" role="status">正在加载图表…</div>}>
            <ChartWorkbench
              symbol={code}
              api={api}
              timezone={quote?.timezone ?? 'America/New_York'}
              news={news}
              onSelectNews={id => setHighlightId(id)}
            />
          </Suspense>
          <React.Fragment key={`body-${code}`}>
            <NewsCenter
              symbol={code}
              api={api}
              timezone={quote?.timezone ?? 'America/New_York'}
              highlightId={highlightId}
              onItems={onNewsItems}
            />
            <OffExchangePanel symbol={code} api={api} />
            <RatingDistribution symbol={code} api={api} data={analysts} onData={onAnalysts} />
            <AnalystTablePanel symbol={code} data={analysts} currentPrice={quote?.price} />
            <EarningsPanel symbol={code} api={api} />
            <InsiderPanel symbol={code} api={api} />
            <ShortInterestPanel symbol={code} api={api} />
            <OptionsPanel symbol={code} api={api} />
          </React.Fragment>
        </>
      )}
    </div>
  )
}
