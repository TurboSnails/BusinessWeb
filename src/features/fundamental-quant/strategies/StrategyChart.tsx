import type { WealthPoint } from './calculations'
import { useElementWidth } from '../../../hooks/useElementWidth'

export interface StrategyLine {
  label: string
  className: string
  points: WealthPoint[]
}

const FALLBACK_W = 720

export function StrategyChart({ title, lines, percent = false }: {
  title: string
  lines: StrategyLine[]
  percent?: boolean
}): JSX.Element {
  const [boxRef, measured] = useElementWidth<HTMLElement>(FALLBACK_W)
  const available = lines.filter(line => line.points.length > 0)
  const dates = available[0]?.points.map(point => point.date) ?? []
  const values = available.flatMap(line => line.points.map(point => point.value)).filter(Number.isFinite)
  if (dates.length === 0 || values.length === 0) return <p className="fq-st-chart-empty">暂无可比较的序列。</p>
  let min = Math.min(...values)
  let max = Math.max(...values)
  if (min === max) { min -= 0.01; max += 0.01 }
  const padding = (max - min) * 0.08
  min -= padding
  max += padding
  const width = Math.max(300, measured)
  const height = 270
  const left = 62
  const right = 18
  const top = 18
  const bottom = 40
  const x = (index: number): number => left + index / Math.max(1, dates.length - 1) * (width - left - right)
  const y = (value: number): number => top + (max - value) / (max - min) * (height - top - bottom)
  const format = (value: number): string => percent ? `${(value * 100).toFixed(1)}%` : value.toFixed(2)
  return (
    <figure className="fq-st-chart" ref={boxRef}>
      <figcaption>{title}</figcaption>
      <div className="fq-st-legend">{available.map(line => <span key={line.label}><svg className="fq-st-swatch" width="14" height="4" aria-hidden="true"><line x1="0" x2="14" y1="2" y2="2" className={line.className} strokeWidth="3" /></svg>{line.label}</span>)}</div>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title} preserveAspectRatio="xMidYMid meet">
        <line x1={left} x2={width - right} y1={top} y2={top} className="fq-st-grid" />
        <line x1={left} x2={width - right} y1={height - bottom} y2={height - bottom} className="fq-st-grid" />
        {min < 0 && max > 0 && <line x1={left} x2={width - right} y1={y(0)} y2={y(0)} className="fq-st-zero" />}
        <text x={left - 8} y={top + 4} textAnchor="end">{format(max)}</text>
        <text x={left - 8} y={height - bottom + 4} textAnchor="end">{format(min)}</text>
        <text x={left} y={height - 13}>{dates[0]}</text>
        {dates.length > 1 && <text x={width - right} y={height - 13} textAnchor="end">{dates[dates.length - 1]}</text>}
        {available.map(line => {
          const path = line.points.map((point, index) => `${index === 0 ? 'M' : 'L'}${x(index).toFixed(2)},${y(point.value).toFixed(2)}`).join(' ')
          if (line.points.length === 1) return <circle key={line.label} cx={x(0)} cy={y(line.points[0].value)} r="3" className={line.className} />
          return <path key={line.label} d={path} className={line.className} fill="none" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        })}
      </svg>
    </figure>
  )
}
