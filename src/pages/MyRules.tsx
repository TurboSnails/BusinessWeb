// /invest/my-rules「我的策略」：作者选用的规则单独成页（2026-12-07 作者：「不行你就单独弄个页面」；同日加第④条 A 股 ETF 择时）。
// 先给「这个月要做什么」和「加仓前检查清单」，再是每条规则的读数、做法和代价；数据都是现读，不在这里计算判定。
import { Link } from 'react-router-dom'
import { Page } from '../components/ui'
import { OwnerBuyChecklist } from '../features/investment-plan/components/OwnerBuyChecklist'
import { OwnerRulesCard, OwnerRulesTodo } from '../features/investment-plan/components/OwnerRulesCard'
import '../styles/investment-plan.css'

export default function MyRules(): JSX.Element {
  return (
    <Page className="investment-plan ip-rules-page" title="我的策略">
      <p className="ip-muted">
        从<Link to="/invest/strategy-lab">研究中</Link>挑出的四条：宏观攻守 v2.2、可转债双低、谷底回补 + 管理期货补位、A 股宽基 ETF「择时 + 只认金叉」。持仓本身见<Link to="/invest/my-plan">我的计划与持仓</Link>。
        不是投资建议，只是把这几条规则每个月的读数摆出来。
      </p>
      <OwnerRulesTodo />
      <OwnerBuyChecklist />
      <OwnerRulesCard title="每条规则怎么用" />
    </Page>
  )
}
