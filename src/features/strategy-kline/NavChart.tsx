import React, { useMemo } from 'react'
import { useElementWidth, responsiveHeight } from '../../hooks/useElementWidth'
import { decimate, segmentLines, signedPct } from './model'
import type { Day, Segment } from './types'

type Pts = Array<[Day, number]>
const PAD = { l: 44, r: 10, t: 10, b: 22 }

/** 策略与对照净值小图（纯 SVG，对数纵轴，各自从 1 起算）；虚线 = 分段起点（前推等） */
export function NavChart({ strategy, benchmark, benchLabel, segments, title }: {
  strategy: Pts; benchmark: Pts; benchLabel: string; segments: Segment[]; title: string
}): JSX.Element | null {
  const [ref, width] = useElementWidth<HTMLDivElement>(320)
  const h = responsiveHeight(width, 180, 0.28, 280)
  const model = useMemo(() => {
    const s = decimate(strategy, 400), b = decimate(benchmark, 400)
    const all = [...s, ...b]
    if (all.length < 2) return null
    const days = all.map(p => p[0]).sort()
    const d0 = Date.parse(days[0]), d1 = Date.parse(days[days.length - 1])
    const vals = all.map(p => Math.log(Math.max(p[1], 1e-9)))
    const lo = Math.min(...vals), hi = Math.max(...vals)
    return { s, b, d0, d1, lo, hi: hi === lo ? lo + 1 : hi, first: days[0], last: days[days.length - 1] }
  }, [strategy, benchmark])
  if (!model) return null
  const iw = Math.max(width - PAD.l - PAD.r, 50), ih = h - PAD.t - PAD.b
  const x = (d: Day): number => PAD.l + ((Date.parse(d) - model.d0) / Math.max(model.d1 - model.d0, 1)) * iw
  const y = (v: number): number => PAD.t + (1 - (Math.log(Math.max(v, 1e-9)) - model.lo) / (model.hi - model.lo)) * ih
  const path = (pts: Pts): string => pts.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join('')
  const sEnd = model.s.at(-1)?.[1] ?? 1, bEnd = model.b.at(-1)?.[1] ?? 1
  const ticks = [model.lo, (model.lo + model.hi) / 2, model.hi].map(Math.exp)
  return (
    <div ref={ref} className="skl-nav" data-testid="kline-nav">
      <svg width={width} height={h} viewBox={`0 0 ${width} ${h}`} role="img" aria-label={`${title}：策略期末 ${sEnd.toFixed(2)} 倍，${benchLabel}期末 ${bEnd.toFixed(2)} 倍`}>
        {ticks.map(t => <g key={t}><line x1={PAD.l} x2={width - PAD.r} y1={y(t)} y2={y(t)} className="skl-nav__grid" /><text x={PAD.l - 4} y={y(t) + 4} textAnchor="end" className="skl-nav__tick">{t.toFixed(t < 10 ? 2 : 0)}×</text></g>)}
        {segmentLines(segments).map(l => x(l.day) >= PAD.l && x(l.day) <= width - PAD.r
          ? <g key={l.kind + l.day}><line x1={x(l.day)} x2={x(l.day)} y1={PAD.t} y2={h - PAD.b} className="skl-nav__seg" /><text x={x(l.day) + 3} y={PAD.t + 9} className="skl-nav__tick">{l.label}</text></g> : null)}
        <path d={path(model.b)} className="skl-nav__bench" fill="none" />
        <path d={path(model.s)} className="skl-nav__strat" fill="none" />
        <text x={PAD.l} y={h - 6} className="skl-nav__tick">{model.first}</text>
        <text x={width - PAD.r} y={h - 6} textAnchor="end" className="skl-nav__tick">{model.last}</text>
      </svg>
      <ul className="skl-legend">
        <li><i className="skl-key skl-key--strat" />策略 {sEnd.toFixed(2)}×（{signedPct(sEnd - 1, 0)}）</li>
        <li><i className="skl-key skl-key--bench" />{benchLabel} {bEnd.toFixed(2)}×（{signedPct(bEnd - 1, 0)}）</li>
        <li className="skl-legend__note">对数纵轴，两条线各自从 1 起算</li>
      </ul>
    </div>
  )
}
