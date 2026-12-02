import React, { useState } from 'react'
import type { HistorySpec } from './provenance'

const fmt = (v: number, digits: number) => Number(v.toFixed(digits)).toLocaleString('zh-CN', { maximumFractionDigits: digits })
const W = 800, H = 180, L = 8, R = 8, T = 12, B = 22

/** 某一维原始读数的走势（只展示）：参考线只画现行规则已有的线；可拖动查看任一历史点。不叠加任何之后的价格或收益。 */
export default function HistorySpark({ spec }: { spec: HistorySpec }): JSX.Element {
  const pts = spec.points
  const [pick, setPick] = useState<number | null>(null)
  const at = Math.min(pick ?? pts.length - 1, pts.length - 1)
  const cur = pts[at]
  const lineValues = (spec.lines ?? []).map(l => l.value)
  const values = [...pts.map(p => p[1]), ...lineValues]
  const lo = Math.min(...values), hi = Math.max(...values), pad = (hi - lo) * 0.06 || 1
  const min = lo - pad, max = hi + pad
  const t0 = Date.parse(pts[0][0]), t1 = Date.parse(pts.at(-1)![0]), span = t1 - t0 || 1
  const x = (d: string) => L + (Date.parse(d) - t0) / span * (W - L - R)
  const y = (v: number) => T + (max - v) / (max - min) * (H - T - B)
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`).join(' ')
  const suffix = spec.unit === '个百分点' ? ' 个百分点' : spec.unit
  const show = (v: number) => `${fmt(v, spec.digits)}${suffix}`
  const range = `${pts[0][0]} 至 ${pts.at(-1)![0]}，最低 ${show(Math.min(...pts.map(p => p[1])))}，最高 ${show(Math.max(...pts.map(p => p[1])))}，最新 ${show(pts.at(-1)![1])}`
  return <figure className="cycle-spark">
    <figcaption className="cycle-spark__title">{spec.title}</figcaption>
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${spec.title}：${range}`} preserveAspectRatio="none">
      {(spec.marks ?? []).filter(m => Date.parse(m.date) > t0 && Date.parse(m.date) < t1).map(m => <g key={m.date}>
        <line x1={x(m.date)} x2={x(m.date)} y1={T} y2={H - B} className="cycle-spark__mark" />
      </g>)}
      {(spec.lines ?? []).map(l => <line key={l.label} x1={L} x2={W - R} y1={y(l.value)} y2={y(l.value)} className={`cycle-spark__ref cycle-spark__ref--${l.tone}`} />)}
      <path d={path} className="cycle-spark__line" vectorEffect="non-scaling-stroke" />
      <line x1={x(cur[0])} x2={x(cur[0])} y1={T} y2={H - B} className="cycle-spark__cursor" vectorEffect="non-scaling-stroke" />
    </svg>
    <div className="cycle-spark__axis" aria-hidden="true"><span>{pts[0][0].slice(0, 7)}</span><span>{pts.at(-1)![0].slice(0, 7)}</span></div>
    {(spec.lines?.length || spec.marks?.length) ? <ul className="cycle-spark__legend">
      {(spec.lines ?? []).map(l => <li key={l.label}><i className={`cycle-spark__key cycle-spark__key--${l.tone}`} />{l.label}（{show(l.value)}）</li>)}
      {(spec.marks ?? []).map(m => <li key={m.date}><i className="cycle-spark__key cycle-spark__key--mark" />{m.label}（{m.date.slice(0, 7)}）</li>)}
    </ul> : null}
    <label className="cycle-chart__slider">查看历史读数<input type="range" min="0" max={pts.length - 1} value={at} onChange={e => setPick(Number(e.target.value))} /></label>
    <p className="cycle-spark__readout"><strong>{cur[0]}</strong> {show(cur[1])}<span className="macro-muted"> · {range}</span></p>
    <p className="macro-muted cycle-spark__note">{spec.note}</p>
  </figure>
}
