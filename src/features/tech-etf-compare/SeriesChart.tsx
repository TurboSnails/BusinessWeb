import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { timeTicks } from '../us-data-center/putCallHistory'

const PAD_T = 18, PAD_B = 26, PAD_R = 12, FONT = 11

export interface SeriesLine {
  symbol: string
  /** 颜色槽：0 = 基准（中性墨色），1–7 = 分类色 */
  slot: number
  values: (number | null)[]
}

/**
 * 周线折线图（$10,000 增长或回撤共用）：按周等距排列；悬停 / 点按显示十字线与读数框，键盘 ←→ 逐周、Home / End、Esc。
 * active / onActive 由父组件持有，两张图（增长、回撤）同步悬停。SVG 按容器像素宽度绘制；读数框位置经 ref 写入 CSS 变量。
 */
export default function SeriesChart({ dates, lines, scale, format, tickFormat, ticks, domain, label, active, onActive, height, zeroLine, refLine }: {
  dates: string[]
  lines: SeriesLine[]
  scale: 'linear' | 'log'
  /** 读数框里的数值 */
  format: (v: number) => string
  /** 纵轴刻度文字 */
  tickFormat: (v: number) => string
  ticks: (lo: number, hi: number) => number[]
  /** 纵轴范围；不传按数据 */
  domain?: [number, number]
  label: string
  active: number | null
  onActive: (i: number | null) => void
  height?: { wide: number; narrow: number }
  zeroLine?: boolean
  /** 参考线（虚线 + 文字） */
  refLine?: { value: number; label: string }
}): JSX.Element {
  const wrapRef = useRef<HTMLDivElement>(null)
  const tipRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(760)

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

  const W = width
  const H = W < 560 ? (height?.narrow ?? 240) : (height?.wide ?? 300)
  const padL = W < 560 ? 44 : 52
  const plotW = W - padL - PAD_R
  const plotH = H - PAD_T - PAD_B
  const last = dates.length - 1

  const geo = useMemo(() => {
    let lo = Infinity, hi = -Infinity
    for (const line of lines) for (const v of line.values) if (v !== null && Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v }
    if (!Number.isFinite(lo)) return null
    if (domain) { lo = Math.min(lo, domain[0]); hi = Math.max(hi, domain[1]) }
    if (scale === 'log') { lo = Math.max(lo * 0.92, 1e-6); hi = hi * 1.08 } else { const pad = (hi - lo) * 0.06 || Math.abs(hi) * 0.1 || 1; lo -= pad; hi += pad }
    const tf = (v: number) => (scale === 'log' ? Math.log(v) : v)
    const tlo = tf(lo), thi = tf(hi)
    const x = (i: number) => padL + (last <= 0 ? plotW / 2 : (i / last) * plotW)
    const y = (v: number) => PAD_T + (1 - (tf(v) - tlo) / (thi - tlo || 1)) * plotH
    const path = (vals: (number | null)[]) => {
      let out = '', pen = false
      vals.forEach((v, i) => {
        if (v === null || !Number.isFinite(v) || (scale === 'log' && v <= 0)) { pen = false; return }
        out += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`
        pen = true
      })
      return out
    }
    return { x, y, yTicks: ticks(lo, hi), paths: lines.map(l => ({ ...l, d: path(l.values) })), xTicks: timeTicks(dates, W < 480 ? 4 : 7) }
  }, [lines, dates, scale, domain, ticks, W, padL, plotW, plotH, last])

  useLayoutEffect(() => {
    const tip = tipRef.current
    if (!tip || !geo || active === null) return
    const px = geo.x(active)
    tip.style.setProperty('--tec-tip-x', `${px}px`)
    tip.dataset.side = px > W / 2 ? 'left' : 'right'
  }, [active, geo, W])

  if (!geo || last < 1) return <p className="tec-empty">所选区间没有足够数据。</p>

  const pick = (clientX: number, svg: SVGSVGElement): number => {
    const box = svg.getBoundingClientRect()
    const rel = ((clientX - box.left) / Math.max(box.width, 1)) * W
    return Math.round(Math.max(0, Math.min(1, (rel - padL) / plotW)) * last)
  }
  const onKeyDown = (event: React.KeyboardEvent<SVGSVGElement>): void => {
    const now = active ?? last
    let next: number | null = now
    if (event.key === 'ArrowLeft') next = Math.max(0, now - 1)
    else if (event.key === 'ArrowRight') next = Math.min(last, now + 1)
    else if (event.key === 'PageUp') next = Math.max(0, now - 26)
    else if (event.key === 'PageDown') next = Math.min(last, now + 26)
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = last
    else if (event.key === 'Escape') next = null
    else return
    event.preventDefault()
    onActive(next)
  }

  const shown = active ?? last
  const rows = [...lines].map(l => ({ l, v: l.values[shown] ?? null })).sort((a, b) => (b.v ?? -Infinity) - (a.v ?? -Infinity))

  return <div className="tec-chart">
    <div className="tec-chart__plot" ref={wrapRef}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label={label} tabIndex={0}
        data-active-index={active ?? ''}
        onPointerDown={event => { if (event.pointerType === 'mouse' && event.button !== 0) return; onActive(pick(event.clientX, event.currentTarget)) }}
        onPointerMove={event => onActive(pick(event.clientX, event.currentTarget))}
        onPointerLeave={event => { if (event.pointerType === 'mouse') onActive(null) }}
        onBlur={() => onActive(null)}
        onKeyDown={onKeyDown}>
        {geo.yTicks.map(tick => <g key={`y${tick}`}>
          <line className={zeroLine && tick === 0 ? 'tec-chart__zero' : 'tec-chart__grid'} x1={padL} x2={W - PAD_R} y1={geo.y(tick)} y2={geo.y(tick)} />
          <text className="tec-chart__tick" x={padL - 6} y={geo.y(tick) + 4} textAnchor="end" fontSize={FONT}>{tickFormat(tick)}</text>
        </g>)}
        {refLine && <g className="tec-chart__ref">
          <line x1={padL} x2={W - PAD_R} y1={geo.y(refLine.value)} y2={geo.y(refLine.value)} />
          <text x={W - PAD_R - 4} y={geo.y(refLine.value) - 5} textAnchor="end" fontSize={FONT}>{refLine.label}</text>
        </g>}
        {geo.xTicks.map(tick => <text key={`x${tick.index}`} className="tec-chart__tick" x={geo.x(tick.index)} y={H - 8} textAnchor="middle" fontSize={FONT}>{tick.label}</text>)}
        {geo.paths.filter(p => p.slot !== 0).map(p => <path key={p.symbol} className="tec-line" data-slot={p.slot} d={p.d} />)}
        {geo.paths.filter(p => p.slot === 0).map(p => <path key={p.symbol} className="tec-line" data-slot={0} d={p.d} />)}
        {active !== null && <line className="tec-chart__cursor" x1={geo.x(active)} x2={geo.x(active)} y1={PAD_T} y2={H - PAD_B} />}
        {active !== null && lines.map(l => {
          const v = l.values[active]
          return v === null || v === undefined || !Number.isFinite(v) ? null : <circle key={`d${l.symbol}`} className="tec-dot" data-slot={l.slot} cx={geo.x(active)} cy={geo.y(v)} r={4} />
        })}
      </svg>
      {active !== null && <div className="tec-chart__tip" ref={tipRef} aria-hidden="true">
        <time dateTime={dates[shown]}>{dates[shown]}</time>
        {rows.map(({ l, v }) => <span key={l.symbol} className="tec-chart__tip-row">
          <i className="tec-swatch" data-slot={l.slot} />{l.symbol}<strong>{v === null ? '—' : format(v)}</strong>
        </span>)}
      </div>}
    </div>
  </div>
}
