// 通过检验页 · 两道关：「检验通过」与「纳入综合策略」分开写；页签按新目标的证据分三组。
import React from 'react'
import { Details } from '../components/ui/Details'
import { Link } from 'react-router-dom'
import { planUse } from '../features/strategy-lab/data/plan-use'
import { RECHECK_AS_OF } from '../features/strategy-lab/data/rebacktest'
import { OBJECTIVE } from '../features/strategy-lab/data/objective-rescore'
import type { VerifiedItem } from './VerifiedStrategies.data'
import type { VfGroup, VfObjective } from './VerifiedStrategies.objective'

/** 页签分组名：短，放在页签行里 */
export const VF_TAB_GROUP: Record<VfGroup, string> = {
  keep: '仍值得看',
  watch: '证据待补',
  skip: '不建议照做',
}

/** 原来的建议标签的色调：管理期货与 A 股 ETF 轮动不做，其余观察 */
export const adviceTone = (id: VerifiedItem['id']): 'no' | 'wait' =>
  id === 'mf' || id === 'etf-rotation' ? 'no' : 'wait'

export function VerifiedRules({ items, issues }: {
  items: readonly (VerifiedItem & { obj: VfObjective })[]
  issues: ReadonlyMap<VerifiedItem['id'], string | null>
}): JSX.Element {
  const reviewed = items.filter(x => issues.get(x.id) === null)
  const pending = items.filter(x => issues.get(x.id) !== null)
  const used = reviewed.filter(x => planUse(x.rank).inPlan)
  const unused = reviewed.length - used.length
  const adoption = [
    used.length > 0 && `${used.map(x => x.label).join('、')}列入作者模拟方案`,
    unused > 0 && `${used.length > 0 && pending.length === 0 ? '其余 ' : ''}${unused} 项未纳入`,
    pending.length > 0 && `${pending.map(x => x.label).join('、')}的采用情况待核对`,
  ].filter(Boolean).join('，')
  return (
    <section id="vf-objective-title" className="vf-rules" aria-labelledby="vf-rules-title" data-testid="verified-objective">
      <h2 id="vf-rules-title" className="vf-rules__title">检验结果与采用情况</h2>
      <p className="vf-rules__status" data-testid="verified-objective-groups">
        <span>检验：{items.length} 项均通过原定检验</span>
        <span>采用：{adoption}</span>
        <span>历史复算 · {OBJECTIVE.asOf}，重测更新 · {RECHECK_AS_OF}</span>
      </p>
      <Details foldId="standard" className="vf-rules__more" data-testid="verified-objective-more">
        <summary>检验标准与采用条件</summary>
        <div className="vf-rules__grid">
          <div className="vf-rules__col" data-testid="verified-objective-discipline">
            <h3>① 检验通过</h3>
            <p>
              各项研究都达到了预先设定的门槛，这个结论不改。按新目标复算的读数（{OBJECTIVE.counts.scorable} 个能比的写法里 {OBJECTIVE.counts.pass} 个过线）是拿已经看过的数据算的描述，档位沿用
              <Link to="/invest/strategy-lab?tab=all#lab-ranking">综合排名</Link>（字母看回测，带「−」的是回测好但证据不足，归到证据待补）。
            </p>
          </div>
          <div className="vf-rules__col" data-testid="verified-objective-rule">
            <h3>② 纳入综合策略</h3>
            <p>
              新过线的写法要另写预注册、用没见过的数据检验后才算数。新目标：和一直满仓持有的基准比（美股是标普 500，A 股、港股是本地指数，单项研究用它替代的那个指数），年化多出的百分点要大于最大回撤加深的百分点，而且年化最多少 1 个百分点；不设回撤上限，但每项都要说清 2008 级别的危机里最深跌多少。
            </p>
          </div>
        </div>
      </Details>
    </section>
  )
}
