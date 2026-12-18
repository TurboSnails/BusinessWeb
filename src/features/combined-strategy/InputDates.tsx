import React from 'react'
import { Link } from 'react-router-dom'
import { staleCarryText } from '../market-radar/staleCarry'
import type { CombinedStrategyFile, InputFreshness } from './types'

const STATUS: Record<string, string> = { stale: '读数较旧', discontinued: '已停更', sparse: '读数零星' }
const LAB_STALE = '/invest/strategy-lab?tab=late#lab-stale-scoring'

/** 2026-06-30 → 2026 年 6 月 30 日 */
export function isoText(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  return `${y} 年 ${m} 月 ${d} 日`
}

function rowCarry(row: InputFreshness): string | null {
  // 雷达计分项（含诊断组）超期时写明仍沿用；宏观攻守行没有 status/ageDays 这套口径
  if (row.ageDays == null && row.status !== 'stale') return null
  return staleCarryText({
    inScore: true,
    status: row.status,
    ageDays: row.ageDays,
    label: row.label,
    frequency: row.frequency,
  })
}

function Row({ row, markDiagnostic = false }: { row: InputFreshness; markDiagnostic?: boolean }): JSX.Element {
  const carry = rowCarry(row)
  const extra = [
    row.frequencyText,
    carry ?? (row.status ? STATUS[row.status] : null),
    markDiagnostic && !row.scored ? '不进入本页结论' : null,
  ].filter(Boolean).join('，')
  return (
    <li data-testid={carry ? `cs-stale-carry-${row.label}` : undefined}>
      {row.label}：{row.dateText}{extra ? `（${extra}）` : ''}
    </li>
  )
}

/**
 * 数据日期：页面日期取计分输入里最旧的一项，逐项列出（TODO 5.6）。
 * 旧数据文件没有 inputs 时退回原来的两行日期。
 */
export default function InputDates({ current }: { current: CombinedStrategyFile['current'] }): JSX.Element | null {
  const inputs = current.inputs ?? []
  const oldest = current.inputsAsOf ?? null
  if (!inputs.length) {
    if (!current.dates.length) return null
    return (
      <p className="cs-now__dates" data-testid="cs-dates">
        <span className="cs-now__dates-label">数据更新</span>
        {current.dates.map((row, i) => (
          <span key={`${row.label}-${row.date}`}>
            {i > 0 ? ' · ' : ''}{row.label} {row.date}
          </span>
        ))}
      </p>
    )
  }
  const groups = [...new Set(inputs.map(row => row.group))]
  const overdue = inputs.filter(row => row.scored && rowCarry(row))
  return (
    <details className="cs-now__dates cs-inputs" data-testid="cs-dates">
      <summary>
        <span className="cs-now__dates-label">最早计分数据</span>
        {oldest ? (
          <span data-testid="cs-inputs-asof">
            {isoText(oldest.date)}：计分项里最旧的是「{oldest.labels.join('、')}」
            {overdue.length ? (
              <span data-testid="cs-inputs-overdue">
                {' '}其中 {overdue.length} 项已超过最长沿用期，仍沿用旧值（
                <Link to={LAB_STALE}>L-118</Link>
                ）
              </span>
            ) : null}
          </span>
        ) : (
          <span>{current.dates.map(row => `${row.label} ${row.date}`).join(' · ')}</span>
        )}
        <span className="cs-inputs__more">逐项日期</span>
      </summary>
      <p className="cs-inputs__note">
        结论里用到的每项数据各有自己的日期，页面日期取其中最旧的一项，不取生成日。季度数据（家庭配置、盈利同比）要等一个多季度才发布，属正常滞后。
      </p>
      {groups.map(group => {
        const rows = inputs.filter(row => row.group === group)
        const diagnostic = rows.every(row => !row.scored)
        const mixed = !diagnostic && rows.some(row => !row.scored)
        return (
          <div key={group} className="cs-inputs__group">
            <h4 className="cs-inputs__title">
              {group}
              {diagnostic ? '（不进入本页结论）' : ''}
            </h4>
            <ul>
              {rows.map(row => <Row key={`${group}-${row.label}`} row={row} markDiagnostic={mixed} />)}
            </ul>
          </div>
        )
      })}
    </details>
  )
}
