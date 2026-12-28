import React, { useEffect, useMemo, useRef, useState } from 'react'
import { token, useRepaintOnTheme } from '../sky/chartTheme'
import type { IChartApi, ISeriesApi, SeriesType, Time } from 'lightweight-charts'
import { MarkerPrimitive } from './markerPrimitive'
import { MIN_BAR_SPACING, applyRange as applyDays, refitOnResize } from './chartRange'
import { RANGES, isNarrowScreen, barsClose, chartDay, fmtPrice, isCloseOnly, isRedUpCurrency, pct, rangeStart, tierBucket, tierIndexAt, type RangeKey } from './model'
import type { BarSeries, Day, TierChange } from './types'

type Lib = typeof import('lightweight-charts')
const defaultLoadLib = (): Promise<Lib> => import('lightweight-charts')
const PRICE_FORMAT = { type: 'custom' as const, minMove: 0.0001, formatter: (p: number) => p.toLocaleString('zh-CN', { maximumFractionDigits: p >= 100 ? 0 : p >= 1 ? 2 : 4 }) }
// 背景透明度（十六进制后缀）：按九个等级，离中性（等级 4）越远越深；高于中性用强调色，低于中性用暖色
const TIER_ALPHA = ['5a', '48', '36', '24', '14', '24', '36', '48', '5a'] as const

interface Row { day: Day; open: number; high: number; low: number; close: number }
const toRows = (bars: BarSeries): Row[] => (bars.shape === 'close'
  ? (bars.bars as Array<[Day, number]>).map(b => ({ day: chartDay(b[0]), open: b[1], high: b[1], low: b[1], close: b[1] }))
  : (bars.bars as Array<[Day, number, number, number, number, number?]>).map(b => ({ day: chartDay(b[0]), open: b[1], high: b[2], low: b[3], close: b[4] })))

/** 档位主图：标的行情（有高低价画 K 线，只有收盘价画折线）+ 按档位着色的背景 + 升降档标记 + 本地满配比例阶梯副图。
 *  点表里的日期或点图上的标记互相联动（selected / onSelect）。 */
export default function TiersChart({ tiers, bars, selected, onSelect, loadLib = defaultLoadLib }: {
  tiers: TierChange[]; bars: BarSeries; selected: number | null; onSelect: (i: number) => void; loadLib?: () => Promise<Lib>
}): JSX.Element {
  const rows = useMemo(() => toRows(bars), [bars])
  const closeOnly = isCloseOnly(bars)
  const redUp = isRedUpCurrency(bars.currency)
  const lastDay = rows.at(-1)?.day ?? ''
  const dayIndex = useMemo(() => new Map(rows.map((r, i) => [r.day, i])), [rows])
  const long = useMemo(() => { const c = rows.map(r => r.close).filter(v => v > 0); return c.length > 1 && Math.max(...c) / Math.min(...c) > 20 }, [rows])
  const [range, setRange] = useState<RangeKey>('all')
  const [log, setLog] = useState(long)
  const [failed, setFailed] = useState('')
  const [hover, setHover] = useState<Day | null>(null)
  const narrow = useMemo(isNarrowScreen, [])
  const host = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const primRef = useRef<MarkerPrimitive | null>(null)
  const repaint = useRef<(() => void) | null>(null)
  const rangeRef = useRef(range), logRef = useRef(log), onSelectRef = useRef(onSelect)
  rangeRef.current = range; logRef.current = log; onSelectRef.current = onSelect
  const names = useMemo(() => {
    const seen = new Map<string, number>()
    for (const t of tiers) if (!seen.has(t.to)) seen.set(t.to, t.equityShare)
    return [...seen].sort((a, b) => b[1] - a[1])
  }, [tiers])

  useEffect(() => {
    if (!host.current || !rows.length) return
    let chart: IChartApi | null = null
    let live = true
    let stopResize = (): void => undefined
    loadLib().then(lib => {
      if (!live || !host.current) return
      // 颜色都写成函数：换昼夜时按登记顺序重新读一次
      const accent = (): string => token('--accent'), warm = (): string => token('--accent-warm'), neutral = (): string => token('--text-tertiary'), ink = (): string => token('--text-primary')
      const rise = (): string => token(redUp ? '--up' : '--down'), fall = (): string => token(redUp ? '--down' : '--up')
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
      if (closeOnly) {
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
      // 背景：按当日生效的档位着色（独立价格轴、满高）
      const band = chart.addSeries(lib.HistogramSeries, { priceScaleId: 'tier', priceLineVisible: false, lastValueVisible: false, base: 0, autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 1 } }) })
      chart.priceScale('tier').applyOptions({ scaleMargins: { top: 0, bottom: 0 }, visible: false })
      const bucketColor = [warm, warm, warm, warm, neutral, accent, accent, accent, accent]
      // 每像素超过一根柱时半透明会层层叠深（窄屏「全部」尤甚）：按密度降低透明度，让桌面和手机看起来一样淡
      const density = Math.max(1, rows.length / Math.max(1, host.current.clientWidth))
      const alphaFor = (k: number): string => Math.max(4, Math.round(parseInt(TIER_ALPHA[k], 16) / density)).toString(16).padStart(2, '0')
      const paintBand = (): void => band.setData(rows.map(r => {
        const i = tierIndexAt(tiers, r.day)
        if (i < 0) return { time: r.day as Time }
        const b = tierBucket(tiers[i].equityShare)
        return { time: r.day as Time, value: 1, color: `${bucketColor[b]()}${alphaFor(b)}` }
      }))
      paintBand()
      repaints.push(paintBand)
      // 副图：本地满配比例阶梯（0–100%）
      const step = chart.addSeries(lib.LineSeries, {
        color: accent(), lineWidth: 2, lineType: lib.LineType.WithSteps, priceLineVisible: false, lastValueVisible: true,
        priceFormat: { type: 'custom', formatter: (v: number) => `${Math.round(v * 100)}%`, minMove: 0.01 },
        autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 1 } }),
      }, 1)
      repaints.push(() => step.applyOptions({ color: accent() }))
      step.setData(rows.flatMap(r => { const i = tierIndexAt(tiers, r.day); return i < 0 ? [] : [{ time: r.day as Time, value: tiers[i].equityShare }] }))
      try { chart.panes().forEach((p, i) => p.setStretchFactor(i === 0 ? 3 : 1)) } catch { /* 默认高度 */ }
      // 升档（本地满配比例变高）= 尖朝上、画在下方；降档 = 尖朝下、画在上方
      const specs = tiers.map((t, i) => {
        const day = chartDay(t.date)
        const k = dayIndex.get(day) ?? rows.findIndex(r => r.day >= day)
        const row = k >= 0 ? rows[k] : null
        const prev = i > 0 ? tiers[i - 1].equityShare : null
        // 第一笔没有上一档可比：满配高于一半当作建仓/升档，否则当作从满配降下来（如 sellmay 从 100% 降到 50%）
        const up = prev == null ? t.equityShare > 0.5 : t.equityShare >= prev
        return { tradeIndex: i, kind: 'exec' as const, hollow: false, side: up ? 'buy' as const : 'sell' as const, below: up, day: row?.day ?? day, anchor: row ? (up ? row.low : row.high) : null }
      })
      const markerColors = () => ({ buy: accent(), sell: warm(), neutral: accent(), ink: ink(), line: neutral() })
      const prim = new MarkerPrimitive(specs, [], markerColors())
      repaints.push(() => prim.setColors(markerColors()))
      repaint.current = () => repaints.forEach(fn => fn())
      price.attachPrimitive(prim)
      primRef.current = prim
      // 只认点在标记附近（水平 ±10px）的点击，点图看价格不会被突然拉近
      chart.subscribeClick(p => {
        if (!p.point) return
        const ts = chart!.timeScale()
        let best: { i: number; d: number } | null = null
        for (const m of specs) {
          const x = ts.timeToCoordinate(m.day as Time)
          if (x == null) continue
          const d = Math.abs(x - p.point.x)
          if (d <= 10 && (!best || d < best.d)) best = { i: m.tradeIndex, d }
        }
        if (best) onSelectRef.current(best.i)
      })
      chart.subscribeCrosshairMove(p => { setHover(typeof p.time === 'string' ? p.time : null) })
      applyRange(chart, rows, rangeRef.current)
      stopResize = refitOnResize(host.current, () => { if (chart) applyRange(chart, rows, rangeRef.current) })
    }).catch(() => { if (live) setFailed('图表暂时无法绘制，可刷新重试；下方表格数据不受影响。') })
    return () => { live = false; stopResize(); repaint.current = null; primRef.current = null; if (chartRef.current === chart) chartRef.current = null; chart?.remove() }
  // 只在数据变时重建
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, tiers, bars, redUp, closeOnly, loadLib])

  useRepaintOnTheme(repaint)
  useEffect(() => { if (chartRef.current) applyRange(chartRef.current, rows, range) }, [range, rows])
  useEffect(() => { chartRef.current?.priceScale('right').applyOptions({ mode: log ? 1 : 0 }) }, [log])
  useEffect(() => {
    primRef.current?.setSelected(selected == null ? [] : [selected])
    if (selected == null || !chartRef.current) return
    const day = chartDay(tiers[selected].date)
    const i = dayIndex.get(day) ?? rows.findIndex(r => r.day >= day)
    if (i >= 0) { const pad = bars.freq === 'M' ? 30 : 160; chartRef.current.timeScale().setVisibleLogicalRange({ from: i - pad, to: i + pad }) }
  }, [selected, tiers, rows, dayIndex, bars.freq])

  const now = tierIndexAt(tiers, lastDay)
  const readDay = hover ?? (selected != null ? chartDay(tiers[selected].date) : lastDay)
  const readRow = rows[dayIndex.get(readDay) ?? rows.length - 1]
  const readTier = readRow ? tierIndexAt(tiers, readRow.day) : -1
  const onKey = (e: React.KeyboardEvent): void => {
    // ←/→ 在档位变更之间移动，读数条同步播报
    if (e.key === 'ArrowLeft') { e.preventDefault(); onSelect(Math.max((selected ?? tiers.length) - 1, 0)) }
    else if (e.key === 'ArrowRight') { e.preventDefault(); onSelect(Math.min((selected ?? -1) + 1, tiers.length - 1)) }
  }
  const start = rangeStart(lastDay, range)
  return (
    <section className="skl-tierchart" aria-label="标的行情与档位" data-testid="kline-tierchart">
      <div className="skl-toolbar">
        <div role="group" aria-label="区间" className="skl-toolbar__group skl-toolbar__group--ranges">
          {RANGES.map(r => <button key={r.key} type="button" aria-pressed={range === r.key} onClick={() => setRange(r.key)}>{r.label}</button>)}
          <button type="button" aria-pressed={log} onClick={() => setLog(v => !v)}>对数轴</button>
        </div>
      </div>
      <details className="skl-legend-fold" open={!narrow}><summary>图例</summary>
      <ul className="skl-legend" aria-label="图例" data-testid="kline-tier-legend">
        {names.map(([name, share]) => <li key={name}><i className={`skl-key skl-tsw skl-tsw--${tierBucket(share)}`} />{name}（本地满配 {pct(share, 0)}）</li>)}
        <li><i className="skl-key skl-key--tri-up" />升档</li>
        <li><i className="skl-key skl-key--tri-down" />降档</li>
        <li className="skl-legend__note">背景颜色 = 当天所在档位，满配越低越偏暖；{redUp ? '红涨绿跌' : '绿涨红跌'}{closeOnly ? ' · 这个标的只有收盘价，不画 K 线，画收盘折线' : ''}</li>
      </ul>
      </details>
      <div className="skl-readout" role="status" aria-live="polite" data-testid="kline-tier-readout">
        <b>{readRow?.day ?? readDay}</b>
        <span>收 {fmtPrice(readRow?.close)}</span>
        <span>{readTier >= 0 ? `${tiers[readTier].to}档，本地满配 ${pct(tiers[readTier].equityShare, 0)}` : '尚无档位'}</span>
        {selected != null ? <span>{tiers[selected].date}：{tiers[selected].from ?? '—'} → {tiers[selected].to}。{tiers[selected].reason}</span> : null}
        <span className="skl-readout__hint">{hover ? '光标所在日' : selected != null ? '所选档位变更（← → 切换）' : '最新一天'}</span>
      </div>
      {failed ? <p role="alert" className="skl-note">{failed}</p> : (
        <div ref={host} className="skl-canvas" role="img" tabIndex={0} onKeyDown={onKey} data-testid="kline-tier-canvas"
          aria-label={`${bars.name}${closeOnly ? '收盘线' : '日线'}与档位：区间${range === 'all' ? '全部' : `自 ${start} 起`}，共 ${tiers.length} 次档位变更，最新${now >= 0 ? `${tiers[now].to}档，本地满配 ${pct(tiers[now].equityShare, 0)}` : '无'}`} />
      )}
      <p className="skl-note" data-testid="kline-tier-caption">{closeOnly ? `${bars.name}：只有收盘价，不画 K 线（收盘折线，最新 ${fmtPrice(barsClose(bars).at(-1)?.[1])}）。` : `${bars.name}：日 K。`}背景按档位着色，三角标记档位变更日；点标记或下表日期互相联动。</p>
    </section>
  )
}

function applyRange(chart: IChartApi, rows: Row[], key: RangeKey): void { applyDays(chart, rows.map(r => r.day), key) }
