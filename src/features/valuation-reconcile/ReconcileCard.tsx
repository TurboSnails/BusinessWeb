// 公司页「估值对账」：各估值来源、相对现价、计权与离散度；方向相反或分歧过大时明确标出、不合成单一估值。
import React from 'react'
import { Badge, Callout, Card, TableWrap } from '../../components/ui'
import { GRADE_LABEL, type Reconciliation } from './reconcile'

const fmt = (n: number): string => n.toLocaleString('en-US', { maximumFractionDigits: 2 })
const pct = (v: number): string => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(1)}%`
const SIDE = { above: '高于现价', below: '低于现价', near: '接近现价' } as const
const TONE = { none: 'muted', single: 'neutral', consistent: 'accent', spread: 'warm', wide: 'warm', conflict: 'down' } as const

export default function ReconcileCard({ rec, id = 'cd-reconcile' }: { rec: Reconciliation; id?: string }): JSX.Element | null {
  if (!rec.sources.length) return null
  const warn = rec.grade === 'conflict' || rec.grade === 'wide'
  return (
    <Card id={id} title="估值对账">
      <p className="rn-text">
        <Badge tone={TONE[rec.grade]}>{GRADE_LABEL[rec.grade]}</Badge>
        {rec.confidence && <> 合成可信度：{rec.confidence === 'high' ? '高' : rec.confidence === 'medium' ? '中' : '低'}</>}
        {rec.dispersion != null && <> · 离散度 {rec.dispersion.toFixed(2)} 倍（最高 ÷ 最低）</>}
      </p>
      {warn
        ? <Callout tone={rec.grade === 'conflict' ? 'danger' : 'warn'} title={rec.grade === 'conflict' ? '一个在现价上、一个在现价下' : '分歧过大'}>{rec.summary}</Callout>
        : <p className="rn-text">{rec.summary}</p>}
      <TableWrap label="估值来源">
        <table className="ui-table rn-table rn-table--top">
          <thead><tr><th scope="col">来源</th><th scope="col">基准（区间）</th><th scope="col">相对现价</th><th scope="col">权重</th><th scope="col">说明</th></tr></thead>
          <tbody>{rec.sources.map(s => (
            <tr key={s.kind}>
              <td className="rn-nowrap">{s.label}</td>
              <td className="rn-nowrap">{s.currency ?? ''} {fmt(s.base)}{s.low != null && s.high != null ? `（${fmt(s.low)}–${fmt(s.high)}）` : ''}</td>
              <td className="rn-nowrap">{s.change != null && s.side ? `${SIDE[s.side]} ${pct(s.change)}` : '—'}</td>
              <td className="rn-nowrap">{s.weight > 0 ? `${Math.round(s.weight * 100)}%` : '不计权'}</td>
              <td>{[s.excluded, s.detail, s.asOf ? `估值日 ${s.asOf}` : '估值日期缺失', s.credibility ? `模型可信度${s.credibility === 'high' ? '高' : s.credibility === 'medium' ? '中' : '低'}` : null].filter(Boolean).join('；')}</td>
            </tr>
          ))}</tbody>
        </table>
      </TableWrap>
      <p className="rn-footnote">各方法等权，按模型可信度（高 1 / 中 0.7 / 低 0.3）与估值日期（缺失 ×0.7、超过一年 ×0.5）调整；同类方法只取一个（{rec.sources.some(s => s.kind === 'note-scenarios') ? '专题笔记情景优先于研究估值，' : ''}{rec.sources.some(s => s.kind === 'research-scenarios') ? '研究估值优先于原研究情景，' : ''}本人 DCF 优先于自动 DCF）。离散度 ≤ 1.3 倍算一致，1.3–2 倍降一档，超过 2 倍或方向相反不合成单一估值。现价{rec.price != null ? ` ${rec.currency ?? ''} ${fmt(rec.price)}` : '缺失，只看离散度'}。</p>
    </Card>
  )
}
