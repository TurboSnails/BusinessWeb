import React, { useMemo, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Callout, EmptyState, LoadError, Segmented, Stat, StatGrid } from '../../components/ui'
import { Loading, RefreshButton } from './DataChrome'
import { FinraFooter, FinraLookup, MiniBars, SymbolCell } from './FinraChrome'
import { formatNyTime, formatVolume } from './format'
import {
  formatPct, formatPoints, parseShortVolume, SHORT_TOP, SHORT_VOLUME_FILE, shortVolumeLag, topShortRows, useStaticData,
  type ShortMode, type ShortVolumeData, type ShortVolumeRow,
} from './finraData'

const MODES: { id: ShortMode; label: string }[] = [
  { id: 'ratio', label: '做空比例最高' },
  { id: 'rise', label: '较 20 日升幅最大' },
]

function ShortCard({ row, dates }: { row: ShortVolumeRow; dates: string[] }): JSX.Element {
  return <>
    <h3>{row.symbol}{row.name && <span>{row.name}</span>}</h3>
    <StatGrid className="usdc-finra-stats">
      <Stat label="当天做空比例" value={formatPct(row.ratio)} sub={`卖空 ${formatVolume(row.shortVolume)} / 成交 ${formatVolume(row.totalVolume)} 股`} />
      <Stat label="5 日均值" value={formatPct(row.avg5)} />
      <Stat label="20 日均值" value={formatPct(row.avg20)} sub={row.days < 20 ? `仅 ${row.days} 天有数据` : undefined} />
      <Stat label="较 20 日" value={formatPoints(row.change)} sub="百分点，当天 − 20 日均值" />
    </StatGrid>
    <MiniBars values={row.history} labels={dates} label={`${row.symbol} 近 ${dates.length} 个交易日做空比例，最新 ${formatPct(row.ratio)}`} />
  </>
}

function ShortTable({ rows, mode }: { rows: ShortVolumeRow[]; mode: ShortMode }): JSX.Element {
  return <div className="usdc-table-wrap usdc-finra-table-wrap"><table className="usdc-table usdc-finra-table">
    <caption className="visually-hidden">{MODES.find(item => item.id === mode)?.label}（当天向 FINRA 报告成交不少于 30 万股）</caption>
    <thead><tr><th scope="col">代码</th><th scope="col">当天比例</th><th scope="col">5 日均值</th><th scope="col">20 日均值</th><th scope="col">较 20 日（百分点）</th><th scope="col">卖空 / 成交（股）</th></tr></thead>
    <tbody>{rows.map(row => <tr key={row.symbol}>
      <SymbolCell symbol={row.symbol} name={row.name} />
      <td data-label="当天比例" className={mode === 'ratio' ? 'usdc-finra-key' : undefined}>{formatPct(row.ratio)}</td>
      <td data-label="5 日均值">{formatPct(row.avg5)}</td>
      <td data-label="20 日均值">{formatPct(row.avg20)}</td>
      <td data-label="较 20 日" className={mode === 'rise' ? 'usdc-finra-key' : undefined}>{formatPoints(row.change)}</td>
      <td data-label="卖空 / 成交">{formatVolume(row.shortVolume)} / {formatVolume(row.totalVolume)}</td>
    </tr>)}</tbody>
  </table></div>
}

function Ready({ data }: { data: ShortVolumeData }): JSX.Element {
  const [mode, setMode] = useState<ShortMode>('ratio')
  const top = useMemo(() => topShortRows(data.rows, mode), [data.rows, mode])
  const lag = shortVolumeLag(data.asOf)
  return <>
    <p className="usdc-meta">交易日：{data.asOf}（纽约）<span>本页取数：{formatNyTime(data.fetchedAt)}（纽约时间） · FINRA 每个交易日晚上发布，不是盘中实时数据</span></p>
    <p className="usdc-source">来源：<a href={data.sourceUrl} target="_blank" rel="noreferrer">FINRA Reg SHO 每日卖空成交量<ExternalLink size={12} aria-hidden="true" /></a>（<a href={data.fileUrl} target="_blank" rel="noreferrer">当天原始文件<ExternalLink size={12} aria-hidden="true" /></a>）。
      范围：{data.universe.description}，共 {data.universe.counts.total} 只，当天有数据 {data.universe.covered} 只。</p>
    {lag !== null && <Callout tone="warn" className="usdc-filter">数据停在 {data.asOf}，已落后约 {lag} 个工作日，自动更新可能中断，下面仍是旧数据。</Callout>}
    <FinraLookup rows={data.rows} placeholder="代码或中文名，如 NVDA" emptyHint="不在本页股票范围内，或当天没有向 FINRA 报告的成交。"
      render={row => <ShortCard row={row} dates={data.dates} />} />
    <Segmented label="做空比例榜单" items={MODES} value={mode} onChange={setMode} />
    {top.length === 0 ? <EmptyState title="这一榜暂时没有符合条件的股票"><p>可以切换榜单或稍后刷新。</p></EmptyState> : <ShortTable rows={top} mode={mode} />}
    <p className="usdc-note">榜单只列当天向 FINRA 报告成交至少 30 万股的股票，各取前 {SHORT_TOP} 名。{data.method}。</p>
  </>
}

export default function ShortVolumePanel(): JSX.Element {
  const { state, retry } = useStaticData(SHORT_VOLUME_FILE, parseShortVolume)
  return <section className="usdc-panel" aria-labelledby="usdc-short-title">
    <div className="usdc-panel__head">
      <div><h2 id="usdc-short-title">做空比例</h2><p>每只股票当天的卖空成交占比，以及与 5 日、20 日均值的对比。</p></div>
      <RefreshButton onClick={retry} loading={state.status === 'loading'} />
    </div>
    <Callout tone="info" className="usdc-filter usdc-finra-explain">
      <strong>这是当天卖空成交占比，包含做市商对冲，不等于空头持仓（空头持仓每半月公布）。</strong>
      数据只统计向 FINRA 报告的场外成交（含暗池和券商内部撮合），不含交易所内成交；做市商为提供流动性而卖空很常见，多数股票的比例落在 40%–60%，单日高低说明不了多少，更值得看的是相对自身均值的变化。
    </Callout>
    {state.status === 'loading' && <Loading label="正在读取 FINRA 每日卖空成交…" />}
    {state.status === 'error' && <LoadError reason={state.error === '数据文件尚未生成' ? '做空比例数据还没有生成，请稍后再来。' : undefined} detail={state.error} onRetry={retry} />}
    {state.status === 'ready' && <Ready data={state.data} />}
    <FinraFooter />
  </section>
}
