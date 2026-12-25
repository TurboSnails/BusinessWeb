import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { Callout, EmptyState, LoadError, Segmented } from '../../components/ui'
import { parseMovers, usdcUrl, useUsdcQuery } from './api'
import { Loading, MarketTime, RefreshButton } from './DataChrome'
import { DataTable, matchSymbol, type Col } from './DataTable'
import { formatChange, formatMarketCap, formatPrice, formatVolume, stockPath } from './format'
import { MIN_MARKET_CAP, MIN_PRICE, MIN_SURGE_RATIO } from '../../../scripts/lib/mover-limits.mjs'
import { PanelGuide } from './PanelGuide'
import type { MoverMode, MoverRow } from './types'

const MODES: { id: MoverMode; label: string; order: string }[] = [
  { id: 'gainers', label: '涨幅最大', order: '按涨幅从高到低' },
  { id: 'losers', label: '跌幅最大', order: '按跌幅从大到小' },
  { id: 'active', label: '成交最活跃', order: '按成交量从高到低' },
  { id: 'surge', label: '成交量激增', order: '按量比从高到低' },
]

const tone = (value: number | null): string => (value === null || value === 0 ? 'flat' : value > 0 ? 'up' : 'down')

export const MOVER_COLS: Col<MoverRow>[] = [
  {
    id: 'symbol', head: '代码 / 名称', sortValue: row => row.symbol,
    render: row => <><Link className="usdc-symbol" to={stockPath(row.symbol)} title="在个股查询中查看行情、新闻">{row.symbol}</Link><small className="usdc-dt__name">{row.name}</small></>,
  },
  { id: 'price', head: '价格', num: true, hint: '最近一笔成交价，单位美元。', sortValue: row => row.price, render: row => formatPrice(row.price) },
  {
    id: 'change', head: '涨跌幅', num: true, hint: '相对上一个交易日收盘价的涨跌百分比；绿色上涨、红色下跌。',
    sortValue: row => row.changePct, render: row => formatChange(row.changePct), cellProps: row => ({ 'data-change': tone(row.changePct) }),
  },
  { id: 'volume', head: '成交量', num: true, hint: '当天到目前为止成交的股数（万股 / 亿股）。', sortValue: row => row.volume, render: row => formatVolume(row.volume) },
  {
    id: 'ratio', head: '量比', num: true, hint: '当天成交量 ÷ 近 3 个月日均成交量。1 倍是平常水平，3 倍表示成交是平时的 3 倍。',
    sortValue: row => row.volumeRatio, render: row => (row.volumeRatio === null ? '—' : `${row.volumeRatio.toFixed(2)} 倍`),
  },
  { id: 'cap', head: '市值', num: true, hint: '股价 × 总股数，用来看公司大小。', sortValue: row => row.marketCap, render: row => formatMarketCap(row.marketCap) },
]

export default function MoversPanel(): JSX.Element {
  const [mode, setMode] = useState<MoverMode>('gainers')
  const { state, retry } = useUsdcQuery(usdcUrl('usdc-movers', { list: mode }), parseMovers)
  const current = MODES.find(item => item.id === mode)!
  return <section className="usdc-panel" aria-labelledby="usdc-movers-title">
    <div className="usdc-panel__head">
      <div><h2 id="usdc-movers-title">异动榜</h2><p>从当日涨跌和成交中找出变化突出的美股。</p></div>
      <RefreshButton onClick={retry} loading={state.status === 'loading'} />
    </div>
    <PanelGuide
      what="今天美股里涨得最多、跌得最多、成交最多，以及成交量突然放大的股票。盘中会随行情变化。"
      how="先在下面选一个榜单，再点表头按价格、涨跌幅、量比等排序；点股票代码可以看这只股票的行情和新闻。"
      watch="单日大涨大跌多半来自财报、并购等消息，只说明今天有事发生，不说明明天还会继续。"
    />
    <Segmented label="异动榜类型" items={MODES} value={mode} onChange={setMode} />
    <Callout tone="muted" className="usdc-filter">
      只看在交易所上市、股价至少 {MIN_PRICE} 美元、市值至少 {MIN_MARKET_CAP / 1e8} 亿美元的股票。
      {mode === 'surge' && `当天成交量至少达到过去三个月日均成交量的 ${MIN_SURGE_RATIO} 倍，才进入这张榜。`}
    </Callout>
    <section id="usdc-movers-results" aria-label="异动榜结果" tabIndex={-1}>
      {state.status === 'loading' && <Loading label={`正在读取「${current.label}」榜单…`} />}
      {state.status === 'error' && <LoadError detail={state.error} onRetry={retry} />}
      {state.status === 'ready' && <>
        <MarketTime asOf={state.data.asOf} delayedBy={state.data.delayedBy} fetchedAt={state.data.fetchedAt} />
        <p className="usdc-source">来源：Yahoo Finance 公开筛选器。{mode === 'surge' ? '成交量激增从当日成交量前 250 名和涨幅榜、跌幅榜中筛选，成交量更小的个股可能不在其中。' : '每榜最多列 50 只。'}</p>
        {state.data.partial && <Callout tone="warn" className="usdc-filter">部分筛选来源这次没有取到，本榜可能不完整，可稍后刷新。</Callout>}
        {state.data.rows.length === 0
          ? <EmptyState title="这一榜暂时没有符合过滤条件的股票"><p>可以稍后刷新，或切换其他榜单。</p></EmptyState>
          : <DataTable key={mode} rows={state.data.rows} cols={MOVER_COLS} rowKey={row => row.symbol}
            caption={`${current.label}，已按股价和市值过滤`} defaultOrder={current.order}
            search={{ placeholder: '筛选代码或公司名，如 NVDA', match: (row, q) => matchSymbol(row.symbol, row.name, q) }} />}
      </>}
    </section>
  </section>
}
