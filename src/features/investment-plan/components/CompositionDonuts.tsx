// 研究持仓构成：按主题 / 波动档位 / 资产类型三个环形图（宽屏并排，窄屏上下排）。SVG 弧线手画，颜色走 CSS 变量。
// 悬停切片或图例行高亮该片；图例行是按钮，键盘 Tab 到上面同样高亮。
import React, { useState } from 'react'
import { COMPOSITION_VIEW_LABEL, COMPOSITION_VIEWS, type CompositionView, type Slice } from '../composition'

const SIZE = 160
const R_OUT = 76
const R_IN = 48

const usd = (v: number): string => `$${Math.round(v).toLocaleString('en-US')}`

/** 环形切片路径（从 12 点钟方向顺时针）；整圈拆成两段半圆 */
export function arcPath(start: number, end: number, rOut = R_OUT, rIn = R_IN, c = SIZE / 2): string {
  if (end - start >= 0.9999) return `${arcPath(start, start + 0.5, rOut, rIn, c)}${arcPath(start + 0.5, end, rOut, rIn, c)}`
  const a0 = start * 2 * Math.PI - Math.PI / 2
  const a1 = end * 2 * Math.PI - Math.PI / 2
  const large = end - start > 0.5 ? 1 : 0
  const p = (r: number, a: number): string => `${(c + r * Math.cos(a)).toFixed(2)},${(c + r * Math.sin(a)).toFixed(2)}`
  return `M${p(rOut, a0)}A${rOut},${rOut} 0 ${large} 1 ${p(rOut, a1)}L${p(rIn, a1)}A${rIn},${rIn} 0 ${large} 0 ${p(rIn, a0)}Z`
}

function Donut({ view, slices }: { view: CompositionView; slices: Slice[] }): JSX.Element {
  const [hot, setHot] = useState<string | null>(null)
  const title = COMPOSITION_VIEW_LABEL[view]
  let acc = 0
  const arcs = slices.map(s => {
    const a = { s, d: arcPath(acc, acc + s.share) }
    acc += s.share
    return a
  })
  const focus = hot ? slices.find(s => s.key === hot) : null
  return (
    <figure className="ip-donut" data-testid={`ip-donut-${view}`} data-hot={hot ?? undefined}>
      <figcaption className="ip-donut__title">{title}</figcaption>
      <div className="ip-donut__body">
        <svg
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          className="ip-donut__svg"
          role="img"
          aria-label={`${title}：${slices.map(s => `${s.label} ${s.pctText}%`).join('，')}`}
          onPointerLeave={() => setHot(null)}
        >
          {arcs.map(({ s, d }) => (
            <path
              key={s.key}
              d={d}
              className={`ip-donut__arc ip-cat ip-cat--${s.tone}`}
              data-dim={hot && hot !== s.key ? 'true' : undefined}
              onPointerEnter={() => setHot(s.key)}
              onPointerDown={() => setHot(s.key)}
            />
          ))}
          <text x={SIZE / 2} y={SIZE / 2 - 2} textAnchor="middle" className="ip-donut__center">
            {focus ? `${focus.pctText}%` : `${slices.length} 类`}
          </text>
          <text x={SIZE / 2} y={SIZE / 2 + 16} textAnchor="middle" className="ip-donut__center-sub">
            {focus ? (focus.label.length > 6 ? `${focus.label.slice(0, 6)}…` : focus.label) : '合计 100%'}
          </text>
        </svg>
        <ul className="ip-donut__legend">
          {slices.map(s => (
            <li key={s.key}>
              <button
                type="button"
                className="ip-donut__item"
                aria-pressed={hot === s.key}
                data-dim={hot && hot !== s.key ? 'true' : undefined}
                onMouseEnter={() => setHot(s.key)}
                onMouseLeave={() => setHot(null)}
                onFocus={() => setHot(s.key)}
                onBlur={() => setHot(null)}
                onClick={() => setHot(h => (h === s.key ? null : s.key))}
                title={s.members.length > 1 ? `含：${s.members.join('、')}` : undefined}
              >
                <span className={`ip-donut__swatch ip-cat ip-cat--${s.tone}`} aria-hidden="true" />
                <span className="ip-donut__name">{s.label}</span>
                <span className="ip-num">{s.pctText}%</span>
                <span className="ip-num ip-donut__usd">{usd(s.usd)}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </figure>
  )
}

export function CompositionDonuts({ slices }: { slices: Record<CompositionView, Slice[]> }): JSX.Element {
  return (
    <div className="ip-donuts">
      {COMPOSITION_VIEWS.map(v => (
        <Donut key={v} view={v} slices={slices[v]} />
      ))}
    </div>
  )
}
