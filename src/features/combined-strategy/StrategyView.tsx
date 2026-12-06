import React from 'react'
import { LoadError } from '../../components/ui'
import AnchorNav, { DETAIL_SECTIONS } from './AnchorNav'
import ChangePanel from './ChangePanel'
import DiagnosticsPanel from './DiagnosticsPanel'
import EvidencePanel from './EvidencePanel'
import InputDates from './InputDates'
import MatrixPanel from './MatrixPanel'
import NowPanel from './NowPanel'
import ObjectivePanel from './ObjectivePanel'
import PositionPanel from './PositionPanel'
import ResearchPanel from './ResearchPanel'
import ReturnObjectivePanel from './ReturnObjectivePanel'
import RulesPanel from './RulesPanel'
import ViewPanel from './ViewPanel'
import WhyPanel from './WhyPanel'
import { useCompositePosture } from '../macro-posture/composite/load'
import { useHashReveal } from './useHashReveal'
import { tacticalWatch } from './watch'
import type { CombinedStrategyState } from './load'

/**
 * 决定页（2026-12-06 重排）：五块——现在怎么做 / 标准 / 证据有多硬 / 什么时候会变 / 我的看法，
 * 原有分区收进默认折叠的「细节」；旧锚点指向细节里的一节时自动展开（useHashReveal）。
 */
export default function StrategyView({ state, onRetry }: {
  state: CombinedStrategyState
  onRetry?: () => void
}): JSX.Element {
  const composite = useCompositePosture()
  const watch = tacticalWatch(composite.status === 'ready' ? composite.data : null)
  useHashReveal(state.status === 'ready')

  if (state.status === 'loading') {
    return <p className="cs-status" role="status">综合策略加载中…</p>
  }
  if (state.status === 'error') {
    return (
      <LoadError
        testId="cs-error"
        reason="综合策略这份读数现在拿不到。"
        detail={state.message}
        onRetry={onRetry ?? (() => window.location.reload())}
      />
    )
  }

  const { data } = state
  return (
    <div className="cs-body">
      <AnchorNav />
      <NowPanel data={data} watch={watch} />
      <ObjectivePanel />
      <EvidencePanel data={data} />
      <ChangePanel data={data} />
      <ViewPanel />

      <section className="cs-details" id="cs-details" aria-labelledby="cs-details-title">
        <details className="cs-details__box" data-testid="cs-details">
          <summary className="cs-details__summary" data-testid="cs-details-summary">
            <span id="cs-details-title" className="cs-details__title">细节</span>
            <span className="cs-details__list">{DETAIL_SECTIONS.map(s => s.label).join(' · ')}</span>
            <span className="cs-details__hint" aria-hidden="true" />
          </summary>
          <div className="cs-details__body">
            <DiagnosticsPanel data={data} composite={composite.status === 'ready' ? composite.data : null} />
            <PositionPanel data={data} />
            <WhyPanel data={data} showCaliber={false} />
            <RulesPanel data={data} />
            <MatrixPanel data={data} />
            <ReturnObjectivePanel data={data} />
            <ResearchPanel data={data} />
            <section className="cs-input-dates" id="cs-input-dates" aria-labelledby="cs-input-dates-title">
              <h2 id="cs-input-dates-title">数据日期</h2>
              <InputDates current={data.current} />
            </section>
          </div>
        </details>
      </section>
    </div>
  )
}
