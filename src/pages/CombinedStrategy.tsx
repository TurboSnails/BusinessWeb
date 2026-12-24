import React from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { LeadText, Page } from '../components/ui'
import StrategyView from '../features/combined-strategy/StrategyView'
import TrioNav from '../features/combined-strategy/TrioNav'
import { useCombinedStrategy } from '../features/combined-strategy/load'
import { currentSpec } from '../features/strategy-spec'
import '../styles/combined-strategy.css'
import '../styles/market-radar.css'

export const COMBINED_STRATEGY_LEAD =
  '这一页只管「按月调整」的那部分钱：这个月股票放多少。每月底定一次，中间只看不动。个股和一直拿着的标普不归它管。'

export const COMBINED_STRATEGY_FOOTER =
  '规则是先写好、再拿历史数据检验的，结果都公开。数据来自公开来源。不构成买卖建议。'

function SpecEntry(): JSX.Element {
  const spec = currentSpec()
  return (
    <Link
      className="cs-spec-entry"
      to="/invest/strategy/spec"
      data-testid="cs-spec-entry"
      title={`${spec.summary}成文于 ${spec.date}，每版带版本号，可逐章对比。`}
    >
      <span className="cs-spec-entry__kicker">策略说明书 · v{spec.version}</span>
      <span className="cs-spec-entry__title">完整规则：怎么打分、怎么定档、怎么执行</span>
      <span className="cs-spec-entry__cta" aria-hidden="true">查看完整说明 →</span>
    </Link>
  )
}

export default function CombinedStrategy(): JSX.Element {
  const { retry, ...state } = useCombinedStrategy()
  const spec = currentSpec()

  return (
    <Page className="cs-page">
      <header className="page-head cs-head">
        <h1>综合策略</h1>
        <Link className="cs-head__desk" to="/invest/dashboard">投资决策仪表盘 <ArrowUpRight size={15} aria-hidden="true"/></Link>
        <LeadText className="cs-head__lead" data-testid="cs-head-lead">
          {COMBINED_STRATEGY_LEAD}
        </LeadText>
        <p className="cs-head__lead"><Link to="/invest/my-rules#ip-owner-plan-title">看整笔钱怎么分 →</Link></p>
      </header>

      <StrategyView state={state} onRetry={retry} />

      <SpecEntry />
      <TrioNav />
      <footer className="cs-footer" role="note">
        <p>
          {state.status === 'ready' ? `规则版本 ${state.data.ruleVersion}` : '规则版本 fusion-v1'}
          {' · '}
          <Link to="/invest/strategy/spec" data-testid="cs-footer-spec">策略说明书 v{spec.version}</Link>
        </p>
        <p>{COMBINED_STRATEGY_FOOTER}</p>
      </footer>
    </Page>
  )
}
