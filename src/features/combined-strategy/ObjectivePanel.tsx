import React from 'react'
import { Link } from 'react-router-dom'
import { OBJECTIVE, ddPct, findCandidate } from '../strategy-lab/data/objective-rescore'
import { formatPct1 } from './labels'
import type { CombinedStrategyFile } from './types'

/**
 * 目标（2026-12-06 用户确认）与现行规则是否满足它。
 * 年化 / 回撤差读「按新目标复算」（L-142）；最深回撤出在哪一段读回撤主口径表，不手抄。
 */
export default function ObjectivePanel({ data }: { data: CombinedStrategyFile }): JSX.Element {
  const v22 = findCandidate('L-007', 'v22')
  const cap80 = findCandidate('SPEC-CAP80', 'cap80')
  const strategy = data.caliber?.rows?.find(row => row.id === 'strategy')
  const buyhold = data.caliber?.rows?.find(row => row.id === 'buyhold')
  const worst = strategy ? formatPct1(strategy.maxDd) : ddPct(v22.mdd)
  const worstWhen = strategy?.period ?? '2020 年 2 月至 3 月'
  // 整段最深那次不在 2008 时，2008 那次一定更浅
  const not2008 = !/2008|2009/.test(worstWhen)

  return (
    <section className="cs-objective" id="cs-objective" aria-labelledby="cs-objective-title" data-testid="cs-objective">
      <h2 id="cs-objective-title">目标：跑赢一直持有，少跌得比少赚的多</h2>
      <p className="cs-lead" data-testid="cs-objective-rule">
        和一直满仓持有标普 500 比：年化多出的百分点要大于最大回撤加深的百分点（回撤变浅记负），而且年化最多比它少 1 个百分点；
        不设回撤上限，但要说清 2008 级别的危机里最深跌多少。
      </p>
      <ul className="cs-objective__facts" data-testid="cs-objective-facts">
        <li>
          <strong>现行规则满足，但压在护栏上：</strong>
          1973 年以来年化 {v22.cagr.toFixed(1)}%、最深 {ddPct(v22.mdd)}，一直持有标普 {v22.hold.cagr.toFixed(1)}% / {ddPct(v22.hold.mdd)}；
          年化少 {Math.abs(v22.dR).toFixed(1)} 个百分点、回撤浅 {Math.abs(v22.dD).toFixed(1)} 个百分点，过线。
          但离「最多少 1 个百分点」只差 {(OBJECTIVE.guardrailPp + v22.dR).toFixed(1)}，按月记账的研究里约少 1.2、会越过护栏，所以按「刚好够格」看待。
        </li>
        <li>
          <strong>按建议不设上限（100%）：</strong>
          美股这部分钱照档位满额执行。自己再设一道上限（例如 80%），回撤会更浅（最深 {ddPct(cap80.mdd)}），但年化比一直持有少 {Math.abs(cap80.dR).toFixed(1)} 个百分点、越过护栏，所以不再建议。
        </li>
        <li data-testid="cs-objective-worst">
          <strong>最坏的时候：</strong>
          按每天净值，最深一次是 {worst}（{worstWhen}）{buyhold ? `，一直持有标普最深 ${formatPct1(buyhold.maxDd)}（${buyhold.period ?? '2008 年'}）` : ''}。
          {not2008 ? '2008 年那次本规则跌得比这浅。' : ''}
          要按这个深度准备：资金放 5 年以上，中途不卖。
        </li>
      </ul>
      <p className="cs-muted">
        各项研究按这个目标的读数见<Link to="/invest/strategy-lab?tab=summary">研究中 · 全部汇总</Link>与<Link to="/invest/strategy-lab?tab=rank">综合排名</Link>；
        通过事先检验、但没写进规则的见<Link to="/invest/verified">通过检验</Link>。
      </p>
    </section>
  )
}
