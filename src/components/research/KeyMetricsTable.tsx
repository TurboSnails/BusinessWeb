import React from 'react'
import { TableWrap } from '../ui'
import { displayMissing } from '../../utils/format'
import { growthText, groupMetrics, signOf, valueToneOf, type MetricFigure, type MetricGroup, type MetricRow } from './keyMetrics'

// 公司详情「关键指标」：分组数据表（行情 / 估值 / 财务 / 情景 / 研究复核 / 其他），口径与存档折叠在表下。
// 拆分规则见 keyMetrics.ts；原文全部保留在数值、变动、备注或子项里。

const MISSING = /^\[MISSING\]$/

function Value({ label, value: raw, change }: { label: string; value?: string; change?: string }): JSX.Element | null {
  if (!raw && !change) return null
  const value = raw && growthText(label, raw)
  const tone = valueToneOf(label, value)
  const chgTone = signOf(change)
  return (
    <>
      {value && (
        <span className={MISSING.test(value) ? 'cd-metrics__figure is-missing' : 'cd-metrics__figure'} data-tone={tone}>
          {displayMissing(value)}
        </span>
      )}
      {change && <span className="cd-metrics__chg" data-tone={chgTone}>{change}</span>}
    </>
  )
}

const Note = ({ text }: { text?: string }): JSX.Element => <td className="cd-metrics__note">{text ? displayMissing(text) : null}</td>

function SubRow({ parent, part }: { parent: string; part: MetricFigure }): JSX.Element {
  return (
    <tr className="cd-metrics__row is-sub">
      <th scope="row" aria-label={`${parent} · ${part.label}`}>{part.label}</th>
      <td className="num cd-metrics__value"><Value label={part.label} value={part.value} change={part.change} /></td>
      <Note text={part.note} />
    </tr>
  )
}

function Rows({ row }: { row: MetricRow }): JSX.Element {
  if (row.kind === 'text') {
    return (
      <tr className="cd-metrics__row is-text">
        <th scope="row">{row.label}</th>
        <td colSpan={2} className="cd-metrics__text">{row.note ? displayMissing(row.note) : '—'}</td>
      </tr>
    )
  }
  const hasValue = Boolean(row.value || row.change)
  return (
    <>
      <tr className={hasValue ? 'cd-metrics__row' : 'cd-metrics__row is-parent'}>
        <th scope="row">{row.label}</th>
        <td className="num cd-metrics__value"><Value label={row.label} value={row.value} change={row.change} /></td>
        <Note text={row.note} />
      </tr>
      {row.parts.map((p, i) => <SubRow key={`${p.label}-${i}`} parent={row.label} part={p} />)}
    </>
  )
}

function GroupBody({ group, head }: { group: MetricGroup; head: boolean }): JSX.Element {
  return (
    <tbody className="cd-metrics__group" data-group={group.id}>
      {head && (
        <tr className="cd-metrics__group-head">
          <th colSpan={3} scope="colgroup">{group.title}</th>
        </tr>
      )}
      {group.rows.map((r, i) => <Rows key={`${r.label}-${i}`} row={r} />)}
    </tbody>
  )
}

function Table({ label, groups, archive }: { label: string; groups: MetricGroup[]; archive?: boolean }): JSX.Element {
  return (
    <TableWrap label={label} className="cd-metrics__wrap">
      <table className={archive ? 'ui-table cd-metrics__table is-archive' : 'ui-table cd-metrics__table'}>
        <thead>
          {archive ? (
            <tr>
              <th scope="col">项目</th>
              <th scope="col" colSpan={2}>原文</th>
            </tr>
          ) : (
            <tr>
              <th scope="col">指标</th>
              <th scope="col" className="num">数值</th>
              <th scope="col">口径与备注</th>
            </tr>
          )}
        </thead>
        {groups.map(g => <GroupBody key={g.id} group={g} head={!archive} />)}
      </table>
    </TableWrap>
  )
}

export default function KeyMetricsTable({ metrics, market }: { metrics: readonly (readonly [string, string])[]; market: string }): JSX.Element {
  const groups = groupMetrics(metrics)
  const main = groups.filter(g => g.id !== 'archive')
  const archive = groups.find(g => g.id === 'archive')
  return (
    <div className="cd-metrics" data-market={market}>
      {main.length > 0 && <Table label="关键指标表" groups={main} />}
      {archive && (
        <details className="cd-metrics__archive">
          <summary className="cd-metrics__summary">
            口径与存档 · {archive.rows.length} 项<span className="cd-metrics__hint">行情核验、供应商时点、上轮研究口径</span>
          </summary>
          <Table label="口径与存档" groups={[archive]} archive />
        </details>
      )}
    </div>
  )
}
