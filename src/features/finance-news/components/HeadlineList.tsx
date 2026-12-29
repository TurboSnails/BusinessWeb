import { useState } from 'react'
import { usePreview } from '../../../hooks/usePreview'
import { EventCard } from './EventCard'
import type { FinanceNewsView } from '../types'

export const HEADLINE_PREVIEW = 3

export function HeadlineList({ view }: { view: FinanceNewsView }): JSX.Element | null {
  const headlines = view.headlines.flatMap(headline => {
    const event = view.eventsById.get(headline.eventId)
    return event ? [{ headline, event }] : []
  })
  const [showAll, setShowAll] = useState(false)
  const first = usePreview(headlines.length, HEADLINE_PREVIEW)
  if (!headlines.length) return null
  const rest = headlines.length - first
  return <section className="fn-section fn-lead" aria-labelledby="fn-headlines-title">
    <div className="fn-section__head">
      <h2 id="fn-headlines-title">本周要闻</h2>
      <p>按见闻周榜、日榜、重要快讯和跟进报道数挑出 {headlines.length} 个事件</p>
    </div>
    <div className="fn-headlines">
      {(showAll ? headlines : headlines.slice(0, first)).map(({ headline, event }) => <EventCard key={event.id} view={view} event={event} headline={headline} variant="card" />)}
    </div>
    {rest > 0 && <button type="button" className="fn-day__more" aria-expanded={showAll} onClick={() => setShowAll(value => !value)}>
      {showAll ? `只看前 ${first} 条` : `再看 ${rest} 条`}
    </button>}
  </section>
}
