import React, { useMemo, useState } from 'react'
import { Download, ExternalLink } from 'lucide-react'
import { EmptyState, LoadError, Segmented, Stat, StatGrid } from '../../components/ui'
import { parsePutCall, usdcUrl, useUsdcQuery } from './api'
import { useDailySnapshot } from './daily'
import { Loading, RefreshButton } from './DataChrome'
import { DataTable, type Col } from './DataTable'
import { formatNyTime, formatVolume } from './format'
import { MethodNote, PanelGuide } from './PanelGuide'
import PutCallChart from './PutCallChart'
import {
  PC_RANGES, PC_SERIES, PC_SERIES_LABEL, PC_SOURCE_LABEL, dayChange, mergePoints, movingAverage, parsePcHistory, parseSpyFile,
  percentileRank, percentileSentence, pointFromLive, rangeStart, spyMap, toCsv, type PcPoint, type PcRange, type PcSeries,
} from './putCallHistory'

const HISTORY_FILE = 'cboe-putcall-daily.json'
const SPY_FILE = 'portfolio-prices/SPY.json'

interface TableRow {
  p: PcPoint
  change: Record<'total' | 'equity', number | null>
  spy: number | null
}

const fmt = (v: number | null | undefined): string => (v === null || v === undefined ? '—' : v.toFixed(2))
const fmtChange = (v: number | null): string => (v === null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}`)

const tableCols: Col<TableRow>[] = [
  { id: 'date', head: '日期', sortValue: row => row.p.date, firstDir: 'desc', render: row => row.p.date },
  { id: 'total', head: '总量', num: true, hint: '全部期权的看跌成交张数 ÷ 看涨成交张数。', sortValue: row => row.p.total, render: row => fmt(row.p.total) },
  { id: 'totalChange', head: '总量日变化', num: true, hint: '与上一个有数据的交易日相比，比值变了多少（不是百分比）。', sortValue: row => row.change.total, render: row => fmtChange(row.change.total) },
  { id: 'equity', head: '股票期权', num: true, hint: '只算个股期权，最常被拿来观察散户与交易者的情绪。', sortValue: row => row.p.equity, render: row => fmt(row.p.equity) },
  { id: 'equityChange', head: '股票日变化', num: true, hint: '股票期权比值与上一个有数据的交易日相比的变化。', sortValue: row => row.change.equity, render: row => fmtChange(row.change.equity) },
  { id: 'index', head: '指数期权', num: true, hint: '只算指数期权（如标普 500 指数期权），常被用来给整体持仓做保险。', sortValue: row => row.p.index, render: row => fmt(row.p.index) },
  { id: 'volume', head: '总成交（看跌 / 看涨）', num: true, hint: '当天全部期权的看跌、看涨成交张数；1995–2003 年的早期存档没有成交量。', sortValue: row => (row.p.vol.total ? row.p.vol.total.put + row.p.vol.total.call : null), render: row => (row.p.vol.total ? `${formatVolume(row.p.vol.total.put)} / ${formatVolume(row.p.vol.total.call)}` : '—') },
  { id: 'spy', head: 'SPY 收盘', num: true, hint: '标普 500 ETF 当天收盘价（拆股调整，不含分红）；2010 年以前没有。', sortValue: row => row.spy, render: row => fmt(row.spy) },
]

function RatioStat({ point, prev, keyName, rank }: { point: PcPoint; prev: PcPoint | undefined; keyName: PcSeries; rank: { pct: number } | null }): JSX.Element {
  const value = point[keyName]
  const before = prev?.[keyName] ?? null
  const change = value !== null && before !== null ? Math.round((value - before) * 100) / 100 : null
  const vol = point.vol[keyName]
  return <Stat label={PC_SERIES_LABEL[keyName]} value={fmt(value)} sub={<>
    <span>较上一交易日 {fmtChange(change)}{rank ? ` · 近 1 年 ${rank.pct}% 分位` : ''}</span>
    {vol && <span>看跌 {formatVolume(vol.put)} 张 · 看涨 {formatVolume(vol.call)} 张</span>}
  </>} />
}

/** 分位：数字 + 一根 0–100 的小横条（SVG 属性定长度，不用内联样式） */
function RankMeter({ rank }: { rank: { pct: number; days: number } | null }): JSX.Element {
  if (!rank) return <span className="usdc-pc-meter">历史不足</span>
  return <span className="usdc-pc-meter" title={`按 ${rank.days} 个交易日计算`}>
    <svg viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
      <rect className="usdc-pc-meter__track" x={0} y={0} width={100} height={6} rx={3} />
      <rect className="usdc-pc-meter__fill" x={0} y={0} width={Math.max(2, rank.pct)} height={6} rx={3} />
    </svg>
    {rank.pct}%
  </span>
}

function downloadCsv(name: string, text: string): void {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function PutCallPanel(): JSX.Element {
  const { state: live, retry: retryLive } = useUsdcQuery(usdcUrl('usdc-putcall'), parsePutCall)
  const { state: history, retry: retryHistory } = useDailySnapshot(HISTORY_FILE, parsePcHistory)
  const { state: spyFile } = useDailySnapshot(SPY_FILE, parseSpyFile)
  const [range, setRange] = useState<PcRange>('1y')
  const [series, setSeries] = useState<Record<PcSeries, boolean>>({ total: true, equity: true, index: true })
  // 均线默认跟着区间走（5 年、全部的日值太密，默认打开）；用户点过开关后就按用户的
  const [maChoice, setMaChoice] = useState<boolean | null>(null)
  const showMa = maChoice ?? (range === '5y' || range === 'all')
  const [showSpy, setShowSpy] = useState(true)

  const liveRows = live.status === 'ready' ? live.data.rows : null
  const historyPoints = history.status === 'ready' ? history.data.points : null
  const points = useMemo(() => mergePoints(historyPoints ?? [], (liveRows ?? []).map(pointFromLive)), [historyPoints, liveRows])
  const spy = useMemo(() => spyMap(spyFile.status === 'ready' ? spyFile.data : [], live.status === 'ready' ? live.data.spy : []), [spyFile, live])
  const ma = useMemo(() => ({ total: movingAverage(points, 'total'), equity: movingAverage(points, 'equity'), index: movingAverage(points, 'index') }), [points])
  const startIndex = useMemo(() => {
    const start = rangeStart(points, range)
    if (start === null) return 0
    const i = points.findIndex(p => p.date > start)
    return i < 0 ? points.length : i
  }, [points, range])
  const shown = useMemo(() => points.slice(startIndex), [points, startIndex])
  const shownMa = useMemo(() => (showMa ? { total: ma.total.slice(startIndex), equity: ma.equity.slice(startIndex), index: ma.index.slice(startIndex) } : null), [ma, showMa, startIndex])
  const tableRows = useMemo<TableRow[]>(() => shown.map((p, i) => ({
    p, spy: spy.get(p.date) ?? null,
    change: { total: dayChange(points, startIndex + i, 'total'), equity: dayChange(points, startIndex + i, 'equity') },
  })).reverse(), [shown, points, startIndex, spy])
  const ranks = useMemo(() => ({
    equity1: percentileRank(points, 'equity', 1), equity5: percentileRank(points, 'equity', 5),
    total1: percentileRank(points, 'total', 1), total5: percentileRank(points, 'total', 5),
    index1: percentileRank(points, 'index', 1),
  }), [points])

  const loading = live.status === 'loading' && history.status === 'loading'
  const failed = live.status === 'error' && history.status === 'error'
  const retry = (): void => { retryLive(); retryHistory() }
  const latest = points.at(-1)
  const prev = points.at(-2)
  const rangeLabel = PC_RANGES.find(r => r.id === range)?.label ?? ''
  const missingInRange = history.status === 'ready' && shown.length ? history.data.missing.filter(d => d >= shown[0]!.date && d <= shown.at(-1)!.date) : []
  const hasArchiveInRange = shown.some(p => p.source !== 'daily-page' && p.source !== 'live')

  return <section className="usdc-panel usdc-pc" aria-labelledby="usdc-putcall-title">
    <div className="usdc-panel__head">
      <div><h2 id="usdc-putcall-title">全市场看跌 / 看涨比</h2><p>每天看跌期权成交量除以看涨期权成交量，分别看总量、股票期权和指数期权；1995 年至今逐日可查。</p></div>
      <RefreshButton onClick={retry} loading={live.status === 'loading' || history.status === 'loading'} />
    </div>
    <PanelGuide
      what="Cboe（美国最大的期权交易所）每天统计的「看跌期权成交量 ÷ 看涨期权成交量」，分总量、股票期权、指数期权三条线，可叠加 SPY 走势对照。"
      how="比值越高，说明当天看跌期权（常用来防下跌）的成交相对越多。单日数值波动很大，常见读法是看 10 日均线，再看它在自己过去一年、五年里处在什么位置（分位）。"
      watch="指数期权常被用来给整个持仓做保险，比值天然高于股票期权；不同年份的数据来源统计范围不同，跨来源比较要谨慎。"
      terms={[
        ['看跌 / 看涨比（Put/Call Ratio）', '看跌期权成交张数 ÷ 看涨期权成交张数。1 表示两边一样多。'],
        ['股票期权', '以单只股票为标的的期权，如苹果、特斯拉的期权。'],
        ['指数期权', '以标普 500 等指数为标的的期权，多用于对冲整体下跌。'],
        ['分位', '把这段时间的每日比值从低到高排队，今天排在百分之几的位置。85% 分位表示比约 85% 的日子高。'],
        ['10 日均线', '最近 10 个交易日比值的平均数，用来过滤单日的偶然波动。'],
      ]}
    />
    <p className="usdc-explain">比值升高表示看跌成交相对更多，降低则表示看涨成交相对更多；它只是成交结构，不单独代表后市方向，也不是买卖信号。</p>
    {loading && <Loading label="正在读取 Cboe 看跌看涨比…" />}
    {failed && <LoadError reason="Cboe 看跌看涨比暂时取不到，请稍后重试。" detail={live.error} onRetry={retry} />}
    {!loading && !failed && !latest && (live.status !== 'loading' && history.status !== 'loading') && <EmptyState title="暂时没有可用的每日统计"><p>请稍后刷新。</p></EmptyState>}
    {latest && <>
      <p className="usdc-meta">统计日期：{latest.date}（纽约交易日）
        <span>{live.status === 'ready' ? `最近几周本页现取：${formatNyTime(live.data.fetchedAt)}（纽约时间）` : live.status === 'loading' ? '正在现取最近几周…' : '最近几周现取失败，显示已存档数据'} · 收盘后发布，不是实时数据</span>
      </p>
      <p className="usdc-source">来源：<a href="https://www.cboe.com/markets/us/options/market-statistics/daily/" target="_blank" rel="noreferrer">Cboe 每日期权市场统计<ExternalLink size={12} aria-hidden="true" /></a>
        、<a href="https://www.cboe.com/us/options/market_statistics/historical_data/" target="_blank" rel="noreferrer">Cboe 历史下载表<ExternalLink size={12} aria-hidden="true" /></a>；SPY 来自 Yahoo Finance。
        {history.status === 'error' && ' 长历史文件暂时没读到，下面只显示最近几周。'}
      </p>

      <StatGrid className="usdc-pc-stats">
        {PC_SERIES.map(key => <RatioStat key={key} point={latest} prev={prev} keyName={key} rank={key === 'equity' ? ranks.equity1 : key === 'total' ? ranks.total1 : ranks.index1} />)}
      </StatGrid>

      <div className="usdc-pc-context" aria-labelledby="usdc-pc-context-title">
        <h3 id="usdc-pc-context-title">放在历史里看</h3>
        <p className="usdc-pc-context__lead">{percentileSentence('股票期权', ranks.equity1)}{' '}{percentileSentence('总量', ranks.total1)}</p>
        <table className="usdc-pc-ranks">
          <caption className="visually-hidden">最新比值在近 1 年、近 5 年的历史分位</caption>
          <thead><tr><th scope="col">最新值</th><th scope="col">近 1 年分位</th><th scope="col">近 5 年分位</th></tr></thead>
          <tbody>
            {([['equity', ranks.equity1, ranks.equity5], ['total', ranks.total1, ranks.total5]] as const).map(([key, one, five]) => <tr key={key}>
              <th scope="row">{PC_SERIES_LABEL[key]} {fmt(latest[key])}</th>
              <td><RankMeter rank={one} /></td>
              <td><RankMeter rank={five} /></td>
            </tr>)}
          </tbody>
        </table>
        <p className="usdc-pc-context__note">分位按每日比值排序计算（同值算一半），只说明今天在历史里的相对位置；高分位不等于马上下跌，低分位也不等于马上上涨。</p>
      </div>

      <div className="usdc-pc-controls">
        <Segmented label="时间范围" items={PC_RANGES.map(r => ({ id: r.id, label: r.label }))} value={range} onChange={id => setRange(id)} />
        <div className="usdc-pc-toggles" role="group" aria-label="显示哪些线">
          {PC_SERIES.map(key => <button key={key} type="button" className="usdc-pc-toggle" data-series={key} aria-pressed={series[key]}
            onClick={() => setSeries(cur => ({ ...cur, [key]: !cur[key] }))}>{PC_SERIES_LABEL[key]}</button>)}
          <button type="button" className="usdc-pc-toggle" data-series="ma" aria-pressed={showMa} onClick={() => setMaChoice(!showMa)}>10 日均线</button>
          <button type="button" className="usdc-pc-toggle" data-series="spy" aria-pressed={showSpy} onClick={() => setShowSpy(v => !v)}>SPY</button>
        </div>
      </div>

      {shown.length >= 2
        ? <PutCallChart points={shown} series={series} ma={shownMa} spy={showSpy ? spy : null} rangeLabel={`近${rangeLabel}`} />
        : <p className="usdc-empty-line">这个时间范围内的数据不足两天。</p>}
      <p className="usdc-pc-chart-note">
        {showMa ? '粗线是 10 日均线，细淡线是每日值。' : '单日数值跳动大，可打开「10 日均线」看趋势。'}
        {showSpy && ' 虚线是 SPY 收盘价（右轴），只用于对照同段价格方向，与比值不共用刻度；2010 年以前没有 SPY 数据。'}
        {hasArchiveInRange && ' 竖虚线「换来源」处数据来源变了，统计范围不同，指数期权比值的水平差别尤其明显，跨线比较要谨慎。'}
        {missingInRange.length > 0 && ` 本区间有 ${missingInRange.length} 个交易日 Cboe 没有数据，图上直接连过、不补值。`}
      </p>

      <div className="usdc-pc-table">
        <div className="usdc-pc-table__head">
          <h3>逐日数值（{rangeLabel}，{shown.length} 个交易日）</h3>
          <button type="button" className="tool-btn" onClick={() => downloadCsv(`cboe-put-call-${shown[0]?.date ?? ''}-${latest.date}.csv`, toCsv(shown, spy))}>
            <Download size={14} aria-hidden="true" />下载 CSV
          </button>
        </div>
        <DataTable key={range} rows={tableRows} cols={tableCols} rowKey={row => row.p.date} pageSize={20}
          caption="逐日看跌看涨比与 SPY 收盘价" defaultOrder="按日期从新到旧" />
      </div>

      <MethodNote summary="数据来源与缺失日">
        <ul className="usdc-pc-method">
          {history.status === 'ready' && history.data.segments.map(s => <li key={s.source}>
            {s.from} 至 {s.to}：{s.url ? <a href={s.url} target="_blank" rel="noreferrer">{PC_SOURCE_LABEL[s.source]}</a> : PC_SOURCE_LABEL[s.source]}
            {s.source === 'pcratioarchive' && '（只有总量比，没有成交量）'}
          </li>)}
          <li>最近几周每次打开页面会向 Cboe 现取一遍，与存档同一天时以现取为准。</li>
          <li>Cboe 两份旧表在 2006-11 至 2012-06 重叠 1410 天：总量、股票期权比值平均相差约 0.01；指数期权平均相差约 0.2（旧存档整体更高，统计范围不同）。本页 2006-11 起用较新的那份。</li>
          <li>旧下载表停在 2019-10-04，每日统计页从 2019-10-07 开始，中间没有重叠日可核对；衔接前后各 60 个交易日的中位数，总量 1.03 → 0.94、股票期权 0.67 → 0.58，可能含统计范围差异。</li>
          {history.status === 'ready' && <li>Cboe 没有数据的交易日共 {history.data.missing.length} 天{history.data.missing.length ? `（最近：${history.data.missing.slice(-5).join('、')}）` : ''}，不补值。</li>}
        </ul>
      </MethodNote>
    </>}
  </section>
}
