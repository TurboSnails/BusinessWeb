import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge, Card } from '../../../components/ui'
import { midTermTheme } from '../../../data/midTermThemes'
import { beijingParts } from '../format'
import { CATEGORY_LABEL, MARKET_LABEL, reasonLabel } from '../labels'
import type { FinanceNewsView, Headline, NewsEvent, NewsItem } from '../types'

export function EventCard({ view, event, headline }: { view: FinanceNewsView; event: NewsEvent; headline?: Headline }): JSX.Element | null {
  const [expanded, setExpanded] = useState(false)
  const items = event.itemIds.flatMap(id => {
    const item = view.itemsById.get(id)
    return item ? [item] : []
  })
  const item = items[0]
  if (!item) return null
  const themes = [...new Set(items.flatMap(entry => view.relevanceById.get(entry.id)?.themes ?? []))]
  const ownerCodes = [...new Set(items.flatMap(entry => view.relevanceById.get(entry.id)?.owner ?? []))]
  const parts = beijingParts(item.publishedAt)
  const related: React.ReactNode[] = [
    ...themes.map(id => <Link key={id} to={midTermTheme(id).path}>{midTermTheme(id).title}</Link>),
    ...ownerCodes.map(code => <span key={code}>{code}</span>),
  ]
  return <Card as="article" label={item.title} className="fn-event">
    <div className="fn-event__badges">
      <Badge tone="accent">{CATEGORY_LABEL[item.category]}</Badge>
      {item.markets.map(market => <Badge key={market}>{MARKET_LABEL[market]}</Badge>)}
      {headline && <Badge tone="warm">{reasonLabel(headline)}</Badge>}
      {items.some(entry => entry.unverified) && <Badge tone="warm">待核实</Badge>}
    </div>
    <h3 className="fn-event__title">
      <a href={item.url} target="_blank" rel="noreferrer">{item.title}</a>
    </h3>
    {item.excerpt && <p className="fn-event__excerpt">{item.excerpt}</p>}
    <div className="fn-event__meta">
      <time dateTime={item.publishedAt}>{item.day === view.window.to ? parts.time : parts.monthDay}</time>
      <span>华尔街见闻</span>
      {items.length > 1 && <span>{items.length} 条相关报道</span>}
      {items.length > 1 && <button type="button" className="fn-text-button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
        {expanded ? '收起' : '展开'}
      </button>}
      <a className="fn-original" href={item.url} target="_blank" rel="noreferrer">原文<span aria-hidden="true"> ↗</span></a>
    </div>
    {related.length > 0 && <div className="fn-event__related">
      <span>相关：</span>
      {related.map((entry, index) => <React.Fragment key={index}>{index > 0 && <span aria-hidden="true"> · </span>}{entry}</React.Fragment>)}
    </div>}
    {expanded && <ol className="fn-event__reports" aria-label="相关报道">
      {items.slice(1).map((report: NewsItem) => {
        const reportTime = beijingParts(report.publishedAt)
        return <li key={report.id}>
          <a href={report.url} target="_blank" rel="noreferrer">{report.title}</a>
          <time dateTime={report.publishedAt}>{reportTime.dateTime}</time>
        </li>
      })}
    </ol>}
  </Card>
}
