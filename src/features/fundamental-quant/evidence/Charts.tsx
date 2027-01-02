import type { DatedValue, YearlyExcess } from './calculations'
import { useElementWidth } from '../../../hooks/useElementWidth'

export interface LineSeries {
  label: string
  className: string
  values: (number | null)[]
}

interface LineChartProps {
  title: string
  dates: string[]
  series: LineSeries[]
  format: (value: number) => string
}

const WIDTH = 720
const HEIGHT = 250
const LEFT = 58
const RIGHT = 18
const TOP = 18
const BOTTOM = 38

function linePath(values: (number | null)[], x: (index: number) => number, y: (value: number) => number): string {
  let path = ''
  let open = false
  values.forEach((value, index) => {
    if (value === null || !Number.isFinite(value)) {
      open = false
      return
    }
    path += `${open ? 'L' : 'M'}${x(index).toFixed(2)},${y(value).toFixed(2)} `
    open = true
  })
  return path.trim()
}

export function EvidenceLineChart({ title, dates, series, format }: LineChartProps): JSX.Element {
  const [boxRef, measured] = useElementWidth<HTMLElement>(WIDTH)
  const W = Math.max(300, measured)
  const values = series.flatMap(item => item.values).filter((value): value is number => value !== null && Number.isFinite(value))
  if (dates.length === 0 || values.length === 0) {
    return <div className="fq-ev-chart-empty">暂无足够序列数据。</div>
  }
  let min = Math.min(...values)
  let max = Math.max(...values)
  if (min === max) {
    min -= 0.01
    max += 0.01
  }
  const padding = (max - min) * 0.08
  min -= padding
  max += padding
  const x = (index: number): number => LEFT + (index / Math.max(1, dates.length - 1)) * (W - LEFT - RIGHT)
  const y = (value: number): number => TOP + ((max - value) / (max - min)) * (HEIGHT - TOP - BOTTOM)
  const zeroY = min <= 0 && max >= 0 ? y(0) : null
  return (
    <figure className="fq-ev-chart" ref={boxRef}>
      <figcaption>{title}</figcaption>
      <div className="fq-ev-legend">
        {series.map(item => <span key={item.label}><svg className="fq-ev-swatch" width="14" height="4" aria-hidden="true"><line x1="0" x2="14" y1="2" y2="2" className={item.className} strokeWidth="3" /></svg>{item.label}</span>)}
      </div>
      <svg viewBox={`0 0 ${W} ${HEIGHT}`} role="img" aria-label={title} preserveAspectRatio="xMidYMid meet">
        <line x1={LEFT} x2={W - RIGHT} y1={TOP} y2={TOP} className="fq-ev-grid" />
        <line x1={LEFT} x2={W - RIGHT} y1={HEIGHT - BOTTOM} y2={HEIGHT - BOTTOM} className="fq-ev-grid" />
        {zeroY !== null && <line x1={LEFT} x2={W - RIGHT} y1={zeroY} y2={zeroY} className="fq-ev-zero" />}
        <text x={LEFT - 7} y={TOP + 4} textAnchor="end">{format(max)}</text>
        <text x={LEFT - 7} y={HEIGHT - BOTTOM + 4} textAnchor="end">{format(min)}</text>
        <text x={LEFT} y={HEIGHT - 12}>{dates[0]}</text>
        <text x={W - RIGHT} y={HEIGHT - 12} textAnchor="end">{dates[dates.length - 1]}</text>
        {series.map(item => (
          <path key={item.label} d={linePath(item.values, x, y)} className={item.className} fill="none" strokeWidth="2.2" vectorEffect="non-scaling-stroke" />
        ))}
      </svg>
    </figure>
  )
}

export function AnnualExcessChart({ data, weighting }: { data: YearlyExcess[]; weighting: string }): JSX.Element {
  const [boxRef, measured] = useElementWidth<HTMLElement>(WIDTH)
  const W = Math.max(300, measured)
  if (data.length === 0) return <div className="fq-ev-chart-empty">暂无按年数据。</div>
  const max = Math.max(0, ...data.map(item => item.excess))
  const min = Math.min(0, ...data.map(item => item.excess))
  const span = Math.max(0.01, max - min)
  const y = (value: number): number => TOP + ((max - value) / span) * (HEIGHT - TOP - BOTTOM)
  const slot = (W - LEFT - RIGHT) / data.length
  return (
    <figure className="fq-ev-chart" ref={boxRef}>
      <figcaption>按年超额收益（{weighting}，按实际覆盖月份计算复利差）</figcaption>
      {data.some(item => item.months < 12) && <p>不足整年的区间为 {data.filter(item => item.months < 12).map(item => item.firstMonth + ' 至 ' + item.lastMonth).join('、')}，未做年化。</p>}
      <svg viewBox={`0 0 ${W} ${HEIGHT}`} role="img" aria-label="按年超额收益柱状图" preserveAspectRatio="xMidYMid meet">
        <line x1={LEFT} x2={W - RIGHT} y1={y(0)} y2={y(0)} className="fq-ev-zero" />
        <text x={LEFT - 7} y={y(max) + 4} textAnchor="end">{(max * 100).toFixed(1)}%</text>
        <text x={LEFT - 7} y={y(min) + 4} textAnchor="end">{(min * 100).toFixed(1)}%</text>
        {data.map((item, index) => {
          const barWidth = Math.max(4, slot * 0.64)
          const xPos = LEFT + index * slot + (slot - barWidth) / 2
          const yPos = Math.min(y(0), y(item.excess))
          const height = Math.max(1, Math.abs(y(item.excess) - y(0)))
          return (
            <g key={item.year}>
              <rect x={xPos} y={yPos} width={barWidth} height={height} className={item.excess >= 0 ? 'fq-ev-bar-positive' : 'fq-ev-bar-negative'}>
                <title>{item.firstMonth} 至 {item.lastMonth}，{item.months} 个月，超额 {(item.excess * 100).toFixed(2)}%</title>
              </rect>
              {(data.length <= 10 || index % Math.ceil(data.length / 10) === 0) && (
                <text x={LEFT + index * slot + slot / 2} y={HEIGHT - 12} textAnchor="middle">{item.year}</text>
              )}
            </g>
          )
        })}
      </svg>
    </figure>
  )
}

export function pointsToValues(points: DatedValue[]): number[] {
  return points.map(point => point.value)
}
