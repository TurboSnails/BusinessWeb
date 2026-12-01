import React, { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Callout, EmptyState, Segmented } from '../../components/ui'
import { parseTrending, useDailySnapshot, type TrendingRow, type TrendingSourceId } from './daily'
import { Loading, RefreshButton } from './DataChrome'
import { PartialNotice, SnapshotError, SnapshotMeta, SourceFooter, StaleNotice, SymbolLink } from './DailyChrome'
import { DataTable, matchSymbol, type Col } from './DataTable'
import { formatChange, formatMarketCap, formatPrice } from './format'
import { PanelGuide } from './PanelGuide'
import './daily-panels.css'

type ListId = Exclude<TrendingSourceId, 'stocktwits'>
const LISTS: { id: ListId; label: string; source: string; url: string; hint: string }[] = [
  { id: 'yahoo', label: 'Yahoo 热搜', source: 'Yahoo Finance 热门代码', url: 'https://finance.yahoo.com/markets/stocks/trending/', hint: 'Yahoo Finance 美国用户近期搜索和浏览最多的代码，已去掉加密货币、期货和指数。周末与假日常被加密货币占满，股票可能只剩几只。' },
  { id: 'apewisdom', label: 'Reddit 热议', source: 'ApeWisdom', url: 'https://apewisdom.io/', hint: 'ApeWisdom 统计 Reddit 股票讨论区（如 wallstreetbets、stocks）近 24 小时提及次数最多的股票和 ETF，提及次数下的小字是 24 小时前的次数。' },
]

const tone = (value: number | null): string => (value === null || value === 0 ? 'flat' : value > 0 ? 'up' : 'down')

const trendingCols = (mentions: boolean): Col<TrendingRow>[] => [
  {
    id: 'symbol', head: '代码 / 名称', sortValue: row => row.symbol,
    render: row => <><SymbolLink symbol={row.symbol} lib={row.lib} />{row.type === 'ETF' && <span className="usdc-daily-tag usdc-daily-tag--muted">ETF</span>}<small className="usdc-dt__name">{row.name}</small></>,
  },
  { id: 'rank', head: '排名', num: true, firstDir: 'asc', hint: '在这个热门榜上的名次，1 是最热。', sortValue: row => row.rank, render: row => `#${row.rank}` },
  { id: 'price', head: '价格', num: true, hint: '快照时的最近成交价，单位美元。', sortValue: row => row.price, render: row => formatPrice(row.price) },
  {
    id: 'change', head: '涨跌幅', num: true, hint: '相对上一个交易日收盘价的涨跌；绿色上涨、红色下跌。', sortValue: row => row.changePct,
    render: row => formatChange(row.changePct), cellProps: row => ({ 'data-change': row.changePct === null ? undefined : tone(row.changePct) }),
  },
  { id: 'cap', head: '市值', num: true, hint: '股价 × 总股数，用来看公司大小；ETF 没有市值。', sortValue: row => row.marketCap, render: row => (row.marketCap ? formatMarketCap(row.marketCap) : '—') },
  ...(mentions ? [{
    id: 'mentions', head: '提及次数', num: true, hint: '近 24 小时在 Reddit 股票讨论区被提到的次数；小字是 24 小时前的次数，可以看热度在升还是降。',
    sortValue: (row: TrendingRow) => row.mentions, render: (row: TrendingRow) => <>{row.mentions ?? '—'}{row.mentions24hAgo != null && <small>24 小时前 {row.mentions24hAgo}</small>}</>,
  }] : []),
]

export default function TrendingPanel(): JSX.Element {
  const [list, setList] = useState<ListId>('yahoo')
  const { state, retry } = useDailySnapshot('us-trending.json', parseTrending)
  return <section className="usdc-panel" aria-labelledby="usdc-trending-title">
    <div className="usdc-panel__head">
      <div><h2 id="usdc-trending-title">今日热门股</h2><p>散户和财经网站用户当天最关注的美股，附收盘价与涨跌幅。</p></div>
      <RefreshButton onClick={retry} loading={state.status === 'loading'} />
    </div>
    <PanelGuide
      what="当天被搜索、被讨论最多的美股：Yahoo Finance 的热搜代码，以及 Reddit 股票讨论区提及最多的股票（ApeWisdom 统计）。"
      how="看哪些股票突然变热，再点代码去查原因；Reddit 榜可以点「提及次数」排序，并和 24 小时前比较热度在升还是降。"
    />
    <Segmented label="热门榜来源" items={LISTS} value={list} onChange={setList} />
    <Callout tone="muted" className="usdc-filter">热度只说明关注的人多，常伴随大涨大跌或突发消息，不代表基本面或后市方向；热门小盘股波动尤其剧烈。</Callout>
    {state.status === 'loading' && <Loading label="正在读取热门股快照…" />}
    {state.status === 'error' && <SnapshotError state={state} onRetry={retry} />}
    {state.status === 'ready' && (() => {
      const { data } = state
      const source = data.sources[list]
      const failed = LISTS.filter(item => data.sources[item.id] && !data.sources[item.id]!.ok)
        .map(item => ({ label: item.label, fetchedAt: data.sources[item.id]!.fetchedAt }))
      const stocktwits = data.sources.stocktwits
      return <>
        <SnapshotMeta dateLabel="报价交易日" asOf={data.asOf} fetchedAt={data.fetchedAt} />
        <StaleNotice asOf={data.asOf} />
        <PartialNotice parts={failed} />
        <p className="usdc-source">{LISTS.find(item => item.id === list)?.hint} 价格与涨跌幅取自 Yahoo Finance 报价，是快照时的最近成交价。</p>
        {!source || source.rows.length === 0
          ? <EmptyState title="这一榜暂时没有股票"><p>可以切换另一个来源，或稍后刷新。</p></EmptyState>
          : <DataTable key={list} rows={source.rows} cols={trendingCols(list === 'apewisdom')} rowKey={row => row.symbol}
            caption={`${LISTS.find(item => item.id === list)?.label}，按热度排名`} defaultOrder="按热度排名"
            search={{ placeholder: '筛选代码或名称', match: (row, q) => matchSymbol(row.symbol, row.name, q) }} />}
        {stocktwits && !stocktwits.ok && <p className="usdc-note">Stocktwits 热门榜{stocktwits.blocked ? '需要通过人机验证，自动脚本无法免登录读取，暂不展示。' : '本次没有取到。'}</p>}
        <SourceFooter>来源：{LISTS.map((item, index) => <React.Fragment key={item.id}>{index > 0 && '、'}<a href={item.url} target="_blank" rel="noreferrer">{item.source}<ExternalLink size={11} aria-hidden="true" /></a></React.Fragment>)}（Reddit 提及次数）；报价来自 Yahoo Finance。</SourceFooter>
      </>
    })()}
  </section>
}
