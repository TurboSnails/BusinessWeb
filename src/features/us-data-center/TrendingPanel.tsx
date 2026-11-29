import React, { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Callout, EmptyState, Segmented } from '../../components/ui'
import { parseTrending, useDailySnapshot, type TrendingSource, type TrendingSourceId } from './daily'
import { Loading, RefreshButton } from './DataChrome'
import { PartialNotice, SnapshotError, SnapshotMeta, SourceFooter, StaleNotice, SymbolLink } from './DailyChrome'
import { formatChange, formatMarketCap, formatPrice } from './format'
import './daily-panels.css'

type ListId = Exclude<TrendingSourceId, 'stocktwits'>
const LISTS: { id: ListId; label: string; source: string; url: string; hint: string }[] = [
  { id: 'yahoo', label: 'Yahoo 热搜', source: 'Yahoo Finance 热门代码', url: 'https://finance.yahoo.com/markets/stocks/trending/', hint: 'Yahoo Finance 美国用户近期搜索和浏览最多的代码，已去掉加密货币、期货和指数。周末与假日常被加密货币占满，股票可能只剩几只。' },
  { id: 'apewisdom', label: 'Reddit 热议', source: 'ApeWisdom', url: 'https://apewisdom.io/', hint: 'ApeWisdom 统计 Reddit 股票讨论区（如 wallstreetbets、stocks）近 24 小时提及次数最多的股票和 ETF，提及次数下的小字是 24 小时前的次数。' },
]

function TrendingTable({ id, source }: { id: ListId; source: TrendingSource }): JSX.Element {
  const mentions = id === 'apewisdom'
  return <div className="usdc-table-wrap"><table className="usdc-table usdc-trending-table">
    <caption className="visually-hidden">{LISTS.find(item => item.id === id)?.label}，按热度排名</caption>
    <thead><tr><th scope="col">代码</th><th scope="col">名称</th><th scope="col">排名</th><th scope="col">价格</th><th scope="col">涨跌幅</th><th scope="col">市值</th>{mentions && <th scope="col">提及次数</th>}</tr></thead>
    <tbody>{source.rows.map(row => <tr key={row.symbol}>
      <th scope="row"><SymbolLink symbol={row.symbol} lib={row.lib} />{row.type === 'ETF' && <span className="usdc-daily-tag usdc-daily-tag--muted">ETF</span>}</th>
      <td data-label="名称" className="usdc-company">{row.name}</td>
      <td data-label="排名">#{row.rank}</td>
      <td data-label="价格">{formatPrice(row.price)}</td>
      <td data-label="涨跌幅" data-change={row.changePct === null ? undefined : row.changePct > 0 ? 'up' : row.changePct < 0 ? 'down' : 'flat'}>{formatChange(row.changePct)}</td>
      <td data-label="市值">{row.marketCap ? formatMarketCap(row.marketCap) : '—'}</td>
      {mentions && <td data-label="提及次数">{row.mentions ?? '—'}{row.mentions24hAgo != null && <small>24 小时前 {row.mentions24hAgo}</small>}</td>}
    </tr>)}</tbody>
  </table></div>
}

export default function TrendingPanel(): JSX.Element {
  const [list, setList] = useState<ListId>('yahoo')
  const { state, retry } = useDailySnapshot('us-trending.json', parseTrending)
  return <section className="usdc-panel" aria-labelledby="usdc-trending-title">
    <div className="usdc-panel__head">
      <div><h2 id="usdc-trending-title">今日热门股</h2><p>散户和财经网站用户当天最关注的美股，附收盘价与涨跌幅。</p></div>
      <RefreshButton onClick={retry} loading={state.status === 'loading'} />
    </div>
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
          : <TrendingTable id={list} source={source} />}
        {stocktwits && !stocktwits.ok && <p className="usdc-note">Stocktwits 热门榜{stocktwits.blocked ? '需要通过人机验证，自动脚本无法免登录读取，暂不展示。' : '本次没有取到。'}</p>}
        <SourceFooter>来源：{LISTS.map((item, index) => <React.Fragment key={item.id}>{index > 0 && '、'}<a href={item.url} target="_blank" rel="noreferrer">{item.source}<ExternalLink size={11} aria-hidden="true" /></a></React.Fragment>)}（Reddit 提及次数）；报价来自 Yahoo Finance。</SourceFooter>
      </>
    })()}
  </section>
}
