import React, { useMemo, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Callout, EmptyState, LoadError, Segmented, Stat, StatGrid } from '../../components/ui'
import { Loading, RefreshButton } from './DataChrome'
import { DataTable, type Col } from './DataTable'
import { FinraFooter, FinraLookup, FinraSymbol, MiniBars } from './FinraChrome'
import { PanelGuide } from './PanelGuide'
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

const SHORT_ORDER: Record<ShortMode, string> = { ratio: '按当天做空比例从高到低', rise: '按较 20 日升幅从大到小' }

const shortCols = (mode: ShortMode): Col<ShortVolumeRow>[] => [
  { id: 'symbol', head: '代码 / 名称', sortValue: row => row.symbol, render: row => <FinraSymbol symbol={row.symbol} name={row.name} /> },
  {
    id: 'ratio', head: '当天比例', num: true, hint: '当天卖空成交股数 ÷ 向 FINRA 报告的总成交股数。', sortValue: row => row.ratio,
    render: row => formatPct(row.ratio), cellProps: () => ({ className: mode === 'ratio' ? 'usdc-finra-key' : undefined }),
  },
  { id: 'avg5', head: '5 日均值', num: true, hint: '最近 5 个交易日做空比例的平均。', sortValue: row => row.avg5, render: row => formatPct(row.avg5) },
  { id: 'avg20', head: '20 日均值', num: true, hint: '最近 20 个交易日做空比例的平均，代表这只股票的「平常水平」。', sortValue: row => row.avg20, render: row => formatPct(row.avg20) },
  {
    id: 'change', head: '较 20 日（百分点）', num: true, hint: '当天比例 − 20 日均值。正数表示今天卖空成交比平常多。', sortValue: row => row.change,
    render: row => formatPoints(row.change), cellProps: () => ({ className: mode === 'rise' ? 'usdc-finra-key' : undefined }),
  },
  { id: 'volume', head: '卖空 / 成交（股）', num: true, hint: '当天卖空成交股数 / 报告的总成交股数。', sortValue: row => row.totalVolume, render: row => `${formatVolume(row.shortVolume)} / ${formatVolume(row.totalVolume)}` },
]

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
    {top.length === 0 ? <EmptyState title="这一榜暂时没有符合条件的股票"><p>可以切换榜单或稍后刷新。</p></EmptyState>
      : <DataTable key={mode} rows={top} cols={shortCols(mode)} rowKey={row => row.symbol} className="usdc-finra-table"
        caption={`${MODES.find(item => item.id === mode)?.label}（当天向 FINRA 报告成交不少于 30 万股）`} defaultOrder={SHORT_ORDER[mode]} />}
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
    <PanelGuide
      what="每只股票当天的成交里，有多大比例是「卖空」成交（借股票来卖），数据来自 FINRA 每日报告。"
      how="先在上面查你关心的股票，看当天比例和它自己的 20 日均值差多少；下面的榜单列出比例最高、或比平常升得最多的股票。"
      watch="做市商日常也会卖空来提供流动性，所以这个比例一般就在 40%–60%，不等于有多少人在看空。"
      terms={[
        ['卖空（做空）', '先借股票卖出，以后再买回还上；股价跌了才赚钱。'],
        ['做空成交量', '当天以卖空方式成交的股数，不是空头持有的总仓位。'],
        ['空头持仓（Short Interest）', '某一天还没买回的卖空股数，交易所每半个月公布一次，本页没有。'],
        ['FINRA', '美国金融业监管局，负责汇总场外成交和暗池成交的数据。'],
      ]}
    />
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
