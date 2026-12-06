import React from 'react'
import { AUTHOR_VIEW, AUTHOR_VIEW_DATE } from './authorView'

/** 我的看法：作者的话原样放入，署日期 */
export default function ViewPanel(): JSX.Element {
  return (
    <section className="cs-view" id="cs-view" aria-labelledby="cs-view-title" data-testid="cs-view">
      <h2 id="cs-view-title">
        我的看法<span className="cs-view__date">（<time dateTime={AUTHOR_VIEW_DATE}>{AUTHOR_VIEW_DATE}</time>）</span>
      </h2>
      <ol className="cs-view__list" data-testid="cs-view-list">
        {AUTHOR_VIEW.map((parts, i) => (
          <li key={i} className="cs-view__item">
            {parts.map((part, j) => (part.strong ? <strong key={j}>{part.text}</strong> : <React.Fragment key={j}>{part.text}</React.Fragment>))}
          </li>
        ))}
      </ol>
    </section>
  )
}
