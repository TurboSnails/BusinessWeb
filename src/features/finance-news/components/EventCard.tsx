import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge } from '../../../components/ui'
import { midTermTheme } from '../../../data/midTermThemes'
import { beijingParts } from '../format'
import { CATEGORY_LABEL, MARKET_LABEL, reasonLabel } from '../labels'
import type { FinanceNewsView, Headline, NewsEvent, NewsItem } from '../types'

/**
 * 一个事件。两种版式：
 * - card：本周要闻，带来源信号、两行摘录；
 * - row：按天回看的时间线，左侧时刻、右侧标题与一行摘录，适合一天上百条。
 */
export function EventCard({ view, event, headline, variant = 'row' }: {
  view: FinanceNewsView
  event: NewsEvent
  headline?: Headline
  variant?: 'card' | 'row'
}): JSX.Element | null {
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
  const unverified = items.some(entry => entry.unverified)
  const card = variant === 'card'

  const tags: React.ReactNode[] = [
    ...(item.category !== 'other' || card ? [<span key="category">{CATEGORY_LABEL[item.category]}</span>] : []),
    ...item.markets.map(market => <span key={market}>{MARKET_LABEL[market]}</span>),
  ]
  const related: React.ReactNode[] = [
    ...themes.map(id => <Link key={id} className="fn-event__theme" to={midTermTheme(id).path}>{midTermTheme(id).title}</Link>),
    ...ownerCodes.map(code => <span key={code} className="fn-event__code">{code}</span>),
  ]

  const meta = <div className="fn-event__meta">
    {card && <time dateTime={item.publishedAt}>{parts.dateTime}</time>}
    {tags.length > 0 && <span className="fn-event__tags">{joinDots(tags)}</span>}
    {unverified && <span className="fn-event__flag">待核实</span>}
    {related.length > 0 && <span className="fn-event__related">{joinDots(related)}</span>}
    {items.length > 1 && <span className="fn-event__reports-toggle">
      <span>{items.length} 条相关报道</span>
      <button type="button" className="fn-text-button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>
        {expanded ? '收起' : '展开'}
      </button>
    </span>}
  </div>

  return <article aria-label={item.title} className={card ? 'fn-event fn-event--card' : 'fn-event fn-event--row'}>
    {!card && <time className="fn-event__time" dateTime={item.publishedAt}>{parts.time}</time>}
    <div className="fn-event__body">
      {card && headline && <div className="fn-event__signal"><Badge tone="warm">{reasonLabel(headline)}</Badge></div>}
      <h3 className="fn-event__title">
        <a href={item.url} target="_blank" rel="noreferrer">{item.title}</a>
      </h3>
      {item.excerpt && <p className="fn-event__excerpt">{item.excerpt}</p>}
      {meta}
      {expanded && <ol className="fn-event__reports" aria-label="相关报道">
        {items.slice(1).map((report: NewsItem) => <li key={report.id}>
          <a href={report.url} target="_blank" rel="noreferrer">{report.title}</a>
          <time dateTime={report.publishedAt}>{beijingParts(report.publishedAt).dateTime}</time>
        </li>)}
      </ol>}
    </div>
  </article>
}

function joinDots(nodes: React.ReactNode[]): React.ReactNode {
  return nodes.map((node, index) => <React.Fragment key={index}>{index > 0 && <span className="fn-dot" aria-hidden="true">·</span>}{node}</React.Fragment>)
}
