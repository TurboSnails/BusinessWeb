import React from 'react'
import { Link } from 'react-router-dom'
import { LeadText, Page } from '../components/ui'
import StrategySpecView from '../features/strategy-spec/StrategySpecView'
import '../styles/combined-strategy.css'
import '../styles/strategy-spec.css'

export default function StrategySpec(): JSX.Element {
  return (
    <Page className="cs-page ss-page">
      <header className="page-head cs-head">
        <h1>综合策略说明书</h1>
        <Link className="cs-head__desk" to="/invest/strategy">查看当前策略 →</Link>
        <LeadText className="cs-head__lead" data-testid="ss-lead">
          按版本查阅仓位规则、执行步骤与历史检验。文中 L- 编号对应「研究中」和「通过检验」的同一项研究。
        </LeadText>
      </header>
      <StrategySpecView />
      <footer className="cs-footer" role="note">
        <p>规则先验设定并公开回测；验证期只作报告、不参与挑选。描述风险状态与仓位档位，不构成买卖建议。</p>
      </footer>
    </Page>
  )
}
