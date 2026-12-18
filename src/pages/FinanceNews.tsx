import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Callout, LoadError, Page } from '../components/ui'
import { DayTimeline } from '../features/finance-news/components/DayTimeline'
import { HeadlineList } from '../features/finance-news/components/HeadlineList'
import { HotBoard } from '../features/finance-news/components/HotBoard'
import { NewsFilters } from '../features/finance-news/components/NewsFilters'
import { beijingParts, shortDay } from '../features/finance-news/format'
import { filterEvents, filterFromSearch, filterToSearch, type NewsFilter } from '../features/finance-news/filters'
import { parseFinanceNews } from '../features/finance-news/parse'
import type { FinanceNewsView } from '../features/finance-news/types'
import { isAbortError, loadDataset } from '../utils/dataJson'
import '../features/finance-news/financeNews.css'

type LoadState = { status: 'loading' } | { status: 'ready'; view: FinanceNewsView } | { status: 'error' }

export default function FinanceNews(): JSX.Element {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [searchParams, setSearchParams] = useSearchParams()
  const filter = useMemo(() => filterFromSearch(searchParams), [searchParams])

  useEffect(() => {
    const controller = new AbortController()
    setState({ status: 'loading' })
    loadDataset('finance-news/week.json', null, { signal: controller.signal, fresh: attempt > 0 })
      .then(result => parseFinanceNews(result.data))
      .then(view => { if (!controller.signal.aborted) setState({ status: 'ready', view }) })
      .catch((error: unknown) => {
        if (!controller.signal.aborted && !isAbortError(error)) setState({ status: 'error' })
      })
    return () => controller.abort()
  }, [attempt])

  const updateFilter = useCallback((next: Partial<NewsFilter>) => {
    setSearchParams(current => filterToSearch({ ...filterFromSearch(current), ...next }), { replace: true })
  }, [setSearchParams])
  const clearFilter = useCallback(() => setSearchParams(new URLSearchParams(), { replace: true }), [setSearchParams])
  const retry = useCallback(() => setAttempt(value => value + 1), [])

  const view = state.status === 'ready' ? state.view : null
  const events = useMemo(() => view ? filterEvents(view, filter) : [], [view, filter])
  const active = Boolean(filterToSearch(filter).toString())
  const staleHours = view ? Math.floor((Date.now() - Date.parse(view.fetchedAt)) / 3_600_000) : 0
  const partial = view ? Object.values(view.sourceStatus).some(value => value === 'carried' || value === 'error') : false

  return <Page className="fn-page">
    <header className="fn-hero">
      <h1>财经热点</h1>
      <p className="fn-hero__intro">最近一周的财经要闻，按事件整理。只列标题和摘录，点开读原文。不构成投资建议。</p>
      {view && <>
        <p className="fn-hero__meta">{shortDay(view.window.from)}–{shortDay(view.window.to)} · 每天更新两次 · 最近更新 {beijingParts(view.fetchedAt).dateTime}</p>
        <div className="fn-hero__secondary">
          <span>近 7 天 {view.counts.items} 条 / 归并为 {view.counts.events} 个事件</span>
          <nav className="fn-hero__links" aria-label="其他新闻入口">
            <Link to="/invest/us-data?tab=flash">看实时快讯 →</Link>
            <Link to="/invest/us-data?tab=news">美股英文新闻 →</Link>
          </nav>
        </div>
      </>}
    </header>

    {state.status === 'loading' && <p className="fn-status" role="status">正在整理最近一周的财经要闻…</p>}
    {state.status === 'error' && <LoadError reason="财经要闻暂时取不到，请稍后重试。" onRetry={retry} />}
    {view && <>
      <div className="fn-notices">
        {staleHours > 26 && <Callout tone="warn"><p>新闻已有 {staleHours} 小时没有更新，可能缺少最新消息。</p></Callout>}
        {partial && <Callout tone="warn"><p>部分来源本次没有取到，列表可能不完整。</p></Callout>}
      </div>
      <HeadlineList view={view} />
      <NewsFilters filter={filter} onChange={updateFilter} onClear={clearFilter} />
      <DayTimeline view={view} events={events} hasFilter={active} onClear={clearFilter} />
      <HotBoard hot={view.hot} />
      <footer className="fn-footer">新闻按规则自动归类，可能有遗漏、误分类或后续更正；重要事实请核对原始公告。来源：华尔街见闻。不构成投资建议。</footer>
    </>}
  </Page>
}
