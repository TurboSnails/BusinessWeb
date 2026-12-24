import React, { useMemo, useState } from 'react'
import PlainFold from '../../components/PlainFold'
import { Segmented } from '../../components/ui'
import { overviewPlain } from './plain'
import type { RadarViewMode } from './useRadarView'
import { DIMENSION_ORDER, DIMENSION_TITLE, HEAT_LABEL, indicatorStatusMark, statusLabel, visibleText } from './labels'
import type { RadarDimensionId, RadarHeat, RadarIndicator } from './types'

const HEAT_ORDER: RadarHeat[] = ['hot', 'warm', 'neutral', 'cool', 'cold', 'na']

function countHeat(items: readonly RadarIndicator[]): Record<RadarHeat, number> {
  const counts: Record<RadarHeat, number> = { hot: 0, warm: 0, neutral: 0, cool: 0, cold: 0, na: 0 }
  for (const item of items) counts[item.heat] += 1
  return counts
}

function cellSecondLine(item: RadarIndicator): string {
  const reading = visibleText(item.valueText)
  const base = item.percentile == null
    ? reading
    : item.percentile20y == null
      ? `${reading} · ${Math.round(item.percentile)} 分位`
      : `${reading} · ${Math.round(item.percentile)} 分位（近 20 年 ${Math.round(item.percentile20y)}）`
  const carry = indicatorStatusMark(item, statusLabel)
  if (carry) return `${base} · ${carry}`
  return base
}

export default function OverviewPanel({
  indicators,
  onSelect,
  view,
  onView,
}: {
  view: RadarViewMode
  onView: (view: RadarViewMode) => void
  indicators: readonly RadarIndicator[]
  onSelect: (id: string) => void
}): JSX.Element {
  const heatCounts = useMemo(() => countHeat(indicators), [indicators])
  const [filter, setFilter] = useState<RadarHeat | null>(null)
  const selected = filter && heatCounts[filter] ? filter : null
  const byDim = useMemo(() => {
    const map = new Map<RadarDimensionId, RadarIndicator[]>()
    for (const id of DIMENSION_ORDER) map.set(id, [])
    for (const item of indicators) {
      if (!selected || item.heat === selected) map.get(item.dimension)?.push(item)
    }
    return map
  }, [indicators, selected])

  return (
    <PlainFold className="mr-overview" id="mr-overview" title="指标总览" plain={overviewPlain(heatCounts)}>
      <div className="mr-overview__head">
        <Segmented label="总览范围" items={[{ id: 'core', label: '核心指标' }, { id: 'all', label: '全部指标' }]}
          value={view} onChange={next => { setFilter(null); onView(next) }} />
      </div>
      <p className="mr-overview__legend">
        共 {indicators.length} 项。点冷热标签筛选，再点取消。冷热描述估值、拥挤或景气程度，不代表加减分。★ 表示计分，斜纹表示非最新。分位按全部历史计算，近 20 年仅作对照。
      </p>
      <div className="mr-overview__bar" data-testid="mr-overview-counts" role="group" aria-label="按冷热筛选总览">
        {HEAT_ORDER.map(heat => (
          <button type="button" key={heat} data-tone={heat} className="mr-overview__bar-seg"
            aria-pressed={selected === heat} disabled={!heatCounts[heat]} onClick={() => setFilter(selected === heat ? null : heat)}>
            <span className="mr-overview__bar-label">{HEAT_LABEL[heat]}</span>
            <span className="mr-overview__bar-num">{heatCounts[heat]}</span>
          </button>
        ))}
      </div>
      <div className="mr-overview__dims" data-testid="mr-overview-grid">
        {DIMENSION_ORDER.map(dimId => {
          const items = byDim.get(dimId) ?? []
          if (!items.length) return null
          return (
            <div key={dimId} className="mr-overview__dim" data-testid={`mr-overview-dim-${dimId}`}>
              <h3 className="mr-overview__dim-title">{DIMENSION_TITLE[dimId]}</h3>
              <div className="mr-overview__cells">
                {items.map(item => {
                  const striped = item.status !== 'fresh'
                  const aria = [
                    item.label,
                    cellSecondLine(item),
                    HEAT_LABEL[item.heat],
                    item.inScore ? '计分' : '只展示',
                  ].filter(Boolean).join('，')
                  return (
                    <button
                      key={item.id}
                      data-tone={item.heat}
                      type="button"
                      className={`mr-overview__cell mr-overview__cell--${item.heat}${striped ? ' is-striped' : ''}${item.inScore ? ' is-scored' : ''}`}
                      data-testid={`mr-overview-cell-${item.id}`}
                      aria-label={aria}
                      onClick={() => onSelect(item.id)}
                    >
                      <strong>{HEAT_LABEL[item.heat]}</strong>
                      <span className="mr-overview__cell-name">{item.label}</span>
                      <span className="mr-overview__cell-pct">{cellSecondLine(item)}</span>
                      {item.inScore ? <span className="mr-overview__cell-mark" aria-hidden="true">★</span> : null}
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
    </PlainFold>
  )
}
