import React, { useMemo, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { EmptyState, Segmented, Stat, StatGrid } from '../../components/ui'
import { filterRatings, parseRatings, RATING_ACTION_LABEL, targetChangePct, useDailySnapshot, type RatingFilter, type RatingRow } from './daily'
import { Loading, RefreshButton } from './DataChrome'
import { SnapshotError, SnapshotMeta, SourceFooter, StaleNotice, SymbolLink } from './DailyChrome'
import { formatChange, formatPrice } from './format'
import './daily-panels.css'

const FILTERS: { id: RatingFilter; label: string }[] = [
  { id: 'rating', label: '评级上下调' },
  { id: 'init', label: '首次覆盖' },
  { id: 'target', label: '目标价变动' },
  { id: 'all', label: '全部' },
]
const PAGE = 60

function GradeCell({ row }: { row: RatingRow }): JSX.Element {
  const from = row.fromGrade, to = row.toGrade
  return <td data-label="评级">
    {from && to && from !== to ? <>{from} → <strong>{to}</strong></> : to ?? from ?? '—'}
  </td>
}

function TargetCell({ row }: { row: RatingRow }): JSX.Element {
  const pct = targetChangePct(row)
  if (row.target === null) return <td data-label="目标价">—</td>
  return <td data-label="目标价" data-change={pct === null ? undefined : pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat'}>
    {row.priorTarget ? <>{formatPrice(row.priorTarget)} → {formatPrice(row.target)}</> : formatPrice(row.target)}
    {pct !== null && <small>{formatChange(pct)}</small>}
  </td>
}

export default function RatingsPanel(): JSX.Element {
  const [filter, setFilter] = useState<RatingFilter>('rating')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const { state, retry } = useDailySnapshot('us-analyst-ratings.json', parseRatings)
  const rows = useMemo(() => state.status === 'ready' ? filterRatings(state.data, filter, query) : [], [state, filter, query])
  const changeFilter = (next: RatingFilter) => { setFilter(next); setLimit(PAGE) }
  return <section className="usdc-panel" aria-labelledby="usdc-ratings-title">
    <div className="usdc-panel__head">
      <div><h2 id="usdc-ratings-title">分析师评级变动</h2><p>券商对美股的评级上调、下调、首次覆盖和目标价调整。</p></div>
      <RefreshButton onClick={retry} loading={state.status === 'loading'} />
    </div>
    {state.status === 'loading' && <Loading label="正在读取评级变动快照…" />}
    {state.status === 'error' && <SnapshotError state={state} onRetry={retry} />}
    {state.status === 'ready' && <>
      <SnapshotMeta dateLabel="最新评级日" asOf={state.data.asOf} fetchedAt={state.data.fetchedAt} />
      <StaleNotice asOf={state.data.asOf} />
      <p className="usdc-source">
        覆盖{state.data.universe.label}共 {state.data.universe.count} 只，不是全市场；列出最近 {state.data.windowDays} 天评级或目标价有变化的记录，评级和目标价都没变的「维持 / 重申」已略去。
        {state.data.universe.failed > 0 && ` 本次有 ${state.data.universe.failed} 只没取到。`}
        {state.data.truncated && ' 记录较多，只保留最新的一部分。'}
      </p>
      <StatGrid className="usdc-daily-stats">
        <Stat label="评级上调" value={state.data.counts.up} />
        <Stat label="评级下调" value={state.data.counts.down} />
        <Stat label="首次覆盖" value={state.data.counts.init} />
        <Stat label="目标价 上调 / 下调" value={`${state.data.counts.targetUp} / ${state.data.counts.targetDown}`} />
      </StatGrid>
      <Segmented label="评级变动类型" items={FILTERS} value={filter} onChange={changeFilter} />
      <div className="usdc-toolbar usdc-daily-toolbar">
        <label>筛选<input type="search" value={query} onChange={event => { setQuery(event.target.value); setLimit(PAGE) }} placeholder="代码、公司或机构" aria-label="按代码、公司或机构筛选" /></label>
        <span className="usdc-daily-count" aria-live="polite">{rows.length} 条</span>
      </div>
      {rows.length === 0 ? <EmptyState title="没有符合条件的评级变动"><p>换个类型或清空筛选再看。</p></EmptyState> : <>
        <div className="usdc-table-wrap"><table className="usdc-table usdc-ratings-table">
          <caption className="visually-hidden">分析师评级变动，按日期从新到旧</caption>
          <thead><tr><th scope="col">代码</th><th scope="col">公司</th><th scope="col">日期</th><th scope="col">机构</th><th scope="col">动作</th><th scope="col">评级</th><th scope="col">目标价</th></tr></thead>
          <tbody>{rows.slice(0, limit).map((row, index) => {
            const meta = state.data.symbols[row.symbol]
            return <tr key={`${row.symbol}-${row.date}-${row.firm}-${index}`}>
              <th scope="row"><SymbolLink symbol={row.symbol} lib={meta?.m ?? null} /></th>
              <td data-label="公司" className="usdc-company">{meta?.n || row.symbol}</td>
              <td data-label="日期">{row.date}</td>
              <td data-label="机构" className="usdc-ratings-firm">{row.firm || '—'}</td>
              <td data-label="动作" data-change={row.action === 'up' ? 'up' : row.action === 'down' ? 'down' : undefined}>{RATING_ACTION_LABEL[row.action]}</td>
              <GradeCell row={row} />
              <TargetCell row={row} />
            </tr>
          })}</tbody>
        </table></div>
        {rows.length > limit && <button type="button" className="tool-btn usdc-daily-more" onClick={() => setLimit(value => value + PAGE)}>再显示 {Math.min(PAGE, rows.length - limit)} 条（共 {rows.length} 条）</button>}
      </>}
      <SourceFooter>来源：<a href={state.data.sourceUrl} target="_blank" rel="noreferrer">Yahoo Finance<ExternalLink size={11} aria-hidden="true" /></a> 分析师评级变动（与个股查询「分析师」页签同源），评级名称保留券商原文。日期按 UTC 记。</SourceFooter>
    </>}
  </section>
}
