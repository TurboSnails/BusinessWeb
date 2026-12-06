import React from 'react'
import { useElementWidth } from '../../hooks/useElementWidth'

export interface Bar { label: string; value: number; tone?: 'a' | 'b' | 'c' }

/**
 * 横向条形图：以 0 为轴，正负向两侧延伸。标签、条、数值各占一列（HTML 网格），窄屏不缩字、不重叠；
 * 条本身是拉伸的 SVG（不用内联样式），仅用 CSS 类上色。
 */
export default function BarChart({ title, bars, format, unit }: { title: string; bars: Bar[]; format: (v: number) => string; unit?: string }): JSX.Element {
  const lo = Math.min(0, ...bars.map(b => b.value)), hi = Math.max(0, ...bars.map(b => b.value))
  const span = hi - lo || 1
  const x = (v: number) => (v - lo) / span * 100
  const zero = x(0)
  return (
    <figure className="ate-hbar">
      <figcaption>{title}{unit && <small>{unit}</small>}</figcaption>
      <ul aria-label={`${title}：${bars.map(b => `${b.label} ${format(b.value)}`).join('；')}`}>
        {bars.map(b => {
          const x1 = Math.min(zero, x(b.value)), w = Math.max(0.6, Math.abs(x(b.value) - zero))
          return <li key={b.label} className={`ate-hbar__row ate-chart__bar--${b.tone ?? 'a'}`}>
            <span className="ate-hbar__label">{b.label}</span>
            <svg className="ate-hbar__track" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
              <rect x={x1} y={1} width={w} height={8} rx={0.6} />
              <line className="ate-chart__axis" x1={zero} x2={zero} y1={0} y2={10} vectorEffect="non-scaling-stroke" />
            </svg>
            <span className="ate-hbar__value" data-sign={b.value < 0 ? 'neg' : 'pos'}>{format(b.value)}</span>
          </li>
        })}
      </ul>
    </figure>
  )
}

const PAIR_FALLBACK_W = 640

/** 前后对比的分组竖条图 */
export function PairChart({ title, groups, unit, format, legend = ['前', '后'] }: { title: string; groups: Array<{ label: string; before: number; after: number }>; unit?: string; format: (v: number) => string; legend?: [string, string] }): JSX.Element {
  const [boxRef, measured] = useElementWidth<HTMLElement>(PAIR_FALLBACK_W)
  const width = Math.max(300, measured), height = 260, left = 20, bottom = 44, top = 24
  const max = Math.max(...groups.flatMap(g => [g.before, g.after])) * 1.15
  const plotH = height - top - bottom
  const slot = (width - left * 2) / groups.length
  const barW = Math.min(54, slot / 3)
  const y = (v: number) => top + (1 - v / max) * plotH
  return (
    <figure className="ate-chart" ref={boxRef}>
      <figcaption>{title}{unit && <small>{unit}</small>}</figcaption>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${title}：${groups.map(g => `${g.label} ${format(g.before)} → ${format(g.after)}`).join('；')}`}>
        <line className="ate-chart__axis" x1={left} x2={width - left} y1={y(0)} y2={y(0)} />
        {groups.map((g, i) => {
          const cx = left + slot * (i + .5)
          return <g key={g.label}>
            <g className="ate-chart__bar ate-chart__bar--b"><rect x={cx - barW - 3} y={y(g.before)} width={barW} height={y(0) - y(g.before)} rx="2" /><text className="ate-chart__value" x={cx - barW / 2 - 3} y={y(g.before) - 6} textAnchor="middle">{format(g.before)}</text></g>
            <g className="ate-chart__bar ate-chart__bar--a"><rect x={cx + 3} y={y(g.after)} width={barW} height={y(0) - y(g.after)} rx="2" /><text className="ate-chart__value" x={cx + barW / 2 + 3} y={y(g.after) - 6} textAnchor="middle">{format(g.after)}</text></g>
            <text className="ate-chart__label" x={cx} y={height - 24} textAnchor="middle">{g.label}</text>
          </g>
        })}
      </svg>
      <p className="ate-legend"><span className="ate-swatch ate-swatch--b" />{legend[0]}<span className="ate-swatch ate-swatch--a" />{legend[1]}</p>
    </figure>
  )
}
