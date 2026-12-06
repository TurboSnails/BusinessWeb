// 研究中 · 总览开头：按新目标（2026-12-06）说清现在该怎么做、什么过线、什么在前推、何时判。
// 数字读「按新目标复算」数据文件（L-142），不手抄。
import React from 'react'
import { Link } from 'react-router-dom'
import { OBJECTIVE, findCandidate, pp } from './data/objective-rescore'

const line = (study: string, key: string): string => {
  const c = findCandidate(study, key)
  return `Δ年化 ${pp(c.dR)}、Δ回撤 ${pp(c.dD)}`
}

/** 正在前推、会按新目标或原规则判定的记录 */
export const FORWARD_JUDGE: { id: string; what: string; when: string }[] = [
  { id: 'L-141', what: '板块轮动 + 管理期货（L-077 K2），对持有 SPY 按新目标判', when: '2029-12 第一次判，不确定再等到 2031-12' },
  { id: 'L-086', what: '谷底回补 + 管理期货补位（L-078 R2）', when: '管理期货部分 2029-11 满 36 个月判' },
  { id: 'L-093', what: '可转债双低轮动', when: '约 2029-12 判，不确定再等到 2031-12' },
  { id: 'L-039', what: '比特币 200 日均线', when: '2029-12 一次揭盲' },
  { id: 'L-138', what: '现行 + 金融湍流时股票减半放管理期货', when: '2029-12 第一次判，不确定再等到 2031-12' },
]

export default function ObjectiveOverview(): JSX.Element {
  const n = OBJECTIVE.counts
  const v22 = findCandidate('L-007', 'v22')
  return (
    <section className="lab-overview" aria-labelledby="lab-objective-title" data-testid="lab-objective-lead">
      <h2 id="lab-objective-title" className="lab-overview__title">现在怎么做（按 2026-12-06 的新目标）</h2>
      <ol className="ss-list" data-testid="lab-objective-now">
        <li><strong>美股：</strong>照综合策略执行现行宏观攻守 v2.2，上限 100%（不再另设 80% 上限）；默认不借钱。</li>
        <li><strong>港股：</strong>用跟踪港股通高股息指数的境内 ETF 代替恒指，这是唯一进了综合排名 A 档的一项。</li>
        <li><strong>卫星：</strong>合计不超过 5%（转债双低或 ETF 择时，二选一，可以不放）；前推还没判的不投钱。</li>
      </ol>
      <p className="lab-overview__hint" data-testid="lab-objective-rule">
        <strong>新目标是什么：</strong>和一直满仓持有基准比（美股标普 500，A 股、港股本地指数），年化多出的百分点要大于最大回撤加深的百分点，年化最多少 1 个百分点；不设回撤上限，但每项都要说清 2008 级别危机里最深跌多少。
      </p>
      <p className="lab-overview__hint" data-testid="lab-objective-meets">
        <strong>现在什么过线：</strong>拿已有研究复算，{n.scorable} 个能比的候选里 {n.pass} 个过线、{n.guard} 个被年化护栏挡住、{n.fail} 个不过线。
        港股高股息（{line('L-098', 'C2')}）证据最扎实，但窗口不含 2008、那年高股息指数跌约一半。
        现行 v2.2 正好压在护栏上（按日 {pp(v22.dR)} / {pp(v22.dD)}，按月口径约少 1.2）。
        板块轮动 + 管理期货（{line('L-077', 'K2')}）、谷底回补（{line('L-078', 'R2')}）、转债双低（{line('L-093', 'C1')}）字面过线，但都要等前推；
        事后挑池、发表后衰减、近期失效或要借钱的过线项不算数。复算只是描述，原结论一条不改，新过线的写法要另写预注册、用没见过的数据检验。
      </p>
      <p className="lab-overview__hint"><strong>正在前推、什么时候判：</strong></p>
      <ul className="ss-list" data-testid="lab-objective-forward">
        {FORWARD_JUDGE.map(f => <li key={f.id}><strong>{f.id}</strong> {f.what}：{f.when}。</li>)}
      </ul>
      <p className="lab-overview__hint">
        每条策略按新目标的读数在「全部汇总」页签，分档理由在「综合排名」；仓位以<Link to="/invest/strategy">综合策略</Link>和<Link to="/invest/strategy/spec">策略说明书</Link>为准。
      </p>
    </section>
  )
}
