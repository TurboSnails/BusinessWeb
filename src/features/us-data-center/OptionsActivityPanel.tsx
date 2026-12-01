import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { Callout, EmptyState, LoadError, Segmented, Stat, StatGrid } from '../../components/ui'
import { Loading, RefreshButton } from './DataChrome'
import { DataTable, matchSymbol, type Col } from './DataTable'
import { MethodNote, PanelGuide } from './PanelGuide'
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

const symbolCol = <T extends { symbol: string }>(linkFor: (row: T) => { to: string; inLibrary: boolean }, name?: (row: T) => string): Col<T> => ({
  id: 'symbol', head: name ? '代码 / 名称' : '标的', sortValue: row => row.symbol,
  render: row => {
    const link = linkFor(row)
    return <><Link className="usdc-symbol" to={link.to} title={link.inLibrary ? '打开站内公司页' : '打开个股查询'}>{row.symbol}</Link>{name && <small className="usdc-dt__name">{name(row)}</small>}</>
  },
})

const TICKER_COLS: Col<OptionTicker>[] = [
  symbolCol<OptionTicker>(companyLink, row => row.name),
  {
    id: 'close', head: '收盘 / 涨跌', num: true, hint: '正股（股票本身）的收盘价和当天涨跌。', sortValue: row => row.changePct,
    render: row => <>{row.close === null ? '—' : formatPrice(row.close)}<small data-change={changeTone(row.changePct)}>{formatChange(row.changePct)}</small></>,
  },
  { id: 'call', head: '看涨成交', num: true, hint: '看涨期权（Call）当天成交张数。1 张通常对应 100 股。', sortValue: row => row.callVolume, render: row => `${formatVolume(row.callVolume)} 张` },
  { id: 'put', head: '看跌成交', num: true, hint: '看跌期权（Put）当天成交张数。', sortValue: row => row.putVolume, render: row => `${formatVolume(row.putVolume)} 张` },
  { id: 'pcr', head: '看跌 / 看涨', num: true, hint: '看跌成交 ÷ 看涨成交。大于 1 表示看跌合约成交更多。', sortValue: row => row.putCallRatio, render: row => formatRatio(row.putCallRatio) },
  { id: 'voloi', head: '成交 ÷ 持仓', num: true, hint: '这只股票所有统计合约的当天成交量 ÷ 前一天未平仓的持仓量。越高说明当天新开或换手的合约越多。', sortValue: row => row.volOi, render: row => formatRatio(row.volOi) },
  {
    id: 'unusual', head: '异常合约', num: true, hint: '成交量至少 1000 张、且达到持仓量 5 倍以上的合约个数；小字是这些合约的成交张数。',
    sortValue: row => row.unusualCount, render: row => <>{row.unusualCount} 个<small>{formatVolume(row.unusualVolume)} 张</small></>,
  },
  { id: 'premium', head: '成交额估算', num: true, hint: '成交量 × 最新成交价 × 100，粗略估计当天花在这只股票期权上的钱。', sortValue: row => row.premium, render: row => formatUsd(row.premium) },
  {
    id: 'top', head: '最突出合约', className: 'usdc-scan-contract', hint: '异常合约里成交量最大的一份：到期日、看涨或看跌、行权价；小字是成交、持仓和倍数。',
    render: row => (row.topContract
      ? <>{contractLabel(row.topContract)}<small>{formatVolume(row.topContract.volume)} 张 · 持仓 {formatVolume(row.topContract.openInterest)} · {multipleText(row.topContract)}</small></>
      : '—'),
  },
]

const contractCols = (tickers: Map<string, OptionTicker>): Col<OptionContract>[] => [
  symbolCol<OptionContract>(c => companyLink(tickers.get(c.symbol) ?? { symbol: c.symbol, market: null, code: null })),
  {
    id: 'contract', head: '合约', className: 'usdc-scan-contract', hint: '到期日（月-日）+ 看涨 / 看跌 + 行权价；小字是合约代码。', sortValue: row => row.expiry,
    render: c => <>{contractLabel(c)}<small>{c.contract}</small></>, cellProps: c => ({ 'data-option': c.type }),
  },
  { id: 'volume', head: '成交量', num: true, hint: '这份合约当天成交张数。', sortValue: c => c.volume, render: c => `${formatVolume(c.volume)} 张` },
  { id: 'oi', head: '持仓量', num: true, hint: '前一交易日结算后还没平仓的合约张数。', sortValue: c => c.openInterest, render: c => `${formatVolume(c.openInterest)} 张` },
  { id: 'voloi', head: '成交 ÷ 持仓', num: true, hint: '成交量是原有持仓的几倍；持仓为 0 时不算倍数。', sortValue: c => c.volOi, render: c => multipleText(c) },
  { id: 'last', head: '最新价', num: true, hint: '这份合约最后一笔成交价（每股），乘以 100 是一张的价格。', sortValue: c => c.lastPrice, render: c => (c.lastPrice === null ? '—' : formatPrice(c.lastPrice)) },
  { id: 'premium', head: '成交额估算', num: true, hint: '成交量 × 最新价 × 100。', sortValue: c => c.premium, render: c => formatUsd(c.premium) },
  { id: 'iv', head: '隐含波动率', num: true, hint: '从期权价格倒推出的「市场预期波动幅度」（年化）。越高说明期权越贵、市场预期波动越大。', sortValue: c => c.iv, render: c => (c.iv === null ? '—' : `${c.iv.toFixed(1)}%`) },
]

export default function OptionsActivityPanel({ now }: { now?: Date } = {}): JSX.Element {
  const [view, setView] = useState<View>('unusual')
  const { state, retry } = useScanFile(OPTIONS_ACTIVITY_FILE, parseOptionsActivity)
  const data = state.status === 'ready' ? state.data : null
  return <section className="usdc-panel" aria-labelledby="usdc-options-title">
    <div className="usdc-panel__head">
      <div><h2 id="usdc-options-title">期权成交异常（收盘后近似）</h2><p>大盘股期权里，哪些合约当天的成交量远超原有持仓量。</p></div>
      <RefreshButton onClick={retry} loading={state.status === 'loading'} />
    </div>
    <PanelGuide
      what="期权是「约定将来按某个价格买或卖股票」的合约。这里看标普 100 和纳指 100 成分股的期权，哪些合约当天成交量远远超过原有持仓。"
      how="先看「异常合约最多」找出期权交易突然变热的股票，再切到「异常合约明细」看具体是哪份合约；表头可排序。"
      watch="同一笔成交可能是买也可能是卖，可能是做市商对冲，不能当作看涨或看跌的信号。"
      terms={[
        ['看涨期权（Call）', '有权在到期前按行权价买入股票的合约。股价涨得越多，它通常越值钱。'],
        ['看跌期权（Put）', '有权在到期前按行权价卖出股票的合约，常被用来对冲下跌。'],
        ['行权价', '合约约定的买入或卖出价格。'],
        ['持仓量（未平仓量）', '还没有平掉的合约总张数，每天结算后更新一次。'],
        ['期权成交异常', '本页的定义：一份合约当天成交至少 1000 张，且达到原有持仓的 5 倍以上。'],
      ]}
    />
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
      <MethodNote summary="扫描名单与计算口径"><p>名单固定：标普 100（{data.universe.sp100} 只，成分截至 {data.universe.sp100AsOf}）与 Nasdaq-100（{data.universe.ndx} 只，截至 {data.universe.ndxAsOf}）去重，GOOG 并入 GOOGL，共 {data.universe.total} 只；ETF 不在内。
        每只股票只取 {data.thresholds.windowDays} 天内最近 {data.thresholds.maxExpirations} 个到期日的合约，只计当天有成交的合约。
        持仓量是前一交易日结算后的数据，「成交 ÷ 持仓」高说明当天新开或换手的合约多。成交额估算 = 成交量 × 最新成交价 × 100。</p></MethodNote>
      {view === 'contracts'
        ? data.contracts.length === 0
          ? <EmptyState title="这个交易日没有达到门槛的异常合约"><p>可以切换到「成交额估算最大」看成交集中在哪些股票。</p></EmptyState>
          : <DataTable key="contracts" rows={data.contracts} cols={contractCols(new Map([...data.byPremium, ...data.byUnusual].map(t => [t.symbol, t])))}
            rowKey={c => c.contract} caption="成交量达到持仓量 5 倍且至少 1000 张的合约，按成交量从高到低" defaultOrder="按成交量从高到低"
            search={{ placeholder: '筛选标的代码，如 TSLA', match: (c, q) => matchSymbol(c.symbol, null, q) }} />
        : (view === 'unusual' ? data.byUnusual : data.byPremium).length === 0
          ? <EmptyState title="这个交易日没有达到门槛的股票"><p>可以稍后刷新，或切换其他视图。</p></EmptyState>
          : <DataTable key={view} rows={view === 'unusual' ? data.byUnusual : data.byPremium} cols={TICKER_COLS} rowKey={row => row.symbol}
            caption={view === 'unusual' ? '按异常合约数从多到少' : '按期权成交额估算从大到小'}
            defaultOrder={view === 'unusual' ? '按异常合约数从多到少' : '按成交额估算从大到小'}
            search={{ placeholder: '筛选代码或公司名', match: (row, q) => matchSymbol(row.symbol, row.name, q) }} />}
      <p className="usdc-note">同一笔成交既可能是买入开仓，也可能是卖出开仓或对冲；价外短期合约的大成交也常见于做市商与组合交易。把它当作「需要留意的线索」，不要当作方向信号。</p>
      <ScanIssues issues={data.issues} />
      <ScanFooter source="Yahoo Finance 期权链（收盘后快照）" />
    </>}
  </section>
}
