import React, { useState } from 'react'
import { EmptyState } from '../../../components/ui'
import { dayHeading, previousDay } from '../format'
import { groupByDay } from '../filters'
import type { FinanceNewsView, NewsEvent } from '../types'
import { EventCard } from './EventCard'

const PREVIEW = 5

function DayGroup({ view, day, events, defaultOpen }: { view: FinanceNewsView; day: string; events: NewsEvent[]; defaultOpen: boolean }): JSX.Element {
  const [open, setOpen] = useState(defaultOpen)
  const [showAll, setShowAll] = useState(false)
  return <details className="fn-day" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>
      <span className="fn-day__title">{dayHeading(day)}<span className="fn-day__count"> · {events.length} 个事件</span></span>
      <span className="fn-day__hint">{open ? '收起' : '展开'}</span>
    </summary>
    <div className="fn-day__events">
      {(showAll ? events : events.slice(0, PREVIEW)).map(event => <EventCard key={event.id} view={view} event={event} />)}
      {events.length > PREVIEW && <button type="button" className="fn-day__more" onClick={() => setShowAll(value => !value)}>
        {showAll ? '收起当天事件' : `展开当天全部 ${events.length} 个`}
      </button>}
    </div>
  </details>
}

export function DayTimeline({ view, events, total, hasFilter, onClear, toolbar }: {
  view: FinanceNewsView
  events: NewsEvent[]
  total: number
  hasFilter: boolean
  onClear: () => void
  toolbar?: React.ReactNode
}): JSX.Element {
  const groups = groupByDay(events)
  const yesterday = previousDay(view.window.to)
  return <section className="fn-section fn-stream" aria-labelledby="fn-timeline-title">
    <div className="fn-section__head">
      <h2 id="fn-timeline-title">按天回看</h2>
      <p>{hasFilter ? `筛出 ${events.length} 个事件（共 ${total} 个）` : `全部 ${total} 个事件，最近两天默认展开`}</p>
    </div>
    {toolbar}
    {!groups.length ? <EmptyState title="没有符合条件的事件" action={hasFilter ? <button type="button" className="tool-btn tool-btn--primary" onClick={onClear}>清除筛选</button> : undefined}>
      {hasFilter ? '可以调整市场、题材或搜索词，也可以清除全部筛选。' : '这份周报里暂时没有可显示的事件。'}
    </EmptyState> : <div className="fn-days">
      {groups.map(group => <DayGroup key={`${group.day}-${hasFilter}`} view={view} day={group.day} events={group.events} defaultOpen={hasFilter || group.day === view.window.to || group.day === yesterday} />)}
    </div>}
  </section>
}
