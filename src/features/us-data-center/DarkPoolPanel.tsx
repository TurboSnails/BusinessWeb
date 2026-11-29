import React, { useMemo, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Callout, EmptyState, LoadError, Segmented, Stat, StatGrid } from '../../components/ui'
import { Loading, RefreshButton } from './DataChrome'
import { FinraFooter, FinraLookup, MiniBars, SymbolCell } from './FinraChrome'
import { formatNumber, formatNyTime, formatVolume } from './format'
import {
  ATS_TOP, ATS_WEEKLY_FILE, atsLag, formatPct, formatPoints, parseAtsWeekly, topAtsRows, useStaticData, weekRange,
  type AtsMode, type AtsRow, type AtsWeeklyData,
} from './finraData'

const MODES: { id: AtsMode; label: string }[] = [
  { id: 'volume', label: '暗池成交量最大' },
  { id: 'share', label: '暗池占比最高' },
  { id: 'rise', label: '占比较上周升幅最大' },
]

const tierLabel = (tier: string | null): string | null => tier === 'T1' ? '一档（约晚 2 周）' : tier === 'T2' ? '二档（约晚 4 周）' : null

function AtsCard({ row, weeks }: { row: AtsRow; weeks: string[] }): JSX.Element {
  const tier = tierLabel(row.tier)
  return <>
    <h3>{row.symbol}{row.name && <span>{row.name}</span>}</h3>
    <p className="usdc-finra-card__week">数据周：{weekRange(row.week)}（{row.week.slice(0, 4)} 年）{tier && ` · FINRA ${tier}`}</p>
    <StatGrid className="usdc-finra-stats">
      <Stat label="暗池占全市场成交" value={formatPct(row.share)} sub={row.totalVolume === null ? '全市场成交量暂缺' : `全市场 ${formatVolume(row.totalVolume)} 股`} />
      <Stat label="暗池成交" value={`${formatVolume(row.atsShares)} 股`} sub={`${formatVolume(row.atsTrades)} 笔${row.avgTradeSize === null ? '' : ` · 平均每笔 ${formatNumber(row.avgTradeSize)} 股`}`} />
      <Stat label="较上一可得周" value={formatPoints(row.change)} sub={row.prevWeek ? `百分点 · 上一周（${row.prevWeek.slice(5)} 起）${formatPct(row.prevShare)}` : '百分点'} />
    </StatGrid>
    <MiniBars values={row.history} labels={weeks} label={`${row.symbol} 近 ${weeks.length} 周暗池占比，最新 ${formatPct(row.share)}`} />
  </>
}

function AtsTable({ rows, mode }: { rows: AtsRow[]; mode: AtsMode }): JSX.Element {
  return <div className="usdc-table-wrap usdc-finra-table-wrap"><table className="usdc-table usdc-finra-table">
    <caption className="visually-hidden">{MODES.find(item => item.id === mode)?.label}</caption>
    <thead><tr><th scope="col">代码</th><th scope="col">暗池成交（股）</th><th scope="col">平均每笔（股）</th><th scope="col">全市场成交（股）</th><th scope="col">暗池占比</th><th scope="col">较上周（百分点）</th></tr></thead>
    <tbody>{rows.map(row => <tr key={row.symbol}>
      <SymbolCell symbol={row.symbol} name={row.name} />
      <td data-label="暗池成交" className={mode === 'volume' ? 'usdc-finra-key' : undefined}>{formatVolume(row.atsShares)}</td>
      <td data-label="平均每笔">{row.avgTradeSize === null ? '—' : formatNumber(row.avgTradeSize)}</td>
      <td data-label="全市场成交">{row.totalVolume === null ? '—' : formatVolume(row.totalVolume)}</td>
      <td data-label="暗池占比" className={mode === 'share' ? 'usdc-finra-key' : undefined}>{formatPct(row.share)}</td>
      <td data-label="较上周" className={mode === 'rise' ? 'usdc-finra-key' : undefined}>{formatPoints(row.change)}</td>
    </tr>)}</tbody>
  </table></div>
}

function Ready({ data }: { data: AtsWeeklyData }): JSX.Element {
  const [mode, setMode] = useState<AtsMode>('volume')
  const top = useMemo(() => topAtsRows(data, mode), [data, mode])
  const lag = atsLag(data.latestWeek)
  const sameWeek = data.rows.filter(row => row.week === data.latestWeek).length
  return <>
    <p className="usdc-meta">最新一周：{weekRange(data.latestWeek)}（{data.latestWeek.slice(0, 4)} 年，周一至周五）<span>本页取数：{formatNyTime(data.fetchedAt)}（纽约时间）</span></p>
    <p className="usdc-source">来源：<a href={data.sourceUrl} target="_blank" rel="noreferrer">FINRA OTC Transparency · ATS 周度成交<ExternalLink size={12} aria-hidden="true" /></a>；全市场成交量：{data.volumeSource}。
      范围：{data.universe.description}，共 {data.universe.counts.total} 只，有暗池数据 {data.universe.covered} 只。</p>
    {lag !== null && <Callout tone="warn" className="usdc-filter">最新一周停在 {data.latestWeek}（{lag} 天前），比 FINRA 正常的 2–4 周延迟还晚，自动更新可能中断，下面仍是旧数据。</Callout>}
    <FinraLookup rows={data.rows} placeholder="代码或中文名，如 AAPL" emptyHint="不在本页股票范围内，或 FINRA 近几周没有它的暗池成交记录。"
      render={row => <AtsCard row={row} weeks={data.weeks} />} />
    <Segmented label="暗池榜单" items={MODES} value={mode} onChange={setMode} />
    {top.length === 0 ? <EmptyState title="这一榜暂时没有可比较的股票"><p>可以切换榜单或稍后刷新。</p></EmptyState> : <AtsTable rows={top} mode={mode} />}
    <p className="usdc-note">榜单只比较同一周（{weekRange(data.latestWeek)}，{sameWeek} 只），各取前 {ATS_TOP} 名；FINRA 二档股票发布更晚，只能在上方查询里看到它们较早一周的数据。{data.method}。</p>
  </>
}

export default function DarkPoolPanel(): JSX.Element {
  const { state, retry } = useStaticData(ATS_WEEKLY_FILE, parseAtsWeekly)
  return <section className="usdc-panel" aria-labelledby="usdc-darkpool-title">
    <div className="usdc-panel__head">
      <div><h2 id="usdc-darkpool-title">暗池（周度近似）</h2><p>各股票一周内在另类交易系统（ATS，俗称暗池）成交的股数，及其占全市场成交的比例。</p></div>
      <RefreshButton onClick={retry} loading={state.status === 'loading'} />
    </div>
    <Callout tone="warn" className="usdc-filter usdc-finra-explain">
      <strong>FINRA 暗池周度数据，延迟约 2–4 周，不是实时大单。</strong>
      这里是整周合计，看不到单笔大单、买卖方向和成交价格；暗池成交多来自机构拆单和券商撮合，占比高低本身不代表看多或看空。
    </Callout>
    {state.status === 'loading' && <Loading label="正在读取 FINRA 暗池周度数据…" />}
    {state.status === 'error' && <LoadError reason={state.error === '数据文件尚未生成' ? '暗池数据还没有生成，请稍后再来。' : undefined} detail={state.error} onRetry={retry} />}
    {state.status === 'ready' && <Ready data={state.data} />}
    <FinraFooter />
  </section>
}
