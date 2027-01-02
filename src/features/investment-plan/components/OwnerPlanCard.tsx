// /invest/my-rules「这笔钱怎么分」：作者 2026-12-22 采用的分配方案。比例和历史数字在 ownerPlan.ts，③④的本月读数用页面已经取到的规则数据。
import React from 'react'
import { Details } from '../../../components/ui/Details'
import { Link } from 'react-router-dom'
import { PLAN_CRASH_2008 } from '../../combined-strategy/labels'
import { TableWrap } from '../../../components/ui'
import { pp } from '../../strategy-lab/data/objective-rescore'
import { MONTHLY_SHARE, OWNER_PLAN, OWNER_PLAN_AS_OF, PLAN_LONG_WINDOWS_NOTE, PLAN_SHORT_WINDOW_NOTE, PLAN_WINDOWS, planPass, refillSplit } from '../ownerPlan'
import { shouldHold } from '../broadSignals'
import { DOMESTIC_TABLE } from '../domesticProgress'
import { allowSimulation, reviewMessage } from '../../strategy-guide/forwardEvidence'
import { refillGap, type useRuleReadings } from './OwnerRulesCard'

const level = ([cagr, mdd]: readonly [number, number]): string => `${cagr.toFixed(2)}% / −${Math.abs(mdd).toFixed(1)}%`
const gap = (d: readonly [number, number]): string => `${pp(d[0])} / ${pp(d[1]).slice(0, -1)} ${planPass(d) ? '过' : '不过'}`

export function OwnerPlanCard({ readings }: { readings: Pick<ReturnType<typeof useRuleReadings>, 'signals' | 'refill' | 'broad' | 'reviews' | 'entry' | 'issues'> & { started?: boolean; periodNotice?: string | null } }): JSX.Element {
  const { signals, refill, broad, reviews, entry } = readings
  if (readings.issues.plan) return (
    <section className="ip-owner-plan" aria-labelledby="ip-owner-plan-title" data-testid="ip-owner-plan">
      <div className="rules-head"><h2 id="ip-owner-plan-title" className="ip-h2">这笔钱怎么分</h2></div>
      <p role="status">暂停展示方案配置。{readings.issues.plan}。</p>
      <p><Link to="/invest/strategy-lab?tab=search&q=%3DL-157">查阅原研究与复算记录</Link> · <Link to={DOMESTIC_TABLE}>查看境内成交记录</Link></p>
    </section>
  )
  const stale = (id: string): boolean => signals.find(s => s.id === id)?.tone === 'muted'
  const gapText = refill?.next ? refillGap(refill) : readings.periodNotice
  const month = refill?.next?.t
  const allocation = refill?.next ? refillSplit(refill.next.R2) : ''
  const now: Record<string, string> = {
    'us-hold': '一直持有标普 500',
    'us-refill': !allowSimulation(reviews.refill) ? (gapText || '等本月读数') + '。' + reviewMessage(reviews.refill) : gapText ||
      (month && !stale('rule-refill') ? `${month.slice(0, 4)} 年 ${Number(month.slice(5))} 月，这 ${MONTHLY_SHARE}% 仅模拟分配为${allocation}。` : '等本月读数'),
    cbond: allowSimulation(reviews.cbond) ? entry.action : reviewMessage(reviews.cbond) + '。持仓先查强赎与信用风险。',
    'cn-lowvol': '一直持有',
    'cn-broad': broad && !stale('rule-broad') ? `${broad.asOf}：${broad.items.length} 只里按规则该拿着 ${broad.items.filter(shouldHold).length} 只` : '等最新信号',
  }
  return (
    <section className="ip-owner-plan" aria-labelledby="ip-owner-plan-title" data-testid="ip-owner-plan">
      <div className="rules-head"><h2 id="ip-owner-plan-title" className="ip-h2">这笔钱怎么分</h2></div>
      <p className="ip-muted">{OWNER_PLAN_AS_OF} 采用，只管按策略管理的那部分钱，不涉及现有个股{!readings.started && '，也还没有按它下单'}。原方案从 2028 年 1 月起每年核对一次比例。前推待核实的部分暂停调整。</p>
      <p className="rules-limit">2008 年级别压力测试估算可能亏约 {PLAN_CRASH_2008.low}% 到 {PLAN_CRASH_2008.high}%。2020 年起的模拟组合最大回撤约 {Math.round(Math.abs(PLAN_WINDOWS[3].plan[1]))}%。最近十年每年比只买标普少约 2.5 个百分点。</p>
      <div className="rules-plan-mobile" aria-label="策略资金分配">
        {OWNER_PLAN.map(part => <details key={part.id}>
          <summary><span>{part.name}</span><b>{part.pct}%</b></summary>
          <p>怎么做：{part.how}</p>
          <p>{part.id !== 'us-refill' && '现在：'}{now[part.id]}</p>
          {part.rule && <Link to={`#${part.rule}`}>看规则</Link>}
        </details>)}
      </div>
      <TableWrap label="策略资金分配" className="rules-plan-desktop">
        <table className="ip-table ip-stack-table" data-testid="ip-owner-plan-table">
          <thead><tr><th scope="col">部分</th><th scope="col" className="ip-num">比例</th><th scope="col">怎么做</th><th scope="col">现在</th></tr></thead>
          <tbody>{OWNER_PLAN.map(p => (
            <tr key={p.id}>
              <th scope="row">{p.rule ? <Link to={`#${p.rule}`}>{p.name}</Link> : p.name}</th>
              <td className="ip-num" data-label="比例">{p.pct}%</td>
              <td data-label="怎么做">{p.how}</td>
              <td data-label="现在">{now[p.id]}</td>
            </tr>
          ))}</tbody>
        </table>
      </TableWrap>
      <Details foldId="plan-more" className="rules-plan-more">
        <summary>历史结果、为什么按月调整的只用一半、没算进去的费用</summary>
        <TableWrap label="方案历史结果">
          <table className="ip-table ip-stack-table ip-compact-cards" data-testid="ip-owner-plan-history">
            <thead><tr><th scope="col">起点</th><th scope="col" className="ip-num">方案</th><th scope="col" className="ip-num">同市场一直持有</th><th scope="col" className="ip-num">差（扣估算成本）</th><th scope="col" className="ip-num">A 股、转债没有超额时</th></tr></thead>
            <tbody>{PLAN_WINDOWS.map(w => (
              <tr key={w.from}>
                <th scope="row">{w.from}<small>（{w.note}）</small></th>
                <td className="ip-num" data-label="方案">{level(w.plan)}</td>
                <td className="ip-num" data-label="同市场一直持有">{level(w.hold)}</td>
                <td className="ip-num" data-label="差（扣估算成本）">{gap(w.realCost)}</td>
                <td className="ip-num" data-label="A 股、转债没有超额时">{gap(w.noExcess)}</td>
              </tr>
            ))}</tbody>
          </table>
        </TableWrap>
        <p>数字是人民币计的年化 / 最大回撤，差的单位是百分点。去掉各窗口纳入的 A 股和转债超额后，只有 2006 年起的窗口过线。</p>
        <p>{PLAN_SHORT_WINDOW_NOTE}</p>
        <p>{PLAN_LONG_WINDOWS_NOTE}</p>
        <p>规则③用在全部美股上，2008 段只跌约 24%，但 17 个起点只有 5 个过线；完全不用，17 个都过，2008 段跌约 51%。用一半是看过结果后的折中：过 15 个，2008 段跌约 37%；多数起点靠跌得少过线，年化真正更高的只有约三成。只看年化、能忍受跌一半，就全部持有标普。</p>
        <p>2026-12-23 又按「各管哪种行情」设计了 8 种分法，包括固定放管理期货、多放红利低波、加国债和黄金、去掉规则④，三个主候选都没过事先写好的条件，所以比例不变。标普管牛市，规则③管慢熊，规则④管 A 股长熊，红利低波和可转债管 A 股阴跌与震荡；急跌没有一条能挡住。</p>
        <p>费用估算未计税、换汇、场内溢价及购买渠道费用。</p>
      </Details>
    </section>
  )
}
