import React from 'react'
import { COMMENTARY, sourcesOf, type IndustryPoint } from './industry'

/** 十亿美元 → 「xx 亿」；≥ 1 万亿写「x.x 万亿」 */
export function yi(billion: number): string {
  const y = billion * 10
  if (Math.abs(y) >= 10000) return `${(y / 10000).toFixed(y >= 100000 ? 0 : 2).replace(/\.?0+$/, '')} 万亿`
  const a = Math.abs(y)
  return `${(a >= 100 ? y.toFixed(0) : a >= 10 ? y.toFixed(a % 1 ? 1 : 0) : y.toFixed(1)).replace('-', '−')} 亿`
}
export const pctSigned = (v: number | undefined, digits = 0): string => v === undefined || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : '−'}${(Math.abs(v) * 100).toFixed(digits)}%`
export const pctPlain = (v: number, digits = 0): string => `${v.toFixed(digits)}%`
export const times = (v: number): string => `${v >= 10 ? v.toFixed(0) : v.toFixed(1)} 倍`
export const ymd = (t: string): string => `${t.slice(0, 4)} 年 ${Number(t.slice(5, 7))} 月`

export interface Kpi { label: string; value: string; sub?: string }

/** 一排关键数字 */
export function Kpis({ items, label }: { items: Kpi[]; label: string }): JSX.Element {
  return (
    <dl className="ate-kpis" aria-label={label}>
      {items.map(k => <div key={k.label}><dt>{k.label}</dt><dd>{k.value}</dd>{k.sub && <dd className="ate-kpis__sub">{k.sub}</dd>}</div>)}
    </dl>
  )
}

/** 某几家公司的数字出处，折叠显示 */
export function SourceDetails({ entities, title = '本页数字的出处' }: { entities: string[]; title?: string }): JSX.Element {
  const list = sourcesOf(entities)
  return (
    <details className="ate-sources">
      <summary>{title}（{list.length} 条）</summary>
      <ul className="ate-src-list">{list.map((p, i) => (
        <li key={`${p.entity}${p.metric}${p.date}${i}`}>{p.entity} · {p.metric} · {p.period ?? p.date}：{fmtValue(p)}{p.kind === 'guidance' && '（指引）'}，{p.outlet}（{p.sourceType}）{p.note && `。${p.note}`}{p.url && <> · <a href={p.url} target="_blank" rel="noopener noreferrer">原文</a></>}</li>
      ))}</ul>
    </details>
  )
}

export function fmtValue(p: Pick<IndustryPoint, 'value' | 'unit'>): string {
  if (p.unit === '十亿美元') return `${yi(p.value)}美元`
  if (p.unit === '十亿元') return `${yi(p.value)}元`
  if (p.unit === '%') return `${p.value}%`
  return `${p.value} ${p.unit}`
}

/** 管理层与媒体的定性表述 */
export function CommentaryList({ entities, limit = 8 }: { entities: string[]; limit?: number }): JSX.Element | null {
  const list = COMMENTARY.filter(c => entities.some(e => c.entity.includes(e))).slice(0, limit)
  if (!list.length) return null
  return (
    <ul className="ate-commentary">{list.map((c, i) => (
      <li key={`${c.entity}${c.date}${i}`}><time dateTime={c.date}>{c.date}</time> <b>{c.entity}</b>：{c.point}{c.url && <> <a href={c.url} target="_blank" rel="noopener noreferrer">出处</a></>}</li>
    ))}</ul>
  )
}

export interface LadderRow { label: string; multiple: number; detail: string; tone?: 'a' | 'b' | 'c' }

/**
 * 增速阶梯：横轴是「一年后是一年前的几倍」，对数刻度，1 倍 = 没增长。
 * 跨度从 +30% 到十几倍都能放下；每行右侧写同比与口径。
 */
export function GrowthLadder({ title, rows, unit }: { title: string; rows: LadderRow[]; unit?: string }): JSX.Element {
  const width = 640, rowH = 34, left = 170, right = 72, top = 22
  const height = top + rows.length * rowH + 8
  const max = Math.max(2, ...rows.map(r => r.multiple)) * 1.15
  const lx = (m: number) => left + Math.log(Math.max(1, m)) / Math.log(max) * (width - left - right)
  const ticks = [1, 1.5, 2, 3, 5, 10, 20].filter(t => t <= max)
  return (
    <figure className="ate-chart">
      <figcaption>{title}{unit && <small>{unit}</small>}</figcaption>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${title}：${rows.map(r => `${r.label} ${pctSigned(r.multiple - 1)}`).join('；')}`}>
        {ticks.map(t => <g key={t}><line className="ate-chart__axis" x1={lx(t)} x2={lx(t)} y1={top - 4} y2={height - 8} /><text className="ate-chart__value" x={lx(t)} y={12} textAnchor="middle">{t === 1 ? '持平' : `${t}×`}</text></g>)}
        {rows.map((r, i) => {
          const y = top + i * rowH
          const w = Math.max(2, lx(r.multiple) - lx(1))
          return <g key={r.label} className={`ate-chart__bar ate-chart__bar--${r.tone ?? 'a'}`}>
            <text className="ate-chart__label" x={left - 10} y={y + rowH / 2 + 4} textAnchor="end">{r.label}</text>
            <rect x={lx(1)} y={y + 6} width={w} height={rowH - 14} rx="2" />
            <text className="ate-chart__value" x={lx(1) + w + 8} y={y + rowH / 2 + 4}>{pctSigned(r.multiple - 1)}</text>
          </g>
        })}
      </svg>
      <ul className="ate-ladder-notes">{rows.map(r => <li key={r.label}><b>{r.label}</b>：{r.detail}</li>)}</ul>
    </figure>
  )
}
