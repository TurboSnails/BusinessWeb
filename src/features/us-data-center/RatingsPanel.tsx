import React, { useMemo, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { EmptyState, Segmented, Stat, StatGrid } from '../../components/ui'
import { filterRatings, parseRatings, RATING_ACTION_LABEL, targetChangePct, useDailySnapshot, type RatingFilter, type RatingRow, type RatingsData } from './daily'
import { Loading, RefreshButton } from './DataChrome'
import { SnapshotError, SnapshotMeta, SourceFooter, StaleNotice, SymbolLink } from './DailyChrome'
import { DataTable, matchSymbol, type Col } from './DataTable'
import { formatChange, formatPrice } from './format'
import { PanelGuide } from './PanelGuide'
import './daily-panels.css'

const FILTERS: { id: RatingFilter; label: string }[] = [
  { id: 'rating', label: '评级上下调' },
  { id: 'init', label: '首次覆盖' },
  { id: 'target', label: '目标价变动' },
  { id: 'all', label: '全部' },
]

type Symbols = RatingsData['symbols']
const actionTone = (row: RatingRow): string | undefined => (row.action === 'up' ? 'up' : row.action === 'down' ? 'down' : undefined)

const ratingCols = (symbols: Symbols): Col<RatingRow>[] => [
  {
    id: 'symbol', head: '代码 / 公司', sortValue: row => row.symbol,
    render: row => <><SymbolLink symbol={row.symbol} lib={symbols[row.symbol]?.m ?? null} /><small className="usdc-dt__name">{symbols[row.symbol]?.n || row.symbol}</small></>,
  },
  { id: 'date', head: '日期', num: true, sortValue: row => row.date, firstDir: 'desc', render: row => row.date },
  { id: 'firm', head: '券商', className: 'usdc-ratings-firm', hint: '发布这次评级的券商或研究公司，名称保留英文原文。', sortValue: row => row.firm || null, render: row => row.firm || '—' },
  {
    id: 'action', head: '动作', hint: '上调 / 下调 = 评级档位变了；首次覆盖 = 这家券商第一次给这只股票评级；维持 / 重申 = 评级没变、只改了目标价。',
    sortValue: row => RATING_ACTION_LABEL[row.action], render: row => RATING_ACTION_LABEL[row.action], cellProps: row => ({ 'data-change': actionTone(row) }),
  },
  {
    id: 'grade', head: '评级', hint: '箭头左边是原评级，右边是新评级，保留券商原文；常见评级的意思见上方「名词解释」。',
    render: row => (row.fromGrade && row.toGrade && row.fromGrade !== row.toGrade ? <>{row.fromGrade} → <strong>{row.toGrade}</strong></> : row.toGrade ?? row.fromGrade ?? '—'),
  },
  {
    id: 'target', head: '目标价', num: true, hint: '分析师估计的 12 个月后股价（美元）；小字是相对原目标价的变化，排序也按这个变化幅度。', sortValue: row => targetChangePct(row),
    render: row => {
      if (row.target === null) return '—'
      const pct = targetChangePct(row)
      return <>{row.priorTarget ? <>{formatPrice(row.priorTarget)} → {formatPrice(row.target)}</> : formatPrice(row.target)}{pct !== null && <small>{formatChange(pct)}</small>}</>
    },
    cellProps: row => {
      const pct = row.target === null ? null : targetChangePct(row)
      return { 'data-change': pct === null ? undefined : pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat' }
    },
  },
]

export default function RatingsPanel(): JSX.Element {
  const [filter, setFilter] = useState<RatingFilter>('rating')
  const { state, retry } = useDailySnapshot('us-analyst-ratings.json', parseRatings)
  const rows = useMemo(() => state.status === 'ready' ? filterRatings(state.data, filter) : [], [state, filter])
  const symbols = state.status === 'ready' ? state.data.symbols : null
  const cols = useMemo(() => ratingCols(symbols ?? {}), [symbols])
  return <section className="usdc-panel" aria-labelledby="usdc-ratings-title">
    <div className="usdc-panel__head">
      <div><h2 id="usdc-ratings-title">分析师评级变动</h2><p>券商对美股的评级上调、下调、首次覆盖和目标价调整。</p></div>
      <RefreshButton onClick={retry} loading={state.status === 'loading'} />
    </div>
    <PanelGuide
      what="券商分析师对本站公司库约 580 家美股的评级调整（比如从「持有」调到「买入」）、首次覆盖和目标价变化，只看最近 10 天。"
      how="先选类型，再在表格上方输入代码、公司或券商名筛选；同一家公司如果有几家券商同方向调整，比单独一条更值得看。"
      watch="分析师观点经常变，也常常落后于股价；各家评级叫法不同，页面保留原文。"
      terms={[
        ['偏看好的评级', 'Buy、Strong Buy、Overweight、Outperform 等。'],
        ['中性评级', 'Hold、Neutral、Equal-Weight、Market Perform 等。'],
        ['偏看淡的评级', 'Sell、Underweight、Underperform 等。'],
        ['目标价', '分析师估计这只股票 12 个月后值多少钱，不是承诺。'],
        ['首次覆盖', '这家券商第一次开始研究并给这只股票评级。'],
      ]}
    />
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
      <Segmented label="评级变动类型" items={FILTERS} value={filter} onChange={setFilter} />
      {rows.length === 0
        ? <EmptyState title="没有符合条件的评级变动"><p>换个类型再看。</p></EmptyState>
        : <DataTable key={filter} rows={rows} cols={cols} rowKey={(row, index) => `${row.symbol}-${row.date}-${row.firm}-${index}`} pageSize={30}
          caption="分析师评级变动，按日期从新到旧" defaultOrder="按日期从新到旧"
          search={{
            placeholder: '代码、公司或券商',
            match: (row, q) => matchSymbol(row.symbol, symbols?.[row.symbol]?.n, q) || row.firm.toLowerCase().includes(q.trim().toLowerCase()),
          }} />}
      <SourceFooter>来源：<a href={state.data.sourceUrl} target="_blank" rel="noreferrer">Yahoo Finance<ExternalLink size={11} aria-hidden="true" /></a> 分析师评级变动（与个股查询「分析师」页签同源），评级名称保留券商原文。日期按 UTC 记。</SourceFooter>
    </>}
  </section>
}
