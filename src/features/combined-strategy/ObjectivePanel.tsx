import React from 'react'
import { Link } from 'react-router-dom'
import PlainFold from '../../components/PlainFold'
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
    <PlainFold id="cs-objective" className="cs-objective" testId="cs-objective" title="怎么算一条好规则"
      plain="多赚的要比多跌的多，每年也不能少赚太多。现在这条规则刚好及格。">
      <ol className="cs-objective__rule" data-testid="cs-objective-rule">
        <li>和「什么都不做，一直拿着」比：美股比标普 500，A 股、港股比当地指数。</li>
        <li>每年多赚的，要比最惨时多跌的更多。跌得少也算好处。</li>
        <li>每年最多少赚 {guard} 个百分点。跌多深不设上限，但要说清遇到 2008 年那样会跌多少。</li>
      </ol>
      <p className="cs-objective__guard" data-testid="cs-objective-guard">
        <strong>现在用的规则刚好压在及格线上。</strong>
        按每天算，每年少赚 {Math.abs(v22.dR).toFixed(1)} 个百分点（扣掉成本是 0.9）；按每月算约少 {MONTHLY_GAP_PP}，已经不及格。
        所以别再加会少赚的规矩：比如再限制股票最多 80%，每年就少赚 {Math.abs(cap80.dR).toFixed(1)} 个百分点。
      </p>
      <p className="cs-muted cs-small" data-testid="cs-objective-source">
        做过的研究都按这个标准重算过（{OBJECTIVE.ledger}，{OBJECTIVE.asOf}）。每项成绩见
        <Link to="/invest/strategy-lab?tab=all">研究中</Link>，当初通过事先检验的见<Link to="/invest/verified">通过检验</Link>。
      </p>
    </PlainFold>
  )
}
