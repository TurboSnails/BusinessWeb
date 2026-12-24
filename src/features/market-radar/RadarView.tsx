import React from 'react'
import { openAround, openFold } from '../../components/PlainFold'
import { LoadError } from '../../components/ui'
import AnchorNav from './AnchorNav'
import BacktestPanel from './BacktestPanel'
import ConclusionPanel from './ConclusionPanel'
import IndicatorTable from './IndicatorTable'
import OverviewPanel from './OverviewPanel'
import StylePanel from './StylePanel'
import { filterIndicators, useRadarView, type RadarFocus } from './useRadarView'
import type { RadarState } from './load'
import { STALE_DATA_MESSAGE } from './load'

export default function RadarView({ state, onRetry }: {
  state: RadarState
  onRetry?: () => void
}): JSX.Element {
  if (state.status === 'loading') {
    return <p className="mr-status hold-screen" role="status">市场雷达加载中…</p>
  }
  if (state.status === 'error') {
    const stale = state.message === STALE_DATA_MESSAGE
    return (
      <LoadError
        testId="mr-error"
        reason={stale ? STALE_DATA_MESSAGE : '市场雷达这份读数现在拿不到。'}
        detail={stale ? undefined : state.message}
        onRetry={onRetry ?? (() => window.location.reload())}
      />
    )
  }

  return <RadarReady data={state.data} />
}

function RadarReady({ data }: { data: import('./types').RadarFile }): JSX.Element {
  const view = useRadarView(data.indicators)
  const { setExpandedId, view: viewMode } = view
  const overviewItems = filterIndicators(data.indicators, {
    dim: null,
    view: viewMode,
    scoredOnly: false,
  })

  function openIndicator(id: string) {
    if (view.expandedId === id) {
      const row = document.getElementById(`mr-ind-${id}`)
      openAround(row)
      row?.scrollIntoView?.({ block: 'start' })
      row?.querySelector('button')?.focus({ preventScroll: true })
    } else setExpandedId(id)
  }

  function inspect(dim: import('./types').RadarDimensionId | null, focus?: RadarFocus) {
    view.inspect(dim, focus)
    openFold('mr-indicators')
    window.requestAnimationFrame(() => {
      document.getElementById('mr-indicators')?.scrollIntoView?.({ block: 'start' })
    })
  }

  return (
    <div className="mr-body">
      <AnchorNav />
      <ConclusionPanel
        data={data}
        onOpenIndicator={openIndicator}
        onShowDelayed={() => inspect(null, 'delayed')}
        onFilterDimension={inspect}
      />
      <OverviewPanel
        indicators={overviewItems}
        view={viewMode}
        onView={view.setView}
        onSelect={openIndicator}
      />
      <IndicatorTable allIndicators={data.indicators} view={view} />
      <StylePanel />
      <BacktestPanel data={data} />
    </div>
  )
}
