import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { EmptyState, LoadError, Segmented } from '../../components/ui'
import { parseSectors, usdcUrl, useUsdcQuery } from './api'
import { Loading, MarketTime, RefreshButton } from './DataChrome'
import { DataTable, type Col } from './DataTable'
import { formatChange, stockPath } from './format'
import { PanelGuide } from './PanelGuide'
import type { ReturnPeriod, SectorRow } from './types'

const PERIODS: { id: ReturnPeriod; label: string; hint: string }[] = [
  { id: 'day', label: '1 日', hint: '相对上一个交易日收盘价的涨跌。' },
  { id: 'week', label: '1 周', hint: '相对 7 个日历日前最后一个收盘价的涨跌。' },
  { id: 'month', label: '1 月', hint: '相对 1 个月前最后一个收盘价的涨跌。' },
  { id: 'quarter', label: '3 月', hint: '相对 3 个月前最后一个收盘价的涨跌。' },
  { id: 'ytd', label: '年初至今', hint: '相对去年最后一个交易日收盘价的涨跌。' },
]

type GroupFilter = 'all' | 'sector' | 'theme'
const GROUP_FILTERS: { id: GroupFilter; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'sector', label: '只看行业' },
  { id: 'theme', label: '只看主题' },
]

function heat(value: number | null): string {
  if (value === null || value === 0) return 'flat'
  const level = Math.abs(value) >= 10 ? 4 : Math.abs(value) >= 5 ? 3 : Math.abs(value) >= 2 ? 2 : 1
  return `${value > 0 ? 'up' : 'down'}-${level}`
}

const groupText = (group: SectorRow['group']): string => (group === 'benchmark' ? '对照' : group === 'sector' ? 'SPDR 行业' : '主题')

const SECTOR_COLS: Col<SectorRow>[] = [
  {
    id: 'symbol', head: '板块 / ETF', sortValue: row => row.symbol,
    render: row => <><Link className="usdc-symbol" to={stockPath(row.symbol)} title="在个股查询中查看这只 ETF">{row.symbol}</Link><span className="usdc-sector-name">{row.name}</span><small>{groupText(row.group)}</small></>,
  },
  ...PERIODS.map((period): Col<SectorRow> => ({
    id: period.id, head: period.label, num: true, hint: period.hint, sortValue: row => row.returns[period.id],
    render: row => formatChange(row.returns[period.id]),
    cellProps: row => {
      const value = row.returns[period.id]
      return { className: `usdc-heat usdc-heat--${heat(value)}`, 'data-change': value === null || value === 0 ? 'flat' : value > 0 ? 'up' : 'down' }
    },
  })),
]

export default function SectorPanel(): JSX.Element {
  const { state, retry } = useUsdcQuery(usdcUrl('usdc-sectors'), parseSectors)
  const [group, setGroup] = useState<GroupFilter>('all')
  const latestTime = state.status === 'ready' ? state.data.rows.map(row => row.time).filter((value): value is string => !!value).sort().at(-1) ?? null : null
  const delay = state.status === 'ready' ? Math.max(0, ...state.data.rows.map(row => row.delayedBy ?? 0)) || null : null
  const benchmark = state.status === 'ready' ? state.data.rows.filter(row => row.group === 'benchmark') : []
  const funds = state.status === 'ready' ? state.data.rows.filter(row => row.group !== 'benchmark' && (group === 'all' || row.group === group)) : []
  return <section className="usdc-panel" aria-labelledby="usdc-sectors-title">
    <div className="usdc-panel__head">
      <div><h2 id="usdc-sectors-title">板块追踪</h2><p>用行业与主题 ETF 的价格变化观察强弱，SPY 作为标普 500 对照。</p></div>
      <RefreshButton onClick={retry} loading={state.status === 'loading'} />
    </div>
    <PanelGuide
      what="每个行业（科技、医疗、能源等）和热门主题（半导体、软件、核能等）各用一只 ETF 代表，看它们最近 1 天到年初至今涨了多少。"
      how="点「1 月」「3 月」等表头排序，排在前面的是这段时间最强的板块；和第一行 SPY（标普 500）比，跑赢它说明强于大盘。"
      watch="只比较价格、不含分红；短期领涨的板块也可能很快轮换。"
      terms={[
        ['ETF', '在交易所买卖的基金，一只 ETF 打包持有一篮子股票，可以代表一个行业或主题。'],
        ['SPY', '跟踪标普 500 指数的 ETF，这里当作「大盘」的对照。'],
        ['板块轮动', '资金在不同行业之间来回切换，表现为不同时间段领涨的板块不一样。'],
      ]}
    />
    <p className="usdc-explain">1 日按上一个交易日收盘价计算；1 周、1 月、3 月按相应日历日前最后一个可得收盘价计算。只比较价格，不含分红。</p>
    {state.status === 'loading' && <Loading label="正在计算板块区间涨跌…" />}
    {state.status === 'error' && <LoadError detail={state.error} onRetry={retry} />}
    {state.status === 'ready' && <>
      <MarketTime asOf={latestTime} delayedBy={delay} fetchedAt={state.data.fetchedAt} />
      <p className="usdc-source">来源：Yahoo Finance 日线。绿色上涨、红色下跌，颜色越深表示幅度越大；点击区间名可排序（再点一次反向、第三次恢复），缺值排在最后，SPY 固定在第一行作对照。</p>
      {state.data.rows.length === 0 ? <EmptyState title="暂时没有板块行情"><p>请稍后刷新。</p></EmptyState> : <>
        <Segmented label="板块类型" items={GROUP_FILTERS} value={group} onChange={setGroup} />
        <DataTable rows={funds} pinned={benchmark} cols={SECTOR_COLS} rowKey={row => row.symbol} pageSize={0}
          caption="行业与主题 ETF 区间涨跌，对照 SPY" defaultOrder="按行业、主题分组排列" className="usdc-sector-table"
          rowClassName={row => (row.group === 'benchmark' ? 'usdc-benchmark' : undefined)} />
      </>}
    </>}
  </section>
}
