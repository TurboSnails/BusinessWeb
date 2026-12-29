import React from 'react'
import { Details } from './ui/Details'
import { monthDay } from '../utils/monthDay'
import { glueNumbers, hasLongRun } from '../utils/plainWrap'

export type PlainTone = 'good' | 'mid' | 'bad' | 'missing'
export type PlainRow = { id: string; label: React.ReactNode; word: string; tone: PlainTone }

/** 页面最上面的大白话卡片：一句结论、要做什么、几行现状。只换说法，不参与计算 */
export default function PlainCard({ date, title, action, rows, rowsSummary, note, tone = 'mid', testId, className }: {
  date?: string | null
  title: string
  action: React.ReactNode
  rows: PlainRow[]
  rowsSummary?: string
  note?: React.ReactNode
  tone?: PlainTone
  className?: string
  testId?: string
}): JSX.Element {
  const list = <dl>{rows.map(r => <div key={r.id} data-row={r.id} data-tone={r.tone}><dt>{r.label}</dt><dd data-long={hasLongRun(r.word, 11) || undefined}>{glueNumbers(r.word)}</dd></div>)}</dl>
  return (
    <div className={className ? `plain-card ${className}` : 'plain-card'} data-tone={tone} data-testid={testId}>
      {date && <small><time className="nowrap-unit" dateTime={date}>{monthDay(date)}</time></small>}
      <h3 data-long={hasLongRun(title, 14) || undefined}>{glueNumbers(title)}</h3>
      <p className="plain-card__do"><b>要做什么：</b>{action}</p>
      {rowsSummary && rows.length ? <Details foldId="rows"><summary>{rowsSummary}</summary>{list}</Details> : list}
      {note && <p className="plain-card__history">{note}</p>}
    </div>
  )
}
