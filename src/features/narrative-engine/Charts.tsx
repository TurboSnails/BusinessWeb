// 叙事引擎的小图：相对强弱迷你线、0–100 分条、担忧强度 52 周线、机会组合净值曲线
import React from 'react'
import { SCORE_MAX } from './model'
import { responsiveHeight, useElementWidth } from '../../hooks/useElementWidth'

/** 迷你线：无文字，viewBox 拉伸即可 */
export function Sparkline({ values, label }: { values: (number | null)[]; label: string }): JSX.Element | null {
  const pts = values.map((v, k) => [k, v] as const).filter((p): p is readonly [number, number] => p[1] !== null && Number.isFinite(p[1]))
  if (pts.length < 2) return null
  const ys = pts.map(p => p[1])
  const lo = Math.min(...ys), hi = Math.max(...ys)
  const span = hi - lo || 1
  const w = 100, h = 28
  const n = values.length - 1 || 1
  const d = pts.map(([k, v], j) => `${j ? 'L' : 'M'}${((k / n) * w).toFixed(2)},${(h - ((v - lo) / span) * (h - 4) - 2).toFixed(2)}`).join(' ')
  const up = pts[pts.length - 1][1] >= pts[0][1]
  return (
    <svg className={`ne-spark ${up ? 'is-up' : 'is-down'}`} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" role="img" aria-label={label}>
      <path d={d} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

/** 0–100 分条（预期差 −100–100 以中线为 0）；% 坐标、无 viewBox，宽度随容器 */
export function ScoreBar({ value, signed = false, label }: { value: number | null; signed?: boolean; label: string }): JSX.Element {
  const v = value ?? 0
  const x = signed ? (v >= 0 ? 50 : 50 + v / 2) : 0
  const width = signed ? Math.abs(v) / 2 : Math.max(0, Math.min(SCORE_MAX, v))
  const cls = signed ? (v >= 0 ? 'is-pos' : 'is-neg') : v >= 70 ? 'is-high' : v >= 40 ? 'is-mid' : 'is-low'
  return (
    <svg className="ne-bar" width="100%" height="8" role="img" aria-label={`${label} ${value ?? '—'}`}>
      <rect className="ne-bar__track" x="0" y="0" width="100%" height="8" rx="4" />
      <rect className={`ne-bar__fill ${cls}`} x={`${x}%`} y="0" width={`${width}%`} height="8" rx="4" />
      {signed && <rect className="ne-bar__mid" x="50%" y="0" width="1" height="8" />}
    </svg>
  )
}

/** 担忧强度 52 周：带 70 警戒线 */
export function IntensityLine({ values, label }: { values: (number | null)[]; label: string }): JSX.Element | null {
  const [ref, width] = useElementWidth<HTMLDivElement>(320)
  const h = 56
  const n = values.length - 1 || 1
  const pts = values.map((v, k) => (v === null ? null : [(k / n) * width, h - (v / SCORE_MAX) * (h - 6) - 3] as const))
  let d = ''
  pts.forEach((p, k) => { if (p) d += `${d && pts[k - 1] ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)} ` })
  if (!d) return null
  const y70 = h - 0.7 * (h - 6) - 3
  return (
    <div ref={ref} className="ne-intensity">
      <svg viewBox={`0 0 ${width} ${h}`} width={width} height={h} role="img" aria-label={label}>
        <line className="ne-intensity__alarm" x1="0" x2={width} y1={y70} y2={y70} />
        <text className="ne-intensity__tag" x={width - 2} y={y70 - 3} textAnchor="end">70</text>
        <path className="ne-intensity__line" d={d} />
      </svg>
    </div>
  )
}

/** 机会组合 vs 中证全指净值（对数轴） */
export function EquityChart({ curve, splitDate }: { curve: [string, number, number][]; splitDate: string }): JSX.Element | null {
  const [ref, width] = useElementWidth<HTMLDivElement>(640)
  if (curve.length < 2) return null
  const h = responsiveHeight(width, 200, 0.3, 320)
  const padL = 40, padR = 8, padT = 10, padB = 22
  const ys = curve.flatMap(([, a, b]) => [Math.log(a), Math.log(b)])
  const lo = Math.min(...ys), hi = Math.max(...ys)
  const sx = (k: number): number => padL + (k / (curve.length - 1)) * (width - padL - padR)
  const sy = (v: number): number => padT + (1 - (Math.log(v) - lo) / (hi - lo || 1)) * (h - padT - padB)
  const path = (idx: 1 | 2): string => curve.map((row, k) => `${k ? 'L' : 'M'}${sx(k).toFixed(1)},${sy(row[idx]).toFixed(1)}`).join(' ')
  // 年份标在每年第一根上，相邻标签至少隔 44px（起点年份只有几周时会和下一年挤在一起）
  const years: (readonly [string, number])[] = []
  curve.forEach(([d], k) => {
    const y = d.slice(0, 4)
    if (k && y === curve[k - 1][0].slice(0, 4)) return
    const last = years[years.length - 1]
    if (last && sx(k) - sx(last[1]) < 44) years.pop()
    years.push([y, k])
  })
  const step = Math.ceil(years.length / Math.max(2, Math.floor(width / 70)))
  const splitK = curve.findIndex(([d]) => d >= splitDate)
  const ticks = [lo, (lo + hi) / 2, hi].map(Math.exp)
  return (
    <div ref={ref} className="ne-equity">
      <svg viewBox={`0 0 ${width} ${h}`} width={width} height={h} role="img" aria-label="机会组合与中证全指净值">
        {ticks.map(t => (
          <g key={t}>
            <line className="ne-equity__grid" x1={padL} x2={width - padR} y1={sy(t)} y2={sy(t)} />
            <text className="ne-equity__axis" x={padL - 4} y={sy(t) + 4} textAnchor="end">{t.toFixed(t < 10 ? 1 : 0)}</text>
          </g>
        ))}
        {years.filter((_, j) => j % step === 0).map(([y, k]) => (
          <text key={y} className="ne-equity__axis" x={sx(k)} y={h - 6} textAnchor="middle">{y}</text>
        ))}
        {splitK > 0 && <line className="ne-equity__split" x1={sx(splitK)} x2={sx(splitK)} y1={padT} y2={h - padB} />}
        <path className="ne-equity__bench" d={path(2)} />
        <path className="ne-equity__port" d={path(1)} />
      </svg>
      <p className="ne-legend"><span className="ne-legend__port">机会组合</span><span className="ne-legend__bench">中证全指</span><span className="ne-legend__split">竖线右侧为样本外</span></p>
    </div>
  )
}
