import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { token } from '../company-chart/lwTheme'
import type { IChartApi, ISeriesApi, SeriesType, Time } from 'lightweight-charts'
import { MarkerPrimitive } from './markerPrimitive'
import {
  RANGES, SIDE_LABEL, fmtPrice, isCloseOnly, isNarrowScreen, isRedUpCurrency, markerSpecs, pct, positionAt, rangeStart, readingsAt, retLine, roundTrips, segmentLines,
  signedPct, tradeDay, tradeSpeech, type RangeKey,
} from './model'
import { TradeTable } from './TradeTable'
import type { BarSeries, Day, StrategyTrack } from './types'

// 价格轴格式只给价格系列：图表级 localization.priceFormatter 会盖掉仓位副图的百分比格式
const PRICE_FORMAT = { type: 'custom' as const, minMove: 0.0001, formatter: (p: number) => p.toLocaleString('zh-CN', { maximumFractionDigits: p >= 100 ? 0 : p >= 1 ? 2 : 4 }) }

type Lib = typeof import('lightweight-charts')
const defaultLoadLib = (): Promise<Lib> => import('lightweight-charts')

interface Row { day: Day; open: number; high: number; low: number; close: number; volume?: number }
function toRows(bars: BarSeries): Row[] {
  if (bars.shape === 'close') return (bars.bars as Array<[Day, number]>).map(b => ({ day: b[0], open: b[1], high: b[1], low: b[1], close: b[1] }))
  return (bars.bars as Array<[Day, number, number, number, number, number?]>).map(b => ({ day: b[0], open: b[1], high: b[2], low: b[3], close: b[4], volume: b[5] }))
}

/** 副图多条线的区分：颜色 + 线型 + 粗细（图例同样用这套） */
const SUB_STYLE = [
  { token: '--accent', dashed: false, width: 2 },
  { token: '--up-ink', dashed: true, width: 2 },
  { token: '--text-tertiary', dashed: false, width: 1 },
] as const

/** 择时买卖图：日 K（缺高低价退收盘线）+ 持仓带 + 信号空心/成交实心 + 仓位阶梯副图 + overlays。导航按往返笔。 */
export default function TimingView({ track, bars, loadLib = defaultLoadLib }: {
  track: StrategyTrack; bars: BarSeries; loadLib?: () => Promise<Lib>
}): JSX.Element {
  const rows = useMemo(() => toRows(bars), [bars])
  const trades = useMemo(() => [...(track.trades ?? [])].sort((a, b) => a.signal.localeCompare(b.signal)), [track.trades])
  const trips = useMemo(() => roundTrips(trades), [trades])
  const redUp = isRedUpCurrency(bars.currency)
  const lastDay = rows.at(-1)?.day ?? ''
  const dayIndex = useMemo(() => new Map(rows.map((r, i) => [r.day, i])), [rows])
  const longHistory = useMemo(() => { const c = rows.map(r => r.close).filter(v => v > 0); return c.length > 1 && Math.max(...c) / Math.min(...c) > 20 }, [rows])
  const narrow = useMemo(isNarrowScreen, [])
  const [range, setRange] = useState<RangeKey>('3y')
  const [log, setLog] = useState(longHistory)
  const [trip, setTrip] = useState<number | null>(null)
  const [hover, setHover] = useState<Day | null>(null)
  const [failed, setFailed] = useState('')
  const host = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const primRef = useRef<MarkerPrimitive | null>(null)
  const rangeRef = useRef(range), logRef = useRef(log)
  rangeRef.current = range; logRef.current = log
  const subOverlays = useMemo(() => (track.overlays ?? []).filter(o => o.pane === 'sub'), [track.overlays])

  // 建图：数据变才重建；区间、选中、读数、对数轴都不重建
  useEffect(() => {
    if (!host.current || !rows.length) return
    let chart: IChartApi | null = null
    let live = true
    loadLib().then(lib => {
      if (!live || !host.current) return
      const upToken = token('--up'), downToken = token('--down')
      const rise = redUp ? upToken : downToken, fall = redUp ? downToken : upToken
      const accent = token('--accent'), ink = token('--text-primary'), grid = token('--border-subtle')
      chart = lib.createChart(host.current, {
        autoSize: true,
        layout: { background: { type: lib.ColorType.Solid, color: token('--bg-card') }, textColor: token('--text-secondary'), attributionLogo: true, fontSize: 11 },
        grid: { vertLines: { color: grid }, horzLines: { color: grid } },
        localization: { locale: 'zh-CN', dateFormat: 'yyyy-MM-dd' },
        rightPriceScale: { scaleMargins: { top: 0.08, bottom: 0.12 }, mode: logRef.current ? 1 : 0 },
        timeScale: { rightOffset: 4 },
        handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
        handleScale: { mouseWheel: false, pinch: true, axisPressedMouseMove: true, axisDoubleClickReset: true },
      })
      chartRef.current = chart
      let price: ISeriesApi<SeriesType, Time>
      if (isCloseOnly(bars)) {
        price = chart.addSeries(lib.LineSeries, { color: ink, lineWidth: 1, priceLineVisible: false, priceFormat: PRICE_FORMAT }) as ISeriesApi<SeriesType, Time>
        price.setData(rows.map(r => ({ time: r.day as Time, value: r.close })))
      } else {
        price = chart.addSeries(lib.CandlestickSeries, { upColor: rise, downColor: fall, wickUpColor: rise, wickDownColor: fall, borderVisible: false, priceLineVisible: false, priceFormat: PRICE_FORMAT }) as ISeriesApi<SeriesType, Time>
        price.setData(rows.map(r => ({ time: r.day as Time, open: r.open, high: r.high, low: r.low, close: r.close })))
      }
      // 持仓带：满高淡色柱（独立价格轴，不影响价格范围）
      const band = chart.addSeries(lib.HistogramSeries, {
        priceScaleId: 'hold', priceLineVisible: false, lastValueVisible: false, base: 0,
        autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 1 } }),
      })
      chart.priceScale('hold').applyOptions({ scaleMargins: { top: 0, bottom: 0 }, visible: false })
      band.setData(rows.map(r => {
        const w = positionAt(track.positions, r.day) ?? 0
        return w > 0 ? { time: r.day as Time, value: 1, color: `${accent}33` } : { time: r.day as Time }
      }))
      for (const o of track.overlays ?? []) {
        if (o.pane !== 'main') continue
        const s = chart.addSeries(lib.LineSeries, { color: accent, lineWidth: 2, priceLineVisible: false, lastValueVisible: false, lineType: o.type === 'step' ? lib.LineType.WithSteps : lib.LineType.Simple })
        s.setData(o.points.map(p => ({ time: p[0] as Time, value: p[1] })))
      }
      // 副图 1：仓位阶梯（0–100%）
      if (track.positions?.length) {
        const pos = chart.addSeries(lib.LineSeries, {
          color: accent, lineWidth: 2, lineType: lib.LineType.WithSteps, priceLineVisible: false, lastValueVisible: true,
          priceFormat: { type: 'custom', formatter: (v: number) => `${Math.round(v * 100)}%`, minMove: 0.01 },
          autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 1 } }),
        }, 1)
        pos.setData(rows.map(r => ({ time: r.day as Time, value: positionAt(track.positions, r.day) ?? 0 })))
      }
      // 副图 2：指标（多条线分色、分线型、分粗细，图例见图上方）
      subOverlays.forEach((o, n) => {
        const st = SUB_STYLE[Math.min(n, SUB_STYLE.length - 1)]
        const s = chart!.addSeries(lib.LineSeries, {
          color: token(st.token), lineWidth: st.width, lineStyle: st.dashed ? 2 : 0, priceLineVisible: false, lastValueVisible: false,
          lineType: o.type === 'step' ? lib.LineType.WithSteps : lib.LineType.Simple,
        }, track.positions?.length ? 2 : 1)
        s.setData(o.points.map(p => ({ time: p[0] as Time, value: p[1] })))
      })
      try { chart.panes().forEach((p, i) => p.setStretchFactor(i === 0 ? 3 : 1)) } catch { /* 副图高度用默认 */ }
      const prim = new MarkerPrimitive(
        markerSpecs(trades, d => { const i = dayIndex.get(d); return i == null ? null : rows[i] }),
        segmentLines(track.segments),
        { buy: rise, sell: fall, neutral: accent, ink, line: token('--text-tertiary') },
      )
      price.attachPrimitive(prim)
      primRef.current = prim
      chart.subscribeCrosshairMove(p => { setHover(typeof p.time === 'string' ? p.time : null) })
      applyRange(chart, rows, rangeRef.current)
    }).catch(() => { if (live) setFailed('图表暂时无法绘制，可刷新重试；下方表格数据不受影响。') })
    return () => { live = false; primRef.current = null; if (chartRef.current === chart) chartRef.current = null; chart?.remove() }
  // 只在数据变时重建
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, track, bars, redUp, loadLib])

  useEffect(() => { if (chartRef.current) applyRange(chartRef.current, rows, range) }, [range, rows])
  useEffect(() => { chartRef.current?.priceScale('right').applyOptions({ mode: log ? 1 : 0 }) }, [log])
  const sel = trip == null ? null : trips[trip] ?? null
  useEffect(() => { primRef.current?.setSelected(sel ? [sel.open, ...(sel.close != null ? [sel.close] : [])] : []) }, [sel])

  /** 选中一笔往返：放大到买入到卖出（持有中则到最新）前后各留一点 */
  const select = useCallback((n: number): void => {
    if (n < 0 || n >= trips.length) return
    setTrip(n)
    const t = trips[n]
    const i0 = dayIndex.get(tradeDay(trades[t.open])), i1 = dayIndex.get(tradeDay(trades[t.close ?? t.open])) ?? i0
    const chart = chartRef.current
    if (chart && i0 != null && i1 != null) {
      const span = i1 - i0, pad = Math.max(20, Math.min(span * 0.15, 200))
      chart.timeScale().setVisibleLogicalRange(span > 1500 ? { from: i0 - 40, to: i0 + 120 } : { from: i0 - pad, to: i1 + pad })
    }
  }, [trips, trades, dayIndex])
  const selectTrade = (i: number): void => { const n = trips.findIndex(t => t.open === i || t.close === i); if (n >= 0) select(n) }
  const step = (d: -1 | 1): void => select(trip == null ? (d > 0 ? 0 : trips.length - 1) : trip + d)
  const onKey = (e: React.KeyboardEvent): void => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1) } else if (e.key === 'ArrowRight') { e.preventDefault(); step(1) }
  }

  const openT = sel ? trades[sel.open] : null, closeT = sel && sel.close != null ? trades[sel.close] : null
  const lead = closeT ?? openT
  const readDay = hover ?? (lead ? tradeDay(lead) : lastDay)
  const readRow = rows[dayIndex.get(readDay) ?? rows.length - 1]
  const readPos = positionAt(track.positions, readRow?.day ?? readDay)
  const weightOf = (t: typeof lead): number | null => (t?.exec ? positionAt(track.positions, t.exec) : null)
  const holding = (positionAt(track.positions, lastDay) ?? 0) > 0
  const lines = segmentLines(track.segments)
  const start = rangeStart(lastDay, range)
  const reading = (t: NonNullable<typeof lead>): string => { const r = readingsAt(subOverlays, t.signal); return r ? `信号日读数：${r}` : '' }
  const speech = !lead ? '还没有选中任何一笔往返；读数条显示最新一根 K 线。'
    : closeT && openT
      ? `${tradeSpeech(closeT, weightOf(closeT))}。这一往返：${tradeDay(openT)} 买入 → ${tradeDay(closeT)} 卖出，${retLine(closeT)}。${reading(closeT)}`
      : `${tradeSpeech(lead, weightOf(lead))}。${lead.side === 'buy' ? '持有中，还没有卖出，收益要等卖出笔。' : retLine(lead)}${reading(lead)}`

  return (
    <div className="skl-timing" onKeyDown={onKey} data-testid="kline-timing">
      <div className="skl-toolbar">
        <div role="group" aria-label="区间" className="skl-toolbar__group skl-toolbar__group--ranges">
          {RANGES.map(r => <button key={r.key} type="button" aria-pressed={range === r.key} onClick={() => setRange(r.key)}>{r.label}</button>)}
          <button type="button" aria-pressed={log} onClick={() => setLog(v => !v)}>对数轴</button>
        </div>
        <div role="group" aria-label="逐笔浏览" className="skl-toolbar__group">
          <button type="button" onClick={() => step(-1)} disabled={!trips.length || trip === 0}>上一笔</button>
          <button type="button" onClick={() => step(1)} disabled={!trips.length || trip === trips.length - 1}>下一笔</button>
        </div>
      </div>
      <details className="skl-legend-fold" open={!narrow}>
        <summary>图例</summary>
        <ul className="skl-legend" aria-label="图例">
          <li><i className="skl-key skl-key--band" />持仓带（仓位 &gt; 0）</li>
          <li><i className="skl-key skl-key--signal" />空心圆 = 信号可知日（收盘后）</li>
          <li><i className="skl-key skl-key--exec" />实心三角 = 模拟成交日</li>
          <li>买在 K 线下方、卖在上方</li>
          {subOverlays.map((o, n) => { const st = SUB_STYLE[Math.min(n, SUB_STYLE.length - 1)]; return <li key={o.id}><i className={`skl-key skl-key--line skl-key--sub${Math.min(n, SUB_STYLE.length - 1)}`} />{o.label}（副图，{st.dashed ? '虚线' : '实线'}）</li> })}
          {lines.map(l => <li key={l.kind + l.day}><i className="skl-key skl-key--seg" />虚线 = {l.label} {l.day}</li>)}
          <li className="skl-legend__note">{redUp ? '红涨绿跌' : '绿涨红跌'}{isCloseOnly(bars) ? ' · 该标的缺高低价，退为收盘线，未伪造 K 线' : ''}</li>
        </ul>
      </details>
      <div className="skl-readout" data-testid="kline-readout">
        <b>{readRow?.day ?? readDay}</b>
        {isCloseOnly(bars) ? <span>收 {fmtPrice(readRow?.close)}</span> : <><span>开 {fmtPrice(readRow?.open)}</span><span>高 {fmtPrice(readRow?.high)}</span><span>低 {fmtPrice(readRow?.low)}</span><span>收 {fmtPrice(readRow?.close)}</span></>}
        <span>仓位 {readPos == null ? '—' : pct(readPos, 0)}</span>
        <span className="skl-readout__hint">{hover ? '光标所在日' : lead ? '所选往返的结束日' : '最新一根 K 线'}</span>
      </div>
      {failed ? <p role="alert" className="skl-note">{failed}</p> : (
        <div
          ref={host} className="skl-canvas" role="img" tabIndex={0} data-testid="kline-canvas"
          aria-label={`${bars.name}日线与买卖点：区间${range === 'all' ? '全部' : `自 ${start} 起`}，共 ${trips.length} 个往返，当前${holding ? '持有' : '空仓'}。左右方向键切换上一笔、下一笔`}
        />
      )}
      <p className="skl-live" role="status" aria-live="polite" data-testid="kline-live">{speech}</p>
      <section className="skl-why" aria-label="为什么在这里买卖" data-testid="kline-why">
        <h4>{lead ? `为什么在这里${closeT ? '买入、又在那里卖出' : SIDE_LABEL[lead.side]}` : '为什么在这里买卖'}</h4>
        {openT ? (
          <>
            <p><b>{SIDE_LABEL[openT.side]}（{tradeDay(openT)}）：</b>{openT.reason}</p>
            {closeT ? <p><b>{SIDE_LABEL[closeT.side]}（{tradeDay(closeT)}）：</b>{closeT.reason}</p> : null}
            <ul>
              <li>信号可知：{openT.signal}（收盘后）；{openT.exec ? `模拟成交：${openT.exec}${openT.price != null ? `，价 ${fmtPrice(openT.price)}` : ''}` : '尚未成交'}{openT.effective ? `；新仓从 ${openT.effective} 起承担收益` : ''}</li>
              <li>{closeT ? `这一往返${closeT.ret == null ? '没有给出收益' : `：${signedPct(closeT.ret)}${closeT.benchRet == null ? '' : `，同期一直持有 ${signedPct(closeT.benchRet)}`}`}` : openT.side === 'buy' ? '持有中，收益在对应的卖出笔上显示' : retLine(openT)}</li>
              {readingsAt(subOverlays, openT.signal) ? <li>买入信号日读数：{readingsAt(subOverlays, openT.signal)}</li> : null}
            </ul>
          </>
        ) : <p>用「上一笔 / 下一笔」或点下表中的日期选一个往返，这里写明当时的信号读数；图会放大到那一段。</p>}
      </section>
      <TradeTable trades={trades} positions={track.positions} selected={sel ? [sel.open, ...(sel.close != null ? [sel.close] : [])] : []} onSelect={selectTrade} />
    </div>
  )
}

function applyRange(chart: IChartApi, rows: Row[], key: RangeKey): void {
  const ts = chart.timeScale()
  const last = rows.at(-1)?.day
  const start = last ? rangeStart(last, key) : null
  if (!last || !start || start <= rows[0].day) { ts.fitContent(); return }
  ts.setVisibleRange({ from: start as Time, to: last as Time })
}
