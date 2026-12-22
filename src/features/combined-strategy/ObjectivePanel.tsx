import React from 'react'
import { Link } from 'react-router-dom'
import { OBJECTIVE, findCandidate } from '../strategy-lab/data/objective-rescore'
import { MONTHLY_GAP_PP } from './decision'

/**
 * 标准（2026-12-06 用户确认的目标）：三句话讲目标，一句话讲现行规则压在护栏上、这意味着什么。
 * 年化差读「按新目标复算」（L-142）；现行规则的回测细节在「证据有多硬」。
 */
export default function ObjectivePanel(): JSX.Element {
  const v22 = findCandidate('L-007', 'v22')
  const cap80 = findCandidate('SPEC-CAP80', 'cap80')
  const guard = OBJECTIVE.guardrailPp

  return (
    <section className="cs-objective" id="cs-objective" aria-labelledby="cs-objective-title" data-testid="cs-objective">
      <h2 id="cs-objective-title">标准：多赚的要比多跌的多</h2>
      <ol className="cs-objective__rule" data-testid="cs-objective-rule">
        <li>拿一直满仓持有当尺子：美股比标普 500，A 股、港股比当地指数。</li>
        <li>年化多出的百分点，要大于最大回撤加深的百分点（回撤变浅算负）。</li>
        <li>年化最多少 {guard} 个百分点。回撤不设上限，但要说清 2008 那样的危机里最深跌多少。</li>
      </ol>
      <p className="cs-objective__guard" data-testid="cs-objective-guard">
        <strong>现行规则刚好压在护栏线上。</strong>
        按日算年化少 {Math.abs(v22.dR).toFixed(1)} 个百分点（扣成本从头重测是 0.9），按月算约少 {MONTHLY_GAP_PP}，已经越线。
        所以别再给它叠任何会少赚的降仓手段：比如再设一道 80% 上限，年化会少 {Math.abs(cap80.dR).toFixed(1)}。
      </p>
      <p className="cs-muted cs-small" data-testid="cs-objective-source">
        按这个标准复算过已有研究（{OBJECTIVE.ledger}，{OBJECTIVE.asOf}）。各项读数见
        <Link to="/invest/strategy-lab?tab=all">研究中</Link>，当初通过事先检验的见<Link to="/invest/verified">通过检验</Link>。
      </p>
    </section>
  )
}
