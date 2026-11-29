import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { Callout, EmptyState, LoadError, Segmented, Stat, StatGrid } from '../../components/ui'
import { Loading, RefreshButton } from './DataChrome'
import { formatChange, formatPrice, formatVolume } from './format'
import { ScanFooter, ScanIssues, ScanMeta } from './ScanChrome'
import {
  OPTIONS_ACTIVITY_FILE, changeTone, companyLink, formatRatio, formatUsd, parseOptionsActivity, useScanFile,
  type OptionContract, type OptionTicker,
} from './scanData'
import './us-scan.css'

type View = 'unusual' | 'premium' | 'contracts'
const VIEWS: { id: View; label: string }[] = [
  { id: 'unusual', label: '异常合约最多' },
  { id: 'premium', label: '成交额估算最大' },
  { id: 'contracts', label: '异常合约明细' },
]

export const OPTIONS_CAVEAT = '收盘后数据，不是实时逐笔；只看成交量相对持仓量，不能判断是买入还是卖出'

const typeText = (type: OptionContract['type']): string => (type === 'call' ? '看涨' : '看跌')
const multipleText = (c: OptionContract): string => (c.volOi === null ? '持仓为 0' : `${c.volOi.toFixed(1)} 倍`)
export const contractLabel = (c: OptionContract): string => `${c.expiry.slice(5)} 到期 ${typeText(c.type)} ${c.strike}`

function SymbolCell({ row }: { row: OptionTicker }): JSX.Element {
  const link = companyLink(row)
  return <th scope="row"><Link className="usdc-symbol" to={link.to} title={link.inLibrary ? '打开站内公司页' : '打开个股查询'}>{row.symbol}</Link></th>
}

function TickerTable({ rows, view }: { rows: OptionTicker[]; view: 'unusual' | 'premium' }): JSX.Element {
  return <div className="usdc-table-wrap">
    <table className="usdc-table usdc-scan-table usdc-options-table">
      <caption className="visually-hidden">{view === 'unusual' ? '按异常合约数从多到少' : '按期权成交额估算从大到小'}</caption>
      <thead><tr>
        <th scope="col">代码</th><th scope="col">名称</th><th scope="col">收盘 / 涨跌</th><th scope="col">看涨成交</th><th scope="col">看跌成交</th>
        <th scope="col">看跌 / 看涨</th><th scope="col">成交 ÷ 持仓</th><th scope="col">异常合约</th><th scope="col">成交额估算</th><th scope="col">最突出合约</th>
      </tr></thead>
      <tbody>{rows.map(row => <tr key={row.symbol}>
        <SymbolCell row={row} />
        <td data-label="名称" className="usdc-company">{row.name}</td>
        <td data-label="收盘 / 涨跌">{row.close === null ? '—' : formatPrice(row.close)}<small data-change={changeTone(row.changePct)}>{formatChange(row.changePct)}</small></td>
        <td data-label="看涨成交">{formatVolume(row.callVolume)} 张</td>
        <td data-label="看跌成交">{formatVolume(row.putVolume)} 张</td>
        <td data-label="看跌 / 看涨">{formatRatio(row.putCallRatio)}</td>
        <td data-label="成交 ÷ 持仓">{formatRatio(row.volOi)}</td>
        <td data-label="异常合约">{row.unusualCount} 个<small>{formatVolume(row.unusualVolume)} 张</small></td>
        <td data-label="成交额估算">{formatUsd(row.premium)}</td>
        <td data-label="最突出合约" className="usdc-scan-contract">{row.topContract
          ? <>{contractLabel(row.topContract)}<small>{formatVolume(row.topContract.volume)} 张 · 持仓 {formatVolume(row.topContract.openInterest)} · {multipleText(row.topContract)}</small></>
          : '—'}</td>
      </tr>)}</tbody>
    </table>
  </div>
}

function ContractTable({ rows, tickers }: { rows: OptionContract[]; tickers: Map<string, OptionTicker> }): JSX.Element {
  return <div className="usdc-table-wrap">
    <table className="usdc-table usdc-scan-table usdc-options-table">
      <caption className="visually-hidden">成交量达到持仓量 5 倍且至少 1000 张的合约，按成交量从高到低</caption>
      <thead><tr>
        <th scope="col">标的</th><th scope="col">合约</th><th scope="col">成交量</th><th scope="col">持仓量</th><th scope="col">成交 ÷ 持仓</th>
        <th scope="col">最新价</th><th scope="col">成交额估算</th><th scope="col">隐含波动率</th>
      </tr></thead>
      <tbody>{rows.map(c => <tr key={c.contract}>
        <th scope="row"><Link className="usdc-symbol" to={companyLink(tickers.get(c.symbol) ?? { symbol: c.symbol, market: null, code: null }).to}>{c.symbol}</Link></th>
        <td data-label="合约" className="usdc-company" data-option={c.type}>{contractLabel(c)}<small>{c.contract}</small></td>
        <td data-label="成交量">{formatVolume(c.volume)} 张</td>
        <td data-label="持仓量">{formatVolume(c.openInterest)} 张</td>
        <td data-label="成交 ÷ 持仓">{multipleText(c)}</td>
        <td data-label="最新价">{c.lastPrice === null ? '—' : formatPrice(c.lastPrice)}</td>
        <td data-label="成交额估算">{formatUsd(c.premium)}</td>
        <td data-label="隐含波动率">{c.iv === null ? '—' : `${c.iv.toFixed(1)}%`}</td>
      </tr>)}</tbody>
    </table>
  </div>
}

export default function OptionsActivityPanel({ now }: { now?: Date } = {}): JSX.Element {
  const [view, setView] = useState<View>('unusual')
  const { state, retry } = useScanFile(OPTIONS_ACTIVITY_FILE, parseOptionsActivity)
  const data = state.status === 'ready' ? state.data : null
  return <section className="usdc-panel" aria-labelledby="usdc-options-title">
    <div className="usdc-panel__head">
      <div><h2 id="usdc-options-title">期权成交异常（收盘后近似）</h2><p>大盘股期权里，哪些合约当天的成交量远超原有持仓量。</p></div>
      <RefreshButton onClick={retry} loading={state.status === 'loading'} />
    </div>
    <Callout tone="warn" className="usdc-filter">{OPTIONS_CAVEAT}。</Callout>
    <Segmented label="期权异常视图" items={VIEWS} value={view} onChange={setView} />
    {state.status === 'loading' && <Loading label="正在读取收盘后期权扫描…" />}
    {state.status === 'error' && <LoadError reason={state.error === '数据文件尚未生成' ? '收盘后期权扫描文件还没有生成，请等下一个交易日收盘后再看。' : undefined} detail={state.error} onRetry={retry} />}
    {data && <>
      <ScanMeta asOf={data.asOf} generatedAt={data.generatedAt} now={now} />
      <StatGrid className="usdc-scan-stats">
        <Stat label="扫描股票" value={`${data.universe.covered} / ${data.universe.total}`} sub="标普 100 ∪ Nasdaq-100" />
        <Stat label="名单内看跌 / 看涨成交比" value={formatRatio(data.totals.putCallRatio)} sub={<span>看跌 {formatVolume(data.totals.putVolume)} 张 · 看涨 {formatVolume(data.totals.callVolume)} 张</span>} />
        <Stat label="异常合约" value={`${data.totals.unusualContracts} 个`} sub={`成交 ≥ ${formatVolume(data.thresholds.minContractVolume)} 张且 ≥ ${data.thresholds.volOiMultiple} 倍持仓`} />
      </StatGrid>
      <Callout tone="muted" className="usdc-filter">
        名单固定：标普 100（{data.universe.sp100} 只，成分截至 {data.universe.sp100AsOf}）与 Nasdaq-100（{data.universe.ndx} 只，截至 {data.universe.ndxAsOf}）去重，GOOG 并入 GOOGL，共 {data.universe.total} 只；ETF 不在内。
        每只股票只取 {data.thresholds.windowDays} 天内最近 {data.thresholds.maxExpirations} 个到期日的合约，只计当天有成交的合约。
        持仓量是前一交易日结算后的数据，「成交 ÷ 持仓」高说明当天新开或换手的合约多。成交额估算 = 成交量 × 最新成交价 × 100。
      </Callout>
      {view === 'contracts'
        ? data.contracts.length === 0
          ? <EmptyState title="这个交易日没有达到门槛的异常合约"><p>可以切换到「成交额估算最大」看成交集中在哪些股票。</p></EmptyState>
          : <ContractTable rows={data.contracts} tickers={new Map([...data.byPremium, ...data.byUnusual].map(t => [t.symbol, t]))} />
        : (view === 'unusual' ? data.byUnusual : data.byPremium).length === 0
          ? <EmptyState title="这个交易日没有达到门槛的股票"><p>可以稍后刷新，或切换其他视图。</p></EmptyState>
          : <TickerTable rows={view === 'unusual' ? data.byUnusual : data.byPremium} view={view} />}
      <p className="usdc-note">同一笔成交既可能是买入开仓，也可能是卖出开仓或对冲；价外短期合约的大成交也常见于做市商与组合交易。把它当作「需要留意的线索」，不要当作方向信号。</p>
      <ScanIssues issues={data.issues} />
      <ScanFooter source="Yahoo Finance 期权链（收盘后快照）" />
    </>}
  </section>
}
