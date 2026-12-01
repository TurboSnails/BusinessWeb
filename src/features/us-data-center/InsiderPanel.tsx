import React, { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { EmptyState, Segmented } from '../../components/ui'
import { formatUsdAmount, insiderTitleZh, parseInsider, useDailySnapshot, type InsiderCluster, type InsiderData, type InsiderTrade } from './daily'
import { Loading, RefreshButton } from './DataChrome'
import { PartialNotice, SnapshotError, SnapshotMeta, SourceFooter, StaleNotice, SymbolLink } from './DailyChrome'
import { DataTable, matchSymbol, type Col } from './DataTable'
import { formatPrice } from './format'
import { PanelGuide } from './PanelGuide'
import './daily-panels.css'

type InsiderMode = 'clusters' | 'buys' | 'sells'
const MODES: { id: InsiderMode; label: string }[] = [
  { id: 'clusters', label: '聚集买入' },
  { id: 'buys', label: '大额买入' },
  { id: 'sells', label: '大额卖出' },
]
const SECTION_LABEL: Record<InsiderMode, string> = { clusters: '聚集买入', buys: '大额买入', sells: '大额卖出' }

const dateOnly = (value: string | null) => value?.slice(0, 10) ?? '—'
/** 持股变化：「New」= 新进（排最前），其余取百分比数字 */
const deltaValue = (value: string | null): number | null => {
  if (!value) return null
  if (value === 'New') return Number.MAX_SAFE_INTEGER
  const number = Number.parseFloat(value.replace(/[^\d.+-]/g, ''))
  return Number.isFinite(number) ? number : null
}
const deltaText = (value: string | null): string => (value === 'New' ? '新进' : value ?? '—')
const searchInsider = { placeholder: '筛选代码或公司名', match: (row: { ticker: string; company: string }, q: string) => matchSymbol(row.ticker, row.company, q) }

const HINTS = {
  date: '上面是向 SEC 申报的日期，下面小字是实际交易日期。',
  delta: '这次交易让内部人持股变化了多少；「新进」表示原来不持有。',
  value: '成交股数 × 价格，单位美元。',
}

const symbolCol = <T extends { ticker: string; company: string; lib: InsiderTrade['lib'] }>(tag?: (row: T) => React.ReactNode, sub?: (row: T) => string | null): Col<T> => ({
  id: 'symbol', head: '代码 / 公司', sortValue: row => row.ticker,
  render: row => <><SymbolLink symbol={row.ticker} lib={row.lib} />{tag?.(row)}<small className="usdc-dt__name">{row.company}</small>
    {sub?.(row) && <small className="usdc-dt__name">{sub(row)}</small>}</>,
})
const dateCol = <T extends { filed: string | null; tradeDate: string }>(): Col<T> => ({
  id: 'filed', head: '申报 / 交易', num: true, hint: HINTS.date, sortValue: row => row.filed,
  render: row => <>{dateOnly(row.filed)}<small>交易于 {row.tradeDate}</small></>,
})

const CLUSTER_COLS: Col<InsiderCluster>[] = [
  symbolCol<InsiderCluster>(undefined, row => row.industry || null),
  dateCol<InsiderCluster>(),
  { id: 'insiders', head: '买入人数', num: true, hint: '这次合并统计里有几名内部人买入。', sortValue: row => row.insiders, render: row => `${row.insiders ?? '—'} 人` },
  { id: 'price', head: '均价', num: true, hint: '这些买入的平均成交价。', sortValue: row => row.price, render: row => (row.price === null ? '—' : formatPrice(row.price)) },
  { id: 'value', head: '合计金额', num: true, hint: HINTS.value, sortValue: row => row.value, render: row => formatUsdAmount(row.value), cellProps: () => ({ 'data-change': 'up' }) },
  { id: 'delta', head: '持股变化', num: true, hint: HINTS.delta, sortValue: row => deltaValue(row.deltaOwn), render: row => deltaText(row.deltaOwn) },
]

const TRADE_COLS: Col<InsiderTrade>[] = [
  symbolCol<InsiderTrade>(row => row.cluster && <span className="usdc-daily-tag" title="同一公司 10 天内有 2 名以上内部人买入">聚集</span>),
  dateCol<InsiderTrade>(),
  {
    id: 'who', head: '内部人 · 职务', className: 'usdc-insider-who', hint: '申报人的名字和在公司的职务（已译成中文，认不出的保留原文）。', sortValue: row => row.insider,
    render: row => <>{row.insider}<small title={row.title}>{insiderTitleZh(row.title)}</small></>,
  },
  {
    id: 'type', head: '方向', sortValue: row => row.type, render: row => (row.type === 'buy' ? '买入' : row.type === 'sell' ? '卖出' : '其他'),
    cellProps: row => ({ 'data-change': row.type === 'buy' ? 'up' : row.type === 'sell' ? 'down' : 'flat' }),
  },
  { id: 'price', head: '价格', num: true, sortValue: row => row.price, render: row => (row.price === null ? '—' : formatPrice(row.price)) },
  {
    id: 'value', head: '金额', num: true, hint: `${HINTS.value}小字「Form 4」可打开 SEC 原始申报。`, sortValue: row => row.value,
    render: row => <>{formatUsdAmount(row.value)}{row.formUrl && <small><a href={row.formUrl} target="_blank" rel="noreferrer">Form 4<ExternalLink size={11} aria-hidden="true" /></a></small>}</>,
  },
  { id: 'delta', head: '持股变化', num: true, hint: HINTS.delta, sortValue: row => deltaValue(row.deltaOwn), render: row => deltaText(row.deltaOwn) },
]

function modeHint(data: InsiderData, mode: InsiderMode): string {
  if (mode === 'clusters') return `同一公司在短期内有多名内部人公开市场买入，已按公司合并；买入行里另标「聚集」= ${data.clusterWindowDays} 天内有 2 名以上内部人买入。`
  const screen = data.screens[mode]
  return `近 ${screen.filedWithinDays} 天申报、单笔金额至少 ${formatUsdAmount(screen.minValueK * 1000)} 的公开市场${mode === 'buys' ? '买入' : '卖出'}（不含期权行权、赠与等），按申报时间从新到旧。`
}

export default function InsiderPanel(): JSX.Element {
  const [mode, setMode] = useState<InsiderMode>('clusters')
  const { state, retry } = useDailySnapshot('us-insider-trades.json', parseInsider)
  return <section className="usdc-panel" aria-labelledby="usdc-insider-title">
    <div className="usdc-panel__head">
      <div><h2 id="usdc-insider-title">公司内部交易（全市场）</h2><p>董事、高管和大股东在公开市场买卖自家股票的申报记录。</p></div>
      <RefreshButton onClick={retry} loading={state.status === 'loading'} />
    </div>
    <Segmented label="内部交易类型" items={MODES} value={mode} onChange={setMode} />
    <PanelGuide
      what="公司董事、高管和持股 10% 以上的大股东（统称「内部人」）买卖自家股票后，必须向美国证监会（SEC）递交 Form 4 申报。这里汇总近期金额较大的申报。"
      how="先看「聚集买入」：同一家公司短期内有多名内部人一起掏钱买入；再看大额买入、卖出。点表头「金额」可找出最大的几笔。"
      watch="申报后公开数据，有 2 个工作日左右延迟。内部人卖出常出于纳税、分散持仓或预设计划，信息量通常小于买入；多人同时买入更值得留意，但都不代表股价方向。"
      terms={[
        ['内部人', '公司董事、高管，以及持股 10% 以上的股东。'],
        ['Form 4', '内部人交易后 2 个工作日内必须递交的申报表，写明日期、股数、价格。'],
        ['公开市场买入', '像普通投资者一样在市场上用自己的钱买入，不含期权行权、股权激励和赠与。'],
        ['聚集买入', '同一公司在 10 天内有 2 名以上内部人买入。'],
      ]}
    />
    {state.status === 'loading' && <Loading label="正在读取内部交易快照…" />}
    {state.status === 'error' && <SnapshotError state={state} onRetry={retry} />}
    {state.status === 'ready' && (() => {
      const { data } = state
      const current = data.sections[mode]
      const failed = (Object.keys(data.sections) as InsiderMode[]).filter(key => !data.sections[key].ok).map(key => ({ label: SECTION_LABEL[key], fetchedAt: data.sections[key].fetchedAt }))
      return <>
        <SnapshotMeta dateLabel="最新申报日" asOf={data.asOf} fetchedAt={data.fetchedAt} />
        <StaleNotice asOf={data.asOf} />
        <PartialNotice parts={failed} />
        <p className="usdc-source">{modeHint(data, mode)}</p>
        {current.rows.length === 0
          ? <EmptyState title={`暂时没有${SECTION_LABEL[mode]}记录`}><p>可以稍后刷新，或切换其他类型。</p></EmptyState>
          : mode === 'clusters'
            ? <DataTable key="clusters" rows={data.sections.clusters.rows} cols={CLUSTER_COLS} rowKey={row => `${row.ticker}-${row.filed}`} search={searchInsider}
              caption="聚集买入：同一公司多名内部人近期买入，按申报时间从新到旧" defaultOrder="按申报时间从新到旧" rowClassName={() => 'usdc-insider-row--cluster'} />
            : <DataTable key={mode} rows={data.sections[mode].rows} cols={TRADE_COLS} rowKey={(row, index) => `${row.ticker}-${row.filed}-${row.insider}-${index}`} search={searchInsider}
              caption={`${SECTION_LABEL[mode]}：单笔申报，按申报时间从新到旧`} defaultOrder="按申报时间从新到旧" rowClassName={row => (row.cluster ? 'usdc-insider-row--cluster' : undefined)} />}
        <SourceFooter>来源：<a href={data.sourceUrl} target="_blank" rel="noreferrer">OpenInsider<ExternalLink size={11} aria-hidden="true" /></a>（整理自 SEC Form 4 申报）。代码标「研究页」的可打开站内公司研究，其余跳到个股查询。</SourceFooter>
      </>
    })()}
  </section>
}
