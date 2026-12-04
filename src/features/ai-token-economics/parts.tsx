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

export interface LadderRow {
  label: string
  multiple: number
  detail: string
  /** 所在层：需求 / 模型与中间层 / 云与算力 */
  layer: string
  /** 口径：同比、按时长折算成一年、披露的下限 */
  basis: '同比' | '折年' | '下限'
  /** 近期走势的补充（如「近两个月持平」），提醒年度倍数掩盖的变化 */
  recent?: string
}

/**
 * 增速阶梯：每行一条横条，长度按「一年后是一年前的几倍」取对数，1 倍 = 没增长。
 * 用 HTML 画，手机上字号不随缩放变小；按层分组，行尾标口径与近期走势。
 */
export function GrowthLadder({ title, rows, note }: { title: string; rows: LadderRow[]; note?: React.ReactNode }): JSX.Element {
  const max = Math.max(2, ...rows.map(r => r.multiple))
  const width = (m: number) => Math.max(1.5, Math.log(Math.max(1, m)) / Math.log(max) * 100)
  const layers = [...new Set(rows.map(r => r.layer))]
  return (
    <figure className="ate-ladder" aria-label={`${title}：${rows.map(r => `${r.label} ${pctSigned(r.multiple - 1)}`).join('；')}`}>
      <figcaption>{title}<small> · 横条按倍数取对数，1 倍 = 没增长</small></figcaption>
      {layers.map((layer, li) => (
        <div className="ate-ladder__group" key={layer} data-layer={li}>
          <p className="ate-ladder__layer">{layer}</p>
          <ul>{rows.filter(r => r.layer === layer).map(r => (
            <li key={r.label} title={r.detail}>
              <span className="ate-ladder__label">{r.label}</span>
              <span className="ate-ladder__track"><svg className="ate-ladder__bar" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><rect width={width(r.multiple)} height="10" rx="1" /></svg></span>
              <span className="ate-ladder__value">{pctSigned(r.multiple - 1)}<small>{r.basis}</small></span>
              {r.recent && <span className="ate-ladder__recent">{r.recent}</span>}
            </li>
          ))}</ul>
        </div>
      ))}
      {note && <figcaption className="ate-ladder__note">{note}</figcaption>}
    </figure>
  )
}
