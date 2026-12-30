import { Link } from 'react-router-dom'
import { ArrowUpRight, ClipboardCheck, Wallet } from 'lucide-react'
import { Page } from '../components/ui'
import { OwnerBuyChecklist } from '../features/investment-plan/components/OwnerBuyChecklist'
import { OwnerPlanCard } from '../features/investment-plan/components/OwnerPlanCard'
import { OwnerPlanDomestic } from '../features/investment-plan/components/OwnerPlanDomestic'
import { OwnerRulesTodo, RuleDetails, useRuleReadings } from '../features/investment-plan/components/OwnerRulesCard'
import '../styles/investment-plan.css'
import '../styles/my-rules.css'

export default function MyRules(): JSX.Element {
  const readings = useRuleReadings()
  return (
    <Page className="investment-plan ip-rules-page" title="我的策略">
      <header className="rules-intro">
        <p><b>作者模拟组合</b> 下面是<Link to="#ip-owner-plan-title">一笔钱打算怎么分</Link>和每个月看什么，{!readings.started && '还没有按它买过，'}现有的个股也不归它管。这些规则<Link to="/invest/strategy-lab">还在观察</Link>，只供参考，不构成投资建议。</p>
        <nav aria-label="策略快捷入口">
          <Link to="/invest/strategies">策略总览</Link>
          <Link to="/invest/strategies#daily-actions">今日策略行动</Link>
          <Link to="#ip-buy-checklist-title"><ClipboardCheck size={16} aria-hidden="true" />加仓前检查</Link>
          <Link to="/invest/my-plan"><Wallet size={16} aria-hidden="true" />作者的模拟持仓<ArrowUpRight size={14} aria-hidden="true" /></Link>
        </nav>
      </header>
      <OwnerRulesTodo readings={readings} />
      <OwnerPlanCard readings={readings} />
      <OwnerPlanDomestic readings={readings} />
      <OwnerBuyChecklist />
      <RuleDetails readings={readings} title="每条规则怎么用" />
    </Page>
  )
}
