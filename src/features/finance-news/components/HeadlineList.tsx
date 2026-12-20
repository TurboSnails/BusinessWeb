import { EventCard } from './EventCard'
import type { FinanceNewsView } from '../types'

export function HeadlineList({ view }: { view: FinanceNewsView }): JSX.Element | null {
  const headlines = view.headlines.flatMap(headline => {
    const event = view.eventsById.get(headline.eventId)
    return event ? [{ headline, event }] : []
  })
  if (!headlines.length) return null
  return <section className="fn-section fn-lead" aria-labelledby="fn-headlines-title">
    <div className="fn-section__head">
      <h2 id="fn-headlines-title">本周要闻</h2>
      <p>按见闻周榜、日榜、重要快讯和跟进报道数挑出 {headlines.length} 个事件</p>
    </div>
    <div className="fn-headlines">
      {headlines.map(({ headline, event }) => <EventCard key={event.id} view={view} event={event} headline={headline} variant="card" />)}
    </div>
  </section>
}
