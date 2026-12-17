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
  { id: 'opposite', label: '方向相反' },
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
    id: 'action', head: '动作', hint: '上调 / 下调 = 评级档位变了；首次覆盖 = 这家券商第一次给这只股票评级；维持 / 重申 = 档位没变、只改了目标价。',
    sortValue: row => RATING_ACTION_LABEL[row.action], render: row => RATING_ACTION_LABEL[row.action], cellProps: row => ({ 'data-change': actionTone(row) }),
  },
  {
    id: 'grade', head: '评级', hint: '「原」是调整前，「新」是调整后，保留券商原文；常见评级的意思见上方「名词解释」。',
    render: row => (row.fromGrade && row.toGrade && row.fromGrade !== row.toGrade
      ? <>原 {row.fromGrade} → <strong>新 {row.toGrade}</strong></>
      : row.toGrade ? <>新 {row.toGrade}</> : row.fromGrade ? <>原 {row.fromGrade}</> : '—'),
  },
  {
    id: 'target', head: '目标价', num: true, hint: '券商给出的目标价（美元）；有前值时「原 → 新」，小字是相对原目标价的变化，排序也按这个变化幅度。没给目标价时显示「—」，不是 0。', sortValue: row => targetChangePct(row),
    render: row => {
      if (row.target == null) return '—'
      const pct = targetChangePct(row)
      return <>{row.priorTarget != null ? <>原 {formatPrice(row.priorTarget)} → 新 {formatPrice(row.target)}</> : <>新 {formatPrice(row.target)}</>}{pct !== null && <small>{formatChange(pct)}</small>}</>
    },
    cellProps: row => {
      if (row.target == null) return { 'data-change': undefined }
      const pct = targetChangePct(row)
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
      what="这里记录公司库内美股的评级调整、首次覆盖和目标价变化。时间范围见表格上方。"
      how="默认展示评级上调和下调。只改目标价的记录可在「目标价变动」或「全部」中查看。切换筛选不改变汇总数字。"
      watch="动作列看评级档位，目标价列看价位，两者可以相反（例如档位上调但目标价下调）。分析师观点经常变，也常常落后于股价；各家评级叫法不同，页面保留原文。"
      terms={[
        ['偏看好的评级', 'Buy、Strong Buy、Overweight、Outperform 等。'],
        ['中性评级', 'Hold、Neutral、Equal-Weight、Market Perform 等。'],
        ['偏看淡的评级', 'Sell、Underweight、Underperform 等。'],
        ['目标价', '券商对股价的估计，期限以原报告为准。缺失时显示「—」。'],
        ['首次覆盖', '这家券商第一次开始研究并给这只股票评级。'],
        ['维持 / 重申', '评级档位没变，但目标价改了。档位和目标价都没变的已不收录；默认筛「评级上下调」时也看不到这类，要看请点「目标价变动」或「全部」。'],
      ]}
    />
    {state.status === 'loading' && <Loading label="正在读取评级变动快照…" />}
    {state.status === 'error' && <SnapshotError state={state} onRetry={retry} />}
    {state.status === 'ready' && <>
      <SnapshotMeta dateLabel="最新评级日" zone="UTC" asOf={state.data.asOf} fetchedAt={state.data.fetchedAt} />
      <StaleNotice zone="UTC" asOf={state.data.asOf} />
      <p className="usdc-source">
        采集范围为{state.data.universe.label}，共 {state.data.universe.count} 只。统计从采集日往前推 {state.data.windowDays} 天至采集日的变动。
        默认显示评级上调和下调。选择「全部」可查看首次覆盖和只调整目标价的记录。「方向相反」只列出评级上调但目标价下调，或评级下调但目标价上调的记录。
        {state.data.universe.failed > 0 && ` 本次有 ${state.data.universe.failed} 只未取得数据。`}
        {state.data.universe.failedSymbols.length > 0 && <span> {state.data.universe.failedSymbols.join('、')} 的评级是否有变动仍待核实。</span>}
        {state.data.truncated && ' 记录较多，只保留最新的一部分。'}
      </p>
      <StatGrid className="usdc-daily-stats">
        <Stat label="评级上调" value={state.data.counts.up} sub="筛选前合计" />
        <Stat label="评级下调" value={state.data.counts.down} sub="筛选前合计" />
        <Stat label="首次覆盖" value={state.data.counts.init} sub="筛选前合计" />
        <Stat label="目标价 上调 / 下调" value={`${state.data.counts.targetUp} / ${state.data.counts.targetDown}`} sub="筛选前合计" />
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
