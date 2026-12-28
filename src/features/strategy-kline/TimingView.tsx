import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { token, useRepaintOnTheme } from '../sky/chartTheme'
import type { IChartApi, ISeriesApi, SeriesType, Time } from 'lightweight-charts'
import { MarkerPrimitive } from './markerPrimitive'
import { MIN_BAR_SPACING, applyRange as applyDays, initialRange, refitOnResize } from './chartRange'
import {
  RANGES, SIDE_LABEL, fmtPrice, isCloseOnly, isNarrowScreen, isRedUpCurrency, markerSpecs, pct, positionAt, rangeStart, readingsAt, retLine, roundTrips, segmentLines,
  signedPct, tradeDay, tradeSpeech, type RangeKey,
} from './model'
import { TradeTable } from './TradeTable'
import type { BarSeries, Day, PositionPoint, StrategyTrack, TradeEvent } from './types'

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
function TimingChart({ track, bars, loadLib = defaultLoadLib, multi, focus, onFocusDone }: {
  track: StrategyTrack; bars: BarSeries; loadLib?: () => Promise<Lib>
  /** 多腿（series 里有多个不同 code）：track.trades / positions 已经是所选腿的；这里带切换、全部腿表格和组合总暴露 */
  multi?: Multi; focus?: TradeEvent | null; onFocusDone?: () => void
}): JSX.Element {
  const [allLegs, setAllLegs] = useState(false)
  const rows = useMemo(() => toRows(bars), [bars])
  const trades = useMemo(() => [...(track.trades ?? [])].sort((a, b) => a.signal.localeCompare(b.signal)), [track.trades])
  const trips = useMemo(() => roundTrips(trades), [trades])
  const redUp = isRedUpCurrency(bars.currency)
  const lastDay = rows.at(-1)?.day ?? ''
  const dayIndex = useMemo(() => new Map(rows.map((r, i) => [r.day, i])), [rows])
  const longHistory = useMemo(() => { const c = rows.map(r => r.close).filter(v => v > 0); return c.length > 1 && Math.max(...c) / Math.min(...c) > 20 }, [rows])
  const narrow = useMemo(isNarrowScreen, [])
  const [range, setRange] = useState<RangeKey>(() => initialRange(rows.map(r => r.day)))
  const [log, setLog] = useState(longHistory)
  const [trip, setTrip] = useState<number | null>(null)
  const [adj, setAdj] = useState<number | null>(null) // 选中的调仓（不属于往返）
  const tableRef = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<Day | null>(null)
  const [failed, setFailed] = useState('')
  const host = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const primRef = useRef<MarkerPrimitive | null>(null)
  const rangeRef = useRef(range), logRef = useRef(log)
  const repaint = useRef<(() => void) | null>(null)
  rangeRef.current = range; logRef.current = log
  const subOverlays = useMemo(() => (track.overlays ?? []).filter(o => o.pane === 'sub'), [track.overlays])

  // 建图：数据变才重建；区间、选中、读数、对数轴都不重建
  useEffect(() => {
    if (!host.current || !rows.length) return
    let chart: IChartApi | null = null
    let live = true
    let stopResize = (): void => undefined
    loadLib().then(lib => {
      if (!live || !host.current) return
      // 颜色都写成函数：换昼夜时按登记顺序重新读一次
      const rise = (): string => token(redUp ? '--up' : '--down'), fall = (): string => token(redUp ? '--down' : '--up')
      const accent = (): string => token('--accent'), ink = (): string => token('--text-primary')
      const look = () => ({
        layout: { background: { type: lib.ColorType.Solid, color: token('--bg-card') }, textColor: token('--text-secondary'), panes: { separatorColor: token('--border-subtle') } },
        rightPriceScale: { borderColor: token('--border-subtle') },
        timeScale: { borderColor: token('--border-subtle') },
        grid: { vertLines: { color: token('--border-subtle') }, horzLines: { color: token('--border-subtle') } },
      })
      const repaints: Array<() => void> = []
      chart = lib.createChart(host.current, {
        autoSize: true,
        layout: { ...look().layout, attributionLogo: true, fontSize: 11 },
        grid: look().grid,
        localization: { locale: 'zh-CN', dateFormat: 'yyyy-MM-dd' },
        rightPriceScale: { ...look().rightPriceScale, scaleMargins: { top: 0.08, bottom: 0.12 }, mode: logRef.current ? 1 : 0 },
        timeScale: { ...look().timeScale, rightOffset: 4, minBarSpacing: MIN_BAR_SPACING },
        handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
        handleScale: { mouseWheel: false, pinch: true, axisPressedMouseMove: true, axisDoubleClickReset: true },
      })
      const created = chart
      repaints.push(() => created.applyOptions(look()))
      chartRef.current = chart
      let price: ISeriesApi<SeriesType, Time>
      if (isCloseOnly(bars)) {
        const line = chart.addSeries(lib.LineSeries, { color: ink(), lineWidth: 1, priceLineVisible: false, priceFormat: PRICE_FORMAT })
        repaints.push(() => line.applyOptions({ color: ink() }))
        price = line as ISeriesApi<SeriesType, Time>
        price.setData(rows.map(r => ({ time: r.day as Time, value: r.close })))
      } else {
        const colors = () => ({ upColor: rise(), downColor: fall(), wickUpColor: rise(), wickDownColor: fall() })
        const candles = chart.addSeries(lib.CandlestickSeries, { ...colors(), borderVisible: false, priceLineVisible: false, priceFormat: PRICE_FORMAT })
        repaints.push(() => candles.applyOptions(colors()))
        price = candles as ISeriesApi<SeriesType, Time>
        price.setData(rows.map(r => ({ time: r.day as Time, open: r.open, high: r.high, low: r.low, close: r.close })))
      }
      // 持仓带：满高淡色柱（独立价格轴，不影响价格范围）
      const band = chart.addSeries(lib.HistogramSeries, {
        priceScaleId: 'hold', priceLineVisible: false, lastValueVisible: false, base: 0,
        autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 1 } }),
      })
      chart.priceScale('hold').applyOptions({ scaleMargins: { top: 0, bottom: 0 }, visible: false })
      const paintBand = (): void => band.setData(rows.map(r => {
        const w = positionAt(track.positions, r.day) ?? 0
        return w > 0 ? { time: r.day as Time, value: 1, color: `${accent()}33` } : { time: r.day as Time }
      }))
      paintBand()
      repaints.push(paintBand)
      for (const o of track.overlays ?? []) {
        if (o.pane !== 'main') continue
        const s = chart.addSeries(lib.LineSeries, { color: accent(), lineWidth: 2, priceLineVisible: false, lastValueVisible: false, lineType: o.type === 'step' ? lib.LineType.WithSteps : lib.LineType.Simple })
        repaints.push(() => s.applyOptions({ color: accent() }))
        s.setData(o.points.map(p => ({ time: p[0] as Time, value: p[1] })))
      }
      // 副图 1：仓位阶梯（0–100%）
      if (track.positions?.length) {
        const pos = chart.addSeries(lib.LineSeries, {
          color: accent(), lineWidth: 2, lineType: lib.LineType.WithSteps, priceLineVisible: false, lastValueVisible: true,
          priceFormat: { type: 'custom', formatter: (v: number) => `${Math.round(v * 100)}%`, minMove: 0.01 },
          autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 1 } }),
        }, 1)
        repaints.push(() => pos.applyOptions({ color: accent() }))
        pos.setData(rows.map(r => ({ time: r.day as Time, value: positionAt(track.positions, r.day) ?? 0 })))
        // 多腿：再叠一条组合总暴露（含红利低波等其他部分，每天漂移），虚线
        if (multi?.total?.length) {
          const tot = chart.addSeries(lib.LineSeries, {
            color: token('--up-ink'), lineWidth: 2, lineStyle: 2, priceLineVisible: false, lastValueVisible: true,
            priceFormat: { type: 'custom', formatter: (v: number) => `${Math.round(v * 100)}%`, minMove: 0.01 },
          }, 1)
          repaints.push(() => tot.applyOptions({ color: token('--up-ink') }))
          tot.setData(multi.total.filter(p => dayIndex.has(p[0])).map(p => ({ time: p[0] as Time, value: p[1] })))
        }
      }
      // 副图 2：指标（多条线分色、分线型、分粗细，图例见图上方）
      subOverlays.forEach((o, n) => {
        const st = SUB_STYLE[Math.min(n, SUB_STYLE.length - 1)]
        const s = chart!.addSeries(lib.LineSeries, {
          color: token(st.token), lineWidth: st.width, lineStyle: st.dashed ? 2 : 0, priceLineVisible: false, lastValueVisible: false,
          ...(/share|weight/.test(o.id) ? { priceFormat: { type: 'custom' as const, formatter: (v: number) => `${Math.round(v * 100)}%`, minMove: 0.01 } } : {}),
          lineType: o.type === 'step' ? lib.LineType.WithSteps : lib.LineType.Simple,
        }, track.positions?.length ? 2 : 1)
        repaints.push(() => s.applyOptions({ color: token(st.token) }))
        s.setData(o.points.map(p => ({ time: p[0] as Time, value: p[1] })))
      })
      try { chart.panes().forEach((p, i) => p.setStretchFactor(i === 0 ? 3 : 1)) } catch { /* 副图高度用默认 */ }
      const markerColors = () => ({ buy: rise(), sell: fall(), neutral: accent(), ink: ink(), line: token('--text-tertiary') })
      const prim = new MarkerPrimitive(
        markerSpecs(trades, d => { const i = dayIndex.get(d); return i == null ? null : rows[i] }),
        segmentLines(track.segments),
        markerColors(),
      )
      repaints.push(() => prim.setColors(markerColors()))
      repaint.current = () => repaints.forEach(fn => fn())
      price.attachPrimitive(prim)
      primRef.current = prim
      chart.subscribeCrosshairMove(p => { setHover(typeof p.time === 'string' ? p.time : null) })
      applyRange(chart, rows, rangeRef.current)
      stopResize = refitOnResize(host.current, () => { if (chart) applyRange(chart, rows, rangeRef.current) })
    }).catch(() => { if (live) setFailed('图表暂时无法绘制，可刷新重试；下方表格数据不受影响。') })
    return () => { live = false; stopResize(); repaint.current = null; primRef.current = null; if (chartRef.current === chart) chartRef.current = null; chart?.remove() }
  // 只在数据变时重建
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, track, bars, redUp, loadLib, multi?.total])

  useRepaintOnTheme(repaint)
  useEffect(() => { if (chartRef.current) applyRange(chartRef.current, rows, range) }, [range, rows])
  useEffect(() => { chartRef.current?.priceScale('right').applyOptions({ mode: log ? 1 : 0 }) }, [log])
  const sel = useMemo(() => (trip != null ? trips[trip] ?? null : adj != null ? { open: adj, close: null as number | null } : null), [trip, adj, trips])
  useEffect(() => { primRef.current?.setSelected(sel ? [sel.open, ...(sel.close != null ? [sel.close] : [])] : []) }, [sel])

  /** 选中一笔往返：放大到买入到卖出（持有中则到最新）前后各留一点 */
  const select = useCallback((n: number): void => {
    if (n < 0 || n >= trips.length) return
    setTrip(n); setAdj(null)
    const t = trips[n]
    const i0 = dayIndex.get(tradeDay(trades[t.open])), i1 = dayIndex.get(tradeDay(trades[t.close ?? t.open])) ?? i0
    const chart = chartRef.current
    if (chart && i0 != null && i1 != null) {
      const span = i1 - i0, pad = Math.max(20, Math.min(span * 0.15, 200))
      chart.timeScale().setVisibleLogicalRange(span > 1500 ? { from: i0 - 40, to: i0 + 120 } : { from: i0 - pad, to: i1 + pad })
    }
  }, [trips, trades, dayIndex])
  /** 选中一笔调仓（底仓比例变化）：不进往返步进，只放大到那一天前后并写说明 */
  const selectAdjust = (i: number): void => {
    setTrip(null); setAdj(i)
    const k = dayIndex.get(tradeDay(trades[i])), chart = chartRef.current
    if (chart && k != null) chart.timeScale().setVisibleLogicalRange({ from: k - 60, to: k + 60 })
  }
  const selectTrade = (i: number): void => {
    if (trades[i]?.side === 'adjust') { selectAdjust(i); return }
    const n = trips.findIndex(t => t.open === i || t.close === i); if (n >= 0) select(n)
  }
  // 从「全部腿」表格点了别的腿的成交：切腿后，在新腿的往返里把它选上
  useEffect(() => {
    if (!focus) return
    const i = trades.indexOf(focus)
    if (i >= 0) { selectTrade(i); onFocusDone?.() }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, trades])
  // 换腿清掉上一腿的选中
  useEffect(() => { if (!focus) { setTrip(null); setAdj(null) } }, [multi?.leg]) // eslint-disable-line react-hooks/exhaustive-deps
  const step = (d: -1 | 1): void => select(trip == null ? (d > 0 ? 0 : trips.length - 1) : trip + d)
  const closedTrips = useMemo(() => trips.filter(t => t.close != null), [trips])
  const wins = closedTrips.filter(t => (trades[t.close!].ret ?? 0) > 0).length
  const beats = closedTrips.filter(t => { const c = trades[t.close!]; return c.ret != null && c.benchRet != null && c.ret > c.benchRet }).length
  const idleLeg = !!multi && trades.length === 0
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
  const dot = (t: string): string => `${t.replace(/[。.]+$/, '')}。`
  const speech = !lead ? '还没有选中任何一笔往返；读数条显示最新一根 K 线。'
    : closeT && openT
      ? `${dot(tradeSpeech(closeT, weightOf(closeT)))}这一往返：${tradeDay(openT)} 买入 → ${tradeDay(closeT)} 卖出，${retLine(closeT)}。${reading(closeT)}`
      : `${dot(tradeSpeech(lead, weightOf(lead)))}${lead.side === 'buy' ? '持有中，还没有卖出，收益要等卖出笔。' : lead.side === 'adjust' ? '这是调仓（底仓比例变化），不是买卖，不单独计收益。' : dot(retLine(lead))}${reading(lead)}`

  return (
    <div className="skl-timing" onKeyDown={onKey} data-testid="kline-timing">
      {multi ? (
        <div className="skl-toolbar__group skl-legs" role="group" aria-label="选择标的（腿）" data-testid="kline-legs">
          {multi.codes.map(c => <button key={c.code} type="button" aria-pressed={c.code === multi.leg} onClick={() => multi.onLeg(c.code)}>{c.name.includes(c.code) ? c.name : `${c.name}（${c.code}）`}</button>)}
        </div>
      ) : null}
      <div className="skl-toolbar">
        <div role="group" aria-label="区间" className="skl-toolbar__group skl-toolbar__group--ranges">
          {RANGES.map(r => <button key={r.key} type="button" aria-pressed={range === r.key} onClick={() => setRange(r.key)}>{r.label}</button>)}
          <button type="button" aria-pressed={log} onClick={() => setLog(v => !v)}>对数轴</button>
        </div>
        <div role="group" aria-label="逐笔浏览" className="skl-toolbar__group">
          <button type="button" onClick={() => { tableRef.current?.scrollIntoView?.({ block: 'start' }); tableRef.current?.focus() }}>跳到逐笔表</button>
          <button type="button" onClick={() => step(-1)} disabled={!trips.length || trip === 0}>上一笔</button>
          <button type="button" onClick={() => step(1)} disabled={!trips.length || trip === trips.length - 1}>下一笔</button>
        </div>
      </div>
      {closedTrips.length ? <p className="skl-bar" data-testid="kline-trip-summary">已平往返 {closedTrips.length} 笔：赚钱 {wins} 笔{closedTrips.some(t => trades[t.close!].benchRet != null) ? `、跑赢一直持有 ${beats} 笔` : '（这条没有给出一直持有的对照收益）'}{trips.length > closedTrips.length ? `；另有 ${trips.length - closedTrips.length} 笔持有中或待成交` : ''}{trades.some(t => t.side === 'adjust') ? `；调仓 ${trades.filter(t => t.side === 'adjust').length} 次不计入往返` : ''}。</p> : null}
      {idleLeg ? <p className="skl-banner" role="status" data-testid="kline-idle-leg">这条腿没有买卖：它是不择时的底仓，一直持有，所以没有往返、也不是空仓；占组合的比例见副图。</p> : null}
      <details className="skl-legend-fold" open={!narrow}>
        <summary>图例</summary>
        <ul className="skl-legend" aria-label="图例">
          <li><i className="skl-key skl-key--band" />持仓带（仓位 &gt; 0）</li>
          <li><i className="skl-key skl-key--signal" />空心圆 = 信号可知日（收盘后）</li>
          <li><i className="skl-key skl-key--exec" />实心三角 = 模拟成交日</li>
          <li>买在 K 线下方、卖在上方</li>
          {trades.some(t => t.side === 'adjust') ? <li><i className="skl-key skl-key--adj" />空心三角 = 调仓（底仓比例变化）：尖朝上加仓、朝下减仓，不算买卖往返</li> : null}
          {multi ? <li><i className="skl-key skl-key--sub0" />该腿目标仓位（买入 = 1、卖出 = 0，副图实线）</li> : null}
          {multi?.total?.length ? <li><i className="skl-key skl-key--sub1" />组合总暴露（含其他部分，虚线）</li> : null}
          {subOverlays.map((o, n) => { const st = SUB_STYLE[Math.min(n, SUB_STYLE.length - 1)]; return <li key={o.id}><i className={`skl-key skl-key--line skl-key--sub${Math.min(n, SUB_STYLE.length - 1)}`} />{o.label}（副图，{st.dashed ? '虚线' : '实线'}）</li> })}
          {lines.map(l => <li key={l.kind + l.day}><i className="skl-key skl-key--seg" />虚线 = {l.label} {l.day}</li>)}
          <li className="skl-legend__note">{redUp ? '红涨绿跌' : '绿涨红跌'}{isCloseOnly(bars) ? ' · 该标的缺高低价，退为收盘线，未伪造 K 线' : ''}</li>
        </ul>
      </details>
      <div className="skl-readout" data-testid="kline-readout">
        <b>{readRow?.day ?? readDay}</b>
        {isCloseOnly(bars) ? <span>收 {fmtPrice(readRow?.close)}</span> : <><span>开 {fmtPrice(readRow?.open)}</span><span>高 {fmtPrice(readRow?.high)}</span><span>低 {fmtPrice(readRow?.low)}</span><span>收 {fmtPrice(readRow?.close)}</span></>}
        <span>{multi ? '该腿' : ''}仓位 {idleLeg ? '一直持有（不择时）' : readPos == null ? '—' : pct(readPos, 0)}</span>{multi?.total?.length ? <span>组合总暴露 {pct(positionAt(multi.total, readRow?.day ?? readDay), 0)}</span> : null}
        <span className="skl-readout__hint">{hover ? '光标所在日' : lead ? '所选往返的结束日' : '最新一根 K 线'}</span>
      </div>
      {failed ? <p role="alert" className="skl-note">{failed}</p> : (
        <div
          ref={host} className="skl-canvas" role="img" tabIndex={0} data-testid="kline-canvas"
          aria-label={`${bars.name}日线与买卖点：区间${range === 'all' ? '全部' : `自 ${start} 起`}，共 ${trips.length} 个往返，当前${idleLeg ? '一直持有' : holding ? '持有' : '空仓'}。左右方向键切换上一笔、下一笔`}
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
              <li>{closeT ? `这一往返${closeT.ret == null ? '没有给出收益' : `：${signedPct(closeT.ret)}${closeT.benchRet == null ? '' : `，同期一直持有 ${signedPct(closeT.benchRet)}`}`}` : openT.side === 'buy' ? '持有中，收益在对应的卖出笔上显示' : (openT.side === 'adjust' ? '调仓（底仓比例变化）不是买卖，不单独计收益' : retLine(openT))}</li>
              {readingsAt(subOverlays, openT.signal) ? <li>买入信号日读数：{readingsAt(subOverlays, openT.signal)}</li> : null}
            </ul>
          </>
        ) : <p>用「上一笔 / 下一笔」或点下表中的日期选一个往返，这里写明当时的信号读数；图会放大到那一段。</p>}
      </section>
      <div ref={tableRef} tabIndex={-1} id="kline-trade-table" className="skl-anchor">
      {multi ? (
        <div role="group" aria-label="逐笔表按腿筛选" className="skl-toolbar__group">
          <button type="button" aria-pressed={!allLegs} onClick={() => setAllLegs(false)}>只看 {multi.codes.find(c => c.code === multi.leg)?.name ?? multi.leg}</button>
          <button type="button" aria-pressed={allLegs} onClick={() => setAllLegs(true)}>全部腿</button>
        </div>
      ) : null}
      {multi && allLegs ? (
        <TradeTable trades={multi.allTrades} showCode legMode
          selected={sel ? [sel.open, ...(sel.close != null ? [sel.close] : [])].map(i => multi.allTrades.indexOf(trades[i])) : []}
          onSelect={i => { const t = multi.allTrades[i]; const c = t.legs?.[0]?.code; if (c && c !== multi.leg) multi.onFocus(t, c); else { const j = trades.indexOf(t); if (j >= 0) selectTrade(j) } }} />
      ) : (
        <TradeTable trades={trades} positions={track.positions} legMode={!!multi} selected={sel ? [sel.open, ...(sel.close != null ? [sel.close] : [])] : []} onSelect={selectTrade} />
      )}
      </div>
    </div>
  )
}

function applyRange(chart: IChartApi, rows: Row[], key: RangeKey): void { applyDays(chart, rows.map(r => r.day), key) }

export interface Multi {
  codes: Array<{ code: string; name: string }>
  leg: string
  onLeg: (code: string) => void
  /** 全部腿的成交（按信号日排序），「全部腿」表格用 */
  allTrades: TradeEvent[]
  /** 组合总暴露（track.positions 原值，每天漂移） */
  total?: PositionPoint[]
  /** 在「全部腿」表里点了别的腿的成交：换腿并把它选上 */
  onFocus: (t: TradeEvent, code: string) => void
}

const legOf = (t: TradeEvent): string | undefined => t.legs?.[0]?.code

/** 某一腿的仓位阶梯（1 / 0）：该腿已成交的成交日 → 成交后该腿权重 */
export function legPositions(trades: TradeEvent[]): PositionPoint[] {
  return trades.filter(t => t.status === 'filled' && t.exec && t.legs?.length).map(t => [t.exec as Day, t.legs![0].weight] as PositionPoint).sort((a, b) => a[0].localeCompare(b[0]))
}

/** 多腿（series 里有多个不同 code，如 L-152 的四只 ETF 子账户）：切换标的，主图只画所选腿的行情，
 *  标记与往返只取这一腿的成交（legs[0].code === 所选 code）；单标的原样走 TimingChart。 */
export default function TimingView({ track, bars, legBars, loadLib }: {
  track: StrategyTrack; bars: BarSeries; legBars?: BarSeries[]; loadLib?: () => Promise<Lib>
}): JSX.Element {
  const codes = useMemo(() => {
    const seen = new Map<string, string>()
    for (const s of track.series) if (s.role === 'traded' && !seen.has(s.code)) seen.set(s.code, s.name)
    return [...seen].map(([code, name]) => ({ code, name }))
  }, [track.series])
  const [leg, setLeg] = useState(codes[0]?.code ?? bars.code)
  const [focus, setFocus] = useState<TradeEvent | null>(null)
  const allTrades = useMemo(() => [...(track.trades ?? [])].sort((a, b) => a.signal.localeCompare(b.signal)), [track.trades])
  // 腿切换只用于「每笔成交只涉及一只标的、各腿有独立买卖」的组合（L-152）；每笔带两腿权重的（L-110：底仓 + 影子择时）走单主图
  const isMulti = codes.length > 1 && allTrades.length > 0 && allTrades.every(t => t.legs?.length === 1)
  const byCode = useMemo(() => new Map([bars, ...(legBars ?? [])].map(b => [b.code, b])), [bars, legBars])
  const legTrack = useMemo<StrategyTrack>(() => {
    if (!isMulti) return track
    const mine = allTrades.filter(t => legOf(t) === leg)
    return { ...track, trades: mine, positions: legPositions(mine) }
  }, [isMulti, track, allTrades, leg])
  const multi = useMemo<Multi | undefined>(() => isMulti ? {
    codes, leg, onLeg: setLeg, allTrades, total: track.positions,
    onFocus: (t, code) => { setLeg(code); setFocus(t) },
  } : undefined, [isMulti, codes, leg, allTrades, track.positions])
  const shown = isMulti ? byCode.get(leg) : bars
  if (!shown) return <p className="skl-note" role="status" data-testid="kline-leg-loading">正在加载 {leg} 的行情…</p>
  return <TimingChart track={legTrack} bars={shown} loadLib={loadLib} multi={multi} focus={focus} onFocusDone={() => setFocus(null)} />
}
