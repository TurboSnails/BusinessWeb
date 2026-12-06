import React from 'react'
import { Link } from 'react-router-dom'
import { LeadText, Page, PageDataFreshness } from '../components/ui'
import StrategyView from '../features/combined-strategy/StrategyView'
import TrioNav from '../features/combined-strategy/TrioNav'
import { useCombinedStrategy } from '../features/combined-strategy/load'
import { currentSpec } from '../features/strategy-spec'
import '../styles/combined-strategy.css'
import '../styles/market-radar.css'

export const COMBINED_STRATEGY_LEAD =
  '先说现在怎么做，再说凭什么、证据有多硬、什么时候会变，最后是我的看法。仓位只按宏观攻守的档位定；其余细节收在最下面。'

export const COMBINED_STRATEGY_FOOTER =
  '规则先验设定并公开回测；验证期只作报告、不参与挑选。读数来自公开数据源。描述风险状态与仓位档位，不构成买卖建议。'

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
        <LeadText className="cs-head__lead" data-testid="cs-head-lead">
          {COMBINED_STRATEGY_LEAD}
        </LeadText>
        <TrioNav />
        <SpecEntry />
      </header>

      {state.status === 'ready' && <PageDataFreshness datasets={[{ label: '计分输入最旧日', freshness: state.freshness }]} />}
      <StrategyView state={state} onRetry={retry} />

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
