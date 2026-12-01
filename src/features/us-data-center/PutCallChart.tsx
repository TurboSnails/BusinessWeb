import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { PC_SERIES, PC_SERIES_LABEL, PC_SOURCE_LABEL, ratioTicks, timeTicks, type PcPoint, type PcSeries, type PcSource } from './putCallHistory'

const PAD_T = 22, PAD_B = 28, PAD_L = 40, FONT = 11

/** 来源「家族」：接口现取与已存档的日页面算同一种口径，换家族处画一条来源切换线 */
const family = (source: PcSource): string => (source === 'live' ? 'daily-page' : source)

function spyTicks(lo: number, hi: number): number[] {
  for (const step of [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500]) {
    const first = Math.ceil(lo / step) * step
    const ticks: number[] = []
    for (let v = first; v <= hi; v += step) ticks.push(v)
    if (ticks.length <= 4) return ticks
  }
  return [Math.round(lo), Math.round(hi)]
}

/**
 * 看跌看涨比走势：按交易日等距排列；悬停 / 点按显示十字线与读数框，键盘 ←→ 逐日、Home / End 到两端、Esc 退出。
 * SVG 按容器实际像素宽度绘制（文字不随缩放变小）；读数框是 HTML，位置经 ref 写入 CSS 变量。
 */
export default function PutCallChart({ points, series, ma, spy, rangeLabel }: {
  points: PcPoint[]
  series: Record<PcSeries, boolean>
  /** 与 points 对齐的 10 日均线；null = 不显示 */
  ma: Record<PcSeries, (number | null)[]> | null
  /** SPY 收盘（日期 → 价格）；null = 不叠加 */
  spy: Map<string, number> | null
  rangeLabel: string
}): JSX.Element {
  const wrapRef = useRef<HTMLDivElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(760)
  const [active, setActive] = useState<number | null>(null)

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const measure = (): void => {
      const w = Math.max(280, Math.round(el.clientWidth || el.getBoundingClientRect().width || 760))
      setWidth(cur => (cur === w ? cur : w))
    }
    measure()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    ro?.observe(el)
    window.addEventListener('resize', measure)
    return () => { ro?.disconnect(); window.removeEventListener('resize', measure) }
  }, [])

  // 换区间或序列后旧的悬停位置作废
  useEffect(() => { setActive(null) }, [points])

  const visible = PC_SERIES.filter(key => series[key])
  const spyValues = useMemo(() => (spy ? points.map(p => spy.get(p.date) ?? null) : null), [points, spy])
  const hasSpy = !!spyValues && spyValues.filter(v => v !== null).length >= 2
  const W = width
  const H = W < 560 ? 250 : 320
  const PAD_R = hasSpy ? 46 : 12
  const plotW = W - PAD_L - PAD_R
  const plotH = H - PAD_T - PAD_B
  const last = points.length - 1

  const geo = useMemo(() => {
    const values: number[] = []
    for (const key of visible) {
      for (const p of points) if (p[key] !== null) values.push(p[key] as number)
      if (ma) for (const v of ma[key]) if (v !== null) values.push(v)
    }
    if (!values.length) return null
    let min = Infinity, max = -Infinity
    for (const v of values) { if (v < min) min = v; if (v > max) max = v }
    const pad = Math.max((max - min) * 0.08, 0.05)
    const lo = Math.max(0, min - pad), hi = max + pad
    const x = (i: number) => PAD_L + (last <= 0 ? plotW / 2 : (i / last) * plotW)
    const y = (v: number) => PAD_T + (1 - (v - lo) / (hi - lo)) * plotH
    let sy: ((v: number) => number) | null = null
    let sTicks: number[] = []
    if (hasSpy && spyValues) {
      const sv = spyValues.filter((v): v is number => v !== null)
      let sMin = Infinity, sMax = -Infinity
      for (const v of sv) { if (v < sMin) sMin = v; if (v > sMax) sMax = v }
      const sPad = Math.max((sMax - sMin) * 0.08, 1)
      const sLo = sMin - sPad, sHi = sMax + sPad
      sy = v => PAD_T + (1 - (v - sLo) / (sHi - sLo)) * plotH
      sTicks = spyTicks(sLo, sHi)
    }
    const path = (vals: (number | null)[], scale: (v: number) => number) => {
      let out = ''
      let pen = false
      for (let i = 0; i < vals.length; i++) {
        const v = vals[i]
        if (v === null || v === undefined) { pen = false; continue }
        out += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${scale(v).toFixed(1)}`
        pen = true
      }
      return out
    }
    const switches: number[] = []
    for (let i = 1; i < points.length; i++) if (family(points[i]!.source) !== family(points[i - 1]!.source)) switches.push(i)
    return {
      x, y, sy, sTicks, yTicks: ratioTicks(lo, hi), switches,
      lines: visible.map(key => ({ key, d: path(points.map(p => p[key]), y), ma: ma ? path(ma[key], y) : '' })),
      spyPath: sy && spyValues ? path(spyValues, sy) : '',
      xTicks: timeTicks(points.map(p => p.date), W < 480 ? 4 : 6),
    }
  }, [points, ma, spyValues, hasSpy, visible.join(','), W, H, PAD_R]) // eslint-disable-line react-hooks/exhaustive-deps

  const shown = active ?? last
  const cur = points[shown]

  useLayoutEffect(() => {
    const tip = tipRef.current
    if (!tip || !geo || active === null) return
    const px = geo.x(active)
    tip.style.setProperty('--pc-tip-x', `${px}px`)
    tip.dataset.side = px > W / 2 ? 'left' : 'right'
  }, [active, geo, W])

  if (!geo || !cur) return <p className="usdc-empty-line">请至少选择一条比值线。</p>

  const pick = (clientX: number, svg: SVGSVGElement): number => {
    const box = svg.getBoundingClientRect()
    const rel = ((clientX - box.left) / Math.max(box.width, 1)) * W
    return Math.round(Math.max(0, Math.min(1, (rel - PAD_L) / plotW)) * last)
  }
  const onKeyDown = (event: React.KeyboardEvent<SVGSVGElement>): void => {
    const now = active ?? last
    let next: number | null = now
    if (event.key === 'ArrowLeft') next = Math.max(0, now - 1)
    else if (event.key === 'ArrowRight') next = Math.min(last, now + 1)
    else if (event.key === 'PageUp') next = Math.max(0, now - 20)
    else if (event.key === 'PageDown') next = Math.min(last, now + 20)
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = last
    else if (event.key === 'Escape') next = null
    else return
    event.preventDefault()
    setActive(next)
  }

  const fmt = (v: number | null | undefined): string => (v === null || v === undefined ? '—' : v.toFixed(2))
  const spyAt = spy?.get(cur.date) ?? null
  const latest = points[last]!
  const label = `${rangeLabel}每日看跌看涨比走势：${points[0]!.date} 至 ${latest.date}，共 ${points.length} 个交易日。`
    + `最新${visible.map(key => `${PC_SERIES_LABEL[key]} ${fmt(latest[key])}`).join('、')}。`
    + (hasSpy ? '虚线为 SPY 收盘价（右轴）。' : '')
    + '可用左右方向键逐日查看。'

  const readout = <>
    <time dateTime={cur.date}>{cur.date}</time>
    {PC_SERIES.map(key => <span key={key} className="usdc-pc-read" data-series={key} data-off={series[key] ? undefined : 'true'}>
      {PC_SERIES_LABEL[key]} <strong>{fmt(cur[key])}</strong>
      {ma && series[key] && <small>（10 日均 {fmt(ma[key][shown])}）</small>}
    </span>)}
    {spy && <span className="usdc-pc-read" data-series="spy">SPY <strong>{spyAt === null ? '—' : spyAt.toFixed(2)}</strong></span>}
  </>

  return <figure className="usdc-pc-chart">
    <div className="usdc-pc-plot" ref={wrapRef}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label={label} tabIndex={0}
        data-active-index={active ?? ''}
        onPointerDown={event => { if (event.pointerType === 'mouse' && event.button !== 0) return; setActive(pick(event.clientX, event.currentTarget)) }}
        onPointerMove={event => setActive(pick(event.clientX, event.currentTarget))}
        onPointerLeave={event => { if (event.pointerType === 'mouse') setActive(null) }}
        onBlur={() => setActive(null)}
        onKeyDown={onKeyDown}>
        {geo.yTicks.map(tick => <g key={`y${tick}`}>
          <line className="usdc-chart-grid" x1={PAD_L} x2={W - PAD_R} y1={geo.y(tick)} y2={geo.y(tick)} />
          <text className="usdc-chart-tick" x={PAD_L - 6} y={geo.y(tick) + 4} textAnchor="end" fontSize={FONT}>{tick.toFixed(2)}</text>
        </g>)}
        {geo.sy && geo.sTicks.map(tick => <text key={`s${tick}`} className="usdc-chart-tick usdc-chart-tick--spy" x={W - PAD_R + 6} y={geo.sy!(tick) + 4} fontSize={FONT}>{tick}</text>)}
        <text className="usdc-chart-axis-title" x={PAD_L - 6} y={12} textAnchor="end" fontSize={FONT}>比值</text>
        {hasSpy && <text className="usdc-chart-axis-title" x={W - 2} y={12} textAnchor="end" fontSize={FONT}>SPY</text>}
        {geo.xTicks.map(tick => <text key={`x${tick.index}`} className="usdc-chart-date" x={geo.x(tick.index)} y={H - 8} textAnchor="middle" fontSize={FONT}>{tick.label}</text>)}
        {geo.switches.map((i, k) => {
          // 相邻两条切换线太近、或离右边太近时只画线不写字，免得文字叠在一起
          const x = geo.x(i)
          const prevX = k > 0 ? geo.x(geo.switches[k - 1]!) : -Infinity
          const showText = x - prevX > 48 && x + 40 < W - PAD_R
          return <g key={`sw${i}`} className="usdc-pc-switch">
            <line x1={x} x2={x} y1={PAD_T} y2={H - PAD_B} />
            {showText && <text x={x + 3} y={PAD_T + 10} fontSize={10}>换来源</text>}
          </g>
        })}
        {geo.spyPath && <path className="usdc-pc-line usdc-pc-line--spy" d={geo.spyPath} />}
        {geo.lines.map(line => <path key={line.key} className={`usdc-pc-line usdc-pc-line--${line.key}`} data-faded={ma ? 'true' : undefined} d={line.d} />)}
        {geo.lines.map(line => line.ma && <path key={`ma-${line.key}`} className={`usdc-pc-line usdc-pc-line--ma usdc-pc-line--${line.key}`} d={line.ma} />)}
        {active !== null && <line className="usdc-pc-cursor" x1={geo.x(active)} x2={geo.x(active)} y1={PAD_T} y2={H - PAD_B} />}
        {visible.map(key => {
          const v = cur[key]
          return v === null ? null : <circle key={`dot-${key}`} className={`usdc-pc-dot usdc-pc-dot--${key}`} cx={geo.x(shown)} cy={geo.y(v)} r={active === null ? 3 : 4} />
        })}
      </svg>
      {active !== null && <div className="usdc-pc-tip" ref={tipRef} aria-hidden="true">
        {readout}
        <span className="usdc-pc-tip__src">{PC_SOURCE_LABEL[cur.source]}</span>
      </div>}
    </div>
    <p className="usdc-pc-readout" aria-live="polite">{active === null && <span className="usdc-pc-readout__hint">最新：</span>}{readout}</p>
  </figure>
}
