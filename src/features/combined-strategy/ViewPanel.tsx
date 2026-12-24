import React from 'react'
import { Link } from 'react-router-dom'
import PlainFold from '../../components/PlainFold'
import { AUTHOR_VIEW, AUTHOR_VIEW_DATE } from './authorView'

/** 我的看法：作者的话原样放入，署日期 */
export default function ViewPanel(): JSX.Element {
  return (
    <PlainFold id="cs-view" className="cs-view" testId="cs-view" title="我的看法"
      plain={`一共 ${AUTHOR_VIEW.length} 条。第一条：仓位比挑什么更重要。`}>
      <p className="cs-view__date">写于 <time dateTime={AUTHOR_VIEW_DATE}>{AUTHOR_VIEW_DATE}</time></p>
      <p className="cs-view__later" data-testid="cs-view-later">12 月 22 日已定下<Link to="/invest/my-rules#ip-owner-plan-title">整笔钱怎么分</Link>，下面和它不一样的，以那边为准。</p>
      <ol className="cs-view__list" data-testid="cs-view-list">
        {AUTHOR_VIEW.map((parts, i) => (
          <li key={i} className="cs-view__item">
            {parts.map((part, j) => (part.strong ? <strong key={j}>{part.text}</strong> : <React.Fragment key={j}>{part.text}</React.Fragment>))}
          </li>
        ))}
      </ol>
    </PlainFold>
  )
}
