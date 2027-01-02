import { ArrowUpRight, ChartPie, Coins, Compass, ChartSpline } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useMonthTodo } from '../investment-plan/components/OwnerRulesCard'

/** 「这个月，规则这样说」只放规则名和要做的事；规则名去掉序号圈 */
const ruleName = (rule: string): string => rule.replace(/^[①②③④⑤]\s*/, '')

const RULE_ICONS = {
  'rule-posture': ChartPie,
  'rule-cbond': Coins,
  'rule-refill': ChartSpline,
  'rule-broad': Compass,
}

export default function MonthRuleRows() {
  const rows = useMonthTodo()
  return (
    <ol className="home-rules__list ui-tones">
      {rows.map(row => {
        const Icon = RULE_ICONS[row.id]
        return (
          <li key={row.id} className="home-rule">
            <h3>
              <span className="home-rule__icon" aria-hidden="true"><Icon size={21} /></span>
              <Link to={`/invest/my-rules#${row.id}`}>
                {ruleName(row.rule)}
                <ArrowUpRight size={16} aria-hidden="true" />
              </Link>
              {row.verifying && <span className="home-rule__stage" title={row.id === 'rule-refill' ? '前推记录仅作模拟核对' : '影子运行尚未到判定期'}>验证中</span>}
            </h3>
            <p>{row.todo}</p>
            {row.todo === '不用动' && <small>{row.reading}</small>}
          </li>
        )
      })}
    </ol>
  )
}
