import React from 'react'
import { glueNumbers, hasLongRun } from '../utils/plainWrap'
import '../styles/plain-card.css'

export type PlainTone = 'good' | 'mid' | 'bad' | 'missing'
export type PlainRow = { id: string; label: React.ReactNode; word: string; tone: PlainTone }

/** 页面最上面的大白话卡片：一句结论、要做什么、几行现状。只换说法，不参与计算 */
export default function PlainCard({ title, action, rows, note, tone = 'mid', testId }: {
  title: string
  action: React.ReactNode
  rows: PlainRow[]
  note?: React.ReactNode
  tone?: PlainTone
  testId?: string
}): JSX.Element {
  return (
    <div className="plain-card" data-tone={tone} data-testid={testId}>
      <h3 data-long={hasLongRun(title, 14) || undefined}>{glueNumbers(title)}</h3>
      <p className="plain-card__do"><b>要做什么：</b>{action}</p>
      <dl>{rows.map(r => <div key={r.id} data-tone={r.tone}><dt>{r.label}</dt><dd data-long={hasLongRun(r.word, 11) || undefined}>{glueNumbers(r.word)}</dd></div>)}</dl>
      {note && <p className="plain-card__history">{note}</p>}
    </div>
  )
}
