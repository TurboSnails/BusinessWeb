import React from 'react'
import { Callout, Card, TableWrap } from './ui'
import type { Direction, Signal, SignalSummary as Summary } from '../features/signals/companySignals'
import { OWN_STAGE, RESEARCH_STAGE, type OwnStage, type ResearchStage } from '../features/signals/maturity'
import '../styles/research.css'

const DIRECTION: Record<string, { label: string; className: string }> = {
  '1': { label: '看着不错', className: 'sig-dir is-pos' },
  '0': { label: '一般', className: 'sig-dir is-neutral' },
  '-1': { label: '要小心', className: 'sig-dir is-neg' },
  null: { label: '不算数', className: 'sig-dir is-none' },
}
const dir = (d: Direction) => DIRECTION[String(d)]

// 追加分歧后，原有「没有互相打架 / 都说一般」的说明不再成立
const NO_CONFLICT_NOTE = /没有互相打架|都说一般/

/**
 * 公司页顶部：各信号的结论、依据与方向，方向相反时列出分歧。
 * sources：每行比较所用的数据来源（如「原研究情景 · 2026-09-30」），写在信号名下；
 * extraConflicts：页面层发现的其他分歧（如综合估值与原研究情景方向相反），复用同一「说法不一样」提示。
 * disclosures：被覆盖、不参与判断的原数据（如专题笔记覆盖的原研究情景），各一行小字。
 */
export default function SignalSummary({ summary, stage, own, sources, extraConflicts, disclosures }: {
  summary: Summary
  stage: ResearchStage
  own: OwnStage
  sources?: Partial<Record<Signal['id'], string>>
  extraConflicts?: string[]
  disclosures?: string[]
}): JSX.Element {
  const extra = (extraConflicts ?? []).filter(Boolean)
  const conflicts = [...summary.conflicts, ...extra]
  const notes = extra.length ? summary.notes.filter(n => !NO_CONFLICT_NOTE.test(n)) : summary.notes
  return (
    <Card title="几种算法比一比" className="rn-card sig-card">
      <p className="sig-maturity">
        <span title={RESEARCH_STAGE[stage].desc}>研究做到 <strong>{RESEARCH_STAGE[stage].label}</strong></span>
        <span>我自己 <strong className={own === 'recorded' ? 'is-done' : undefined}>{OWN_STAGE[own]}</strong></span>
        {own !== 'recorded' && <span className="sig-maturity__hint">想买之前，先自己算一遍、写下理由</span>}
      </p>
      <TableWrap label="几种算法比一比">
        <table className="ui-table sig-table">
          <thead><tr>{['算法', '结果', '说法', '怎么来的'].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>
            {summary.signals.map(s => (
              <tr key={s.id}>
                <th scope="row">
                  {s.label}
                  {sources?.[s.id] && <><br /><small className="sig-source">{sources[s.id]}</small></>}
                </th>
                <td><strong>{s.verdict}</strong></td>
                <td><span className={dir(s.direction).className}>{dir(s.direction).label}</span></td>
                <td className="sig-detail">{s.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      {conflicts.map(c => <Callout key={c} tone="warn" title="说法不一样" className="sig-callout">{c}</Callout>)}
      {notes.map(n => <p key={n} className="rn-footnote">{n}</p>)}
      {(disclosures ?? []).filter(Boolean).map(d => <p key={d} className="rn-footnote sig-disclosure">{d}</p>)}
      <details className="sig-rules">
        <summary>「看着不错」「要小心」是怎么判的</summary>
        <p className="rn-footnote">按正常情况估：比现价高 15% 以上、而且往上的空间至少是往下的两倍，算「看着不错」；比现价低 5% 以上，算「要小心」。按现金流算：合理价比现价高出四分之一以上（安全边际 20%）算「看着不错」，明显低于现价算「要小心」；算出来不到现价一半、超过两倍，或把握太低，就不算数。公司类型：看它在同类公司里值不值得关注。写在最近一次财报之前的看法和估价只作参考，不算数。这张表只帮你看出哪里说法不一样，不是买卖建议。</p>
      </details>
    </Card>
  )
}
