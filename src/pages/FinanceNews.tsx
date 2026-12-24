import React, { useCallback, useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import PlainCard from '../components/PlainCard'
import { Callout, LoadError, Page } from '../components/ui'
import { DayTimeline } from '../features/finance-news/components/DayTimeline'
import { HEADLINE_PREVIEW, HeadlineList } from '../features/finance-news/components/HeadlineList'
import { HotBoard } from '../features/finance-news/components/HotBoard'
import { NewsFilters } from '../features/finance-news/components/NewsFilters'
import { beijingParts, shortDay } from '../features/finance-news/format'
import { filterEvents, filterFromSearch, filterToSearch, type NewsFilter } from '../features/finance-news/filters'
import { useFinanceNews } from '../features/finance-news/useFinanceNews'
import '../features/finance-news/financeNews.css'

export default function FinanceNews(): JSX.Element {
  const { state, retry } = useFinanceNews()
  const [searchParams, setSearchParams] = useSearchParams()
  const filter = useMemo(() => filterFromSearch(searchParams), [searchParams])

  const updateFilter = useCallback((next: Partial<NewsFilter>) => {
    setSearchParams(current => filterToSearch({ ...filterFromSearch(current), ...next }), { replace: true })
  }, [setSearchParams])
  const clearFilter = useCallback(() => setSearchParams(new URLSearchParams(), { replace: true }), [setSearchParams])

  const view = state.status === 'ready' ? state.view : null
  const events = useMemo(() => view ? filterEvents(view, filter) : [], [view, filter])
  const active = Boolean(filterToSearch(filter).toString())
  const staleHours = view ? Math.floor((Date.now() - Date.parse(view.fetchedAt)) / 3_600_000) : 0
  const partial = view ? Object.values(view.sourceStatus).some(value => value === 'carried' || value === 'error') : false

  return <Page className="fn-page">
    <header className="fn-hero">
      <div className="fn-hero__text">
        <h1>财经热点</h1>
        <p className="fn-hero__intro">最近一周的财经要闻，按事件归并整理。只列标题和摘录，点开读原文。</p>
      </div>
      <nav className="fn-hero__links" aria-label="其他新闻入口">
        <Link to="/invest/us-data?tab=flash">实时快讯 <span aria-hidden="true">→</span></Link>
        <Link to="/invest/us-data?tab=news">美股英文新闻 <span aria-hidden="true">→</span></Link>
      </nav>
    </header>

    {view && <PlainCard testId="fn-card" rows={[]}
      title={staleHours > 26 ? '新闻有点旧了，可能漏掉最新的事' : `这一周挑出 ${view.headlines.length} 件要闻`}
      action={`只是看新闻，不用买卖任何东西。先看下面前 ${Math.min(HEADLINE_PREVIEW, view.headlines.length)} 条就够了。`} />}

    {view && <div className="fn-meta">
      <span className="fn-meta__range">{shortDay(view.window.from)}–{shortDay(view.window.to)}</span>
      <span>近 7 天 {view.counts.items} 条 / 归并为 {view.counts.events} 个事件</span>
      <span>最近更新 {beijingParts(view.fetchedAt).dateTime}（北京时间），每天更新两次</span>
      {partial && staleHours <= 26 && <span className="fn-meta__warn">部分来源本次没有取到，列表可能不完整。</span>}
    </div>}

    {state.status === 'loading' && <p className="fn-status" role="status">正在整理最近一周的财经要闻…</p>}
    {state.status === 'error' && <LoadError reason="财经要闻暂时取不到，请稍后重试。" onRetry={retry} />}
    {view && <>
      {staleHours > 26 && <Callout tone="warn" className="fn-notice">
        <p>新闻已有 {staleHours} 小时没有更新，可能缺少最新消息。</p>
        {partial && <p>部分来源本次没有取到，列表可能不完整。</p>}
      </Callout>}
      <div className="fn-layout">
        <HeadlineList view={view} />
        <aside className="fn-side">
          <HotBoard hot={view.hot} />
        </aside>
        <DayTimeline view={view} events={events} total={view.events.length} hasFilter={active} onClear={clearFilter}
          toolbar={<NewsFilters filter={filter} onChange={updateFilter} onClear={clearFilter} />} />
      </div>
      <footer className="fn-footer">新闻按规则自动归类，可能有遗漏、误分类或后续更正；重要事实请核对原始公告。来源：华尔街见闻。不构成投资建议。</footer>
    </>}
  </Page>
}
