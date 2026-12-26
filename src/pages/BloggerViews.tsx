import React from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { Callout, Page } from '../components/ui'
import { BLOGGER_VIEWS, type BloggerView } from '../data/bloggerViews'

export const BLOGGER_VIEWS_NOTICE = '这里整理的是别人公开视频里的说法，不是本站的方法。他们讲的多是短线和盘口，需要盯盘，和书里「不盯盘、不预测」的做法不同；其中的身份、数字和战绩都没有核实。仅作了解，不构成投资建议。'

function cardSummary(view: BloggerView): string {
  if (view.slug !== 'jinrongjie-xiaolongnv') return view.summary
  const series = view.summary.match(/「([^」]+)」系列/)?.[1]
  return series ? `整理过的视频里有《${series}》系列。它讲怎么看股价和成交量。` : '整理过的视频讲怎么看股价和成交量。'
}

export default function BloggerViews(): JSX.Element {
  return (
    <Page className="blogger-views-page">
      <header className="page-head">
        <h1 className="visually-hidden">博主观点整理</h1>
        <p>这里只收录博主讲过的短线做法。本站没有核实他们的身份和成绩。今天不用跟着操作。</p>
      </header>
      <Callout tone="muted">{BLOGGER_VIEWS_NOTICE}</Callout>
      <div className="hub-grid hub-grid--spaced">
        {BLOGGER_VIEWS.map(view => (
          <Link key={view.slug} to={`/invest/blogger-views/${view.slug}`} className="hub-card">
            <span className="hub-card__title">{view.name}</span>
            <span className="hub-card__desc">{cardSummary(view)}</span>
            <span className="hub-card__desc">{view.platform}号 {view.account} · 覆盖 {view.coverage}</span>
            <ArrowRight size={16} className="hub-card__arrow" aria-hidden="true" />
          </Link>
        ))}
      </div>
    </Page>
  )
}
