import { Link } from 'react-router-dom'
import { PLAN_CRASH_2008 } from '../combined-strategy/labels'
import { OWNER_PLAN, PLAN_LONG_WINDOWS_NOTE, PLAN_SHORT_WINDOW_NOTE, PLAN_WINDOWS, planPass } from '../investment-plan/ownerPlan'
import { reportBase } from '../research-registry/candidateReviews'
import type { RegistryRow } from '../research-registry/model'
import { ownerIssues } from './ownerEvidence'
import './PortfolioEvidence.css'

function ScenarioCell({ difference }: { difference: readonly [number, number] }) {
  const [annual, drawdown] = difference
  const passed = planPass(difference)
  return <td>
    <span>年化{annual === 0 ? '持平' : `${annual > 0 ? '多' : '少'} ${Math.abs(annual).toFixed(2)}`}</span>
    <span>回撤{drawdown === 0 ? '持平' : `${drawdown > 0 ? '深' : '浅'} ${Math.abs(drawdown).toFixed(1)}`}</span>
    <strong data-pass={passed}>{passed ? '达标' : '未达标'}</strong>
  </td>
}

export function PortfolioEvidence({ rows, registryIssue }: { rows: RegistryRow[]; registryIssue?: string }) {
  const issue = ownerIssues(rows, registryIssue).plan

  return <details className="rf-row sg-portfolio-evidence">
    <summary>作者模拟组合与重测依据 · 为什么不按收益排名选</summary>
    {issue ? <p>组合证据待核对。{issue}。请核对登记和原报告。</p> : <>
      <p>示例仅覆盖按策略管理的资金。{OWNER_PLAN.map(part => `${part.name} ${part.pct}%`).join('，')}。宏观攻守只决定月调部分的股票比例，计在这一部分内。</p>
      <table className="sg-portfolio-evidence__table">
        <caption>相对同市场同比例持有（百分点）</caption>
        <thead><tr><th scope="col">起点</th><th scope="col">按更现实成本</th><th scope="col">同时去掉 A 股与转债超额</th></tr></thead>
        <tbody>{PLAN_WINDOWS.map(window => <tr key={window.from}>
          <th scope="row">{window.from}</th>
          <ScenarioCell difference={window.realCost} />
          <ScenarioCell difference={window.noExcess} />
        </tr>)}</tbody>
      </table>
      <p>人民币日净值，统一算到 2026 年 11 月。原目标要求年化差大于回撤加深的百分点，且年化最多落后基准 1 个百分点。</p>
      <p><b>组合对超额的依赖。</b> 计入转债分批换仓成本和早年打新收益的扣减后，四个起点都达标，2010 年起的三个窗口都以更浅的回撤换取较低的年化。同时去掉 A 股和转债超额后，只剩 2006 年起达标。这组压力测试衡量组合对两部分超额的依赖。判断单项策略的增量，还要单独替换该策略并对照相近风险暴露。L-157 在看过结果后才选定一半美股按月调整，美股固定留 10% 现金的对照也能让 17 个起点都达标。</p>
      <p><b>复核与执行限制。</b> {PLAN_SHORT_WINDOW_NOTE}</p>
      <p>{PLAN_LONG_WINDOWS_NOTE} L-157 与 L-158 估计 2008 年级别跌幅约 {PLAN_CRASH_2008.low}% 至 {PLAN_CRASH_2008.high}%。换汇、税、场内溢价和购买渠道费用仍未计入。</p>
      <p>L-158 探索的三个主候选均未达标，沿用原比例。国债加黄金的备选回撤较浅，但各起点年化都较低，改善主要来自 2023 年后的黄金。选择策略优先看新样本能否复现、下跌时的损失和实际成交难度。上方中长线比较来自 L-157 逐日重测，短线分组来自短线策略页。各策略的窗口与基准不同，早期月末回撤须与逐日回撤分开看。</p>
    </>}
    <div className="sg-links" role="group" aria-label="核对组合证据">
      {!issue && <><Link to="/invest/my-rules">作者的模拟规则</Link><Link to="/invest/strategy/spec">现行说明书</Link></>}
      <Link to="/invest/strategy-lab?tab=search&q=%3DL-157">L-157 登记</Link>
      <Link to="/invest/strategy-lab?tab=search&q=%3DL-158">L-158 登记</Link>
      <a href={reportBase + 'full-rebacktest-2026-12-22/RESULTS.md'}>L-157 重测报告</a>
      <a href={reportBase + 'role-portfolio-2026-12-23/RESULTS.md'}>L-158 复核</a>
    </div>
  </details>
}
