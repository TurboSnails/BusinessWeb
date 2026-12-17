import React from 'react'
import { Link, useParams } from 'react-router-dom'
import { Callout, Page } from '../components/ui'
import { usePageSeo } from '../components/RouteSeo'
import { findBloggerView } from '../data/bloggerViews'
import { BLOGGER_VIEWS_NOTICE } from './BloggerViews'
import BloggerReader from '../features/blogger-views/BloggerReader'
import NotFound from './NotFound'
import '../styles/blogger-views.css'

export default function BloggerViewDetail(): JSX.Element {
  const { slug } = useParams()
  const view = findBloggerView(slug)
  usePageSeo(view ? `${view.name}｜博主观点整理` : undefined, view?.summary)

  if (!view) return <NotFound />

  return (
    <Page variant="reading" className="blogger-view-page">
      <Link to="/invest/blogger-views" className="blogger-view-back">← 返回博主观点整理</Link>
      <header className="page-head">
        <h1>{view.name}</h1>
        <p>{view.summary}</p>
        <p>
          {view.platform}号 {view.account} · 覆盖 {view.coverage} · 整理于 {view.updated} ·{' '}
          <a href={view.homepage} target="_blank" rel="noopener noreferrer nofollow">{view.platform}主页</a>
        </p>
      </header>
      <Callout tone="muted">{BLOGGER_VIEWS_NOTICE}</Callout>
      <BloggerReader name={view.name} markdown={view.markdown} />
    </Page>
  )
}
