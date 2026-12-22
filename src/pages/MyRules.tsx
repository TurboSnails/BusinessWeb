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
        <p><b>作者模拟组合</b> 四条规则来自<Link to="/invest/strategy-lab">研究中</Link>，仅供复盘，不构成投资建议。目前只有①对应模拟组合，②③④仅观察，尚未建仓。2026-12-22 全部策略从头重测后，策略资金改按<Link to="#ip-owner-plan-title">新的分法</Link>：规则①不再单独用，只作③的输入。</p>
        <nav aria-label="策略快捷入口">
          <Link to="#ip-buy-checklist-title"><ClipboardCheck size={16} aria-hidden="true" />加仓前检查</Link>
          <Link to="/invest/my-plan"><Wallet size={16} aria-hidden="true" />我的持仓<ArrowUpRight size={14} aria-hidden="true" /></Link>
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
