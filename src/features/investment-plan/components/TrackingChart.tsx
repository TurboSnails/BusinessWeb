// 组合跟踪走势图：组合 / QQQ / SPY 三条线，按交易日等距排列。沿用 PutCallChart 的做法：SVG 按容器实际宽度绘制，
// 悬停 / 点按显示十字线与读数框，键盘 ←→ 逐日、Home / End 到两端、Esc 退出；读数框位置经 ref 写入 CSS 变量。
import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { timeTicks } from '../../us-data-center/putCallHistory'

const PAD_T = 16
const PAD_B = 28
const FONT = 11

export type ChartLine = { key: string; label: string; values: number[] }

function niceTicks(lo: number, hi: number, count = 4): number[] {
  const span = hi - lo
  if (!(span > 0)) return [lo]
  const raw = span / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map(k => k * mag).find(s => span / s <= count + 1) ?? raw
  const out: number[] = []
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Number(v.toFixed(8)))
  return out
}

export function TrackingChart({
  dates,
  dateLabel,
  lines,
  format,
  tickFormat,
  label,
  legendTitle,
  compact = false,
}: {
  dates: string[]
  dateLabel?: (i: number) => string
  lines: ChartLine[]
  /** 读数框里的数值写法 */
  format: (v: number, line: ChartLine, i: number) => string
  /** 纵轴刻度写法 */
  tickFormat: (v: number) => string
  /** 读屏用的整体描述 */
  label: string
  /** 铺在重点块里的矮版：横向到边，读数排在图前当图例，组合线下铺渐变 */
  legendTitle?: string
  compact?: boolean
}): JSX.Element {
  const fillId = 'ip-fill' + useId().replace(/:/g, '')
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
    return () => {
      ro?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [])

  useEffect(() => setActive(null), [dates, lines])

  const W = width
  const H = compact ? 190 : W < 560 ? 240 : 300
  const PAD_L = compact ? (W < 560 ? 48 : 64) : W < 560 ? 52 : 64
  const PAD_R = compact ? 6 : 12
  const plotW = W - PAD_L - PAD_R
  const plotH = H - PAD_T - PAD_B
  const last = dates.length - 1

  const geo = useMemo(() => {
    let min = Infinity
    let max = -Infinity
    for (const l of lines) for (const v of l.values) {
      if (v < min) min = v
      if (v > max) max = v
    }
    if (!Number.isFinite(min)) return null
    const pad = Math.max((max - min) * 0.08, Math.abs(max) * 0.01, 1e-6)
    const lo = min - pad
    const hi = max + pad
    const x = (i: number): number => PAD_L + (last <= 0 ? plotW / 2 : (i / last) * plotW)
    const y = (v: number): number => PAD_T + (1 - (v - lo) / (hi - lo)) * plotH
    const path = (vals: number[]): string => vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('')
    return {
      x,
      y,
      yTicks: niceTicks(lo, hi, compact ? 3 : 4),
      paths: lines.map(l => ({ key: l.key, d: path(l.values) })),
      // 组合线下的渐变，右侧补到边
      area: compact && lines[0] ? `${path(lines[0].values)}L${W},${y(lines[0].values[last]).toFixed(1)}V${H}H${x(0).toFixed(1)}Z` : null,
      xTicks: timeTicks(dates, W < 480 ? 4 : 6),
    }
  }, [lines, dates, W, H, PAD_L, plotW, plotH, last, compact])

  useLayoutEffect(() => {
    const tip = tipRef.current
    if (!tip || !geo || active === null) return
    const px = geo.x(active)
    tip.style.setProperty('--ip-tip-x', `${px}px`)
    tip.dataset.side = px > W / 2 ? 'left' : 'right'
  }, [active, geo, W])

  if (!geo || !dates.length) return <p className="ip-muted">没有可画的数据。</p>

  const pick = (clientX: number, svg: SVGSVGElement): number => {
    const box = svg.getBoundingClientRect()
    const rel = ((clientX - box.left) / Math.max(box.width, 1)) * W
    return Math.round(Math.max(0, Math.min(1, (rel - PAD_L) / Math.max(plotW, 1))) * last)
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

  const shown = active ?? last
  const readout = (
    <>
      <time dateTime={dates[shown]}>{dateLabel?.(shown) ?? dates[shown]}</time>
      {lines.map(l => (
        <span key={l.key} className="ip-track-read" data-series={l.key}>
          {l.label} <strong>{format(l.values[shown], l, shown)}</strong>
        </span>
      ))}
    </>
  )

  const readoutLine = (
    <p className="ip-track-readout" aria-live="polite">
      {legendTitle && <span className="hf-legend-title">{legendTitle}</span>}
      {active === null && <span className="ip-muted">最新：</span>}
      {readout}
    </p>
  )

  return (
    <figure className="ip-track-chart">
      {compact && readoutLine}
      <div className="ip-track-plot" ref={wrapRef}>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          width="100%"
          height={H}
          role="img"
          aria-label={`${label} 可用左右方向键逐日查看。`}
          tabIndex={0}
          data-active-index={active ?? ''}
          onPointerDown={e => {
            if (e.pointerType === 'mouse' && e.button !== 0) return
            setActive(pick(e.clientX, e.currentTarget))
          }}
          onPointerMove={e => setActive(pick(e.clientX, e.currentTarget))}
          onPointerLeave={e => {
            if (e.pointerType === 'mouse') setActive(null)
          }}
          onBlur={() => setActive(null)}
          onKeyDown={onKeyDown}
        >
          {geo.yTicks.map(t => (
            <g key={`y${t}`}>
              <line className="ip-chart-grid" x1={compact ? 0 : PAD_L} x2={compact ? W : W - PAD_R} y1={geo.y(t)} y2={geo.y(t)} />
              <text className="ip-chart-tick" x={PAD_L - 6} y={geo.y(t) + (compact ? -4 : 4)} textAnchor="end" fontSize={FONT}>
                {tickFormat(t)}
              </text>
            </g>
          ))}
          {compact ? [0, last].slice(0, last > 0 ? 2 : 1).map(i => (
            <text key={`x${i}`} className="ip-chart-tick" x={geo.x(i) - (i ? 16 : 0)} y={H - 8} textAnchor={last <= 0 ? 'middle' : i ? 'end' : 'start'} fontSize={FONT}>
              {dates[i].slice(5)}
            </text>
          )) : geo.xTicks.map(t => (
            <text key={`x${t.index}`} className="ip-chart-tick" x={geo.x(t.index)} y={H - 8} textAnchor="middle" fontSize={FONT}>
              {t.label}
            </text>
          ))}
          {geo.area && <>
            <defs>
              <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
                <stop className="ip-track-fill" offset="0" stopOpacity=".32" />
                <stop className="ip-track-fill" offset="1" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d={geo.area} fill={`url(#${fillId})`} />
          </>}
          {geo.paths.map(p => (
            <path key={p.key} className={`ip-track-line ip-track-line--${p.key}`} d={p.d} />
          ))}
          {active !== null && <line className="ip-track-cursor" x1={geo.x(active)} x2={geo.x(active)} y1={PAD_T} y2={H - PAD_B} />}
          {lines.map(l => (
            <circle
              key={`dot-${l.key}`}
              className={`ip-track-dot ip-track-dot--${l.key}`}
              cx={geo.x(shown)}
              cy={geo.y(l.values[shown])}
              r={active === null ? 3 : 4}
            />
          ))}
        </svg>
        {active !== null && (
          <div className="ip-track-tip" ref={tipRef} aria-hidden="true" data-testid="ip-track-tip">
            {readout}
          </div>
        )}
      </div>
      {!compact && readoutLine}
    </figure>
  )
}
