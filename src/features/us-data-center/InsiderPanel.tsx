import React, { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { EmptyState, Segmented } from '../../components/ui'
import { amountSortValue, formatUsdAmount, insiderTitleZh, insiderTradeLabel, parseInsider, useDailySnapshot, type InsiderCluster, type InsiderData, type InsiderTrade } from './daily'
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
  { id: 'value', head: '合计金额', num: true, hint: '多名内部人的买入金额合计，单位美元。可到 SEC 按公司核对各份申报。', sortValue: row => amountSortValue(row.value),
    render: row => <>{formatUsdAmount(row.value)}{row.issuerCik && <small>
      <a href={`https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${row.issuerCik}&type=4&owner=include&count=40`}
        aria-label={`${row.ticker} 在 SEC 的 Form 4 申报列表`} target="_blank" rel="noreferrer">申报列表<ExternalLink size={11} aria-hidden="true" /></a>
    </small>}</>,
    cellProps: () => ({ 'data-change': 'up' }),
  },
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
    id: 'type', head: '方向', hint: 'P 和 S 分别表示买入和卖出，均可包含私下交易。Sale+OE 表示这份申报还涉及期权行权。',
    sortValue: row => insiderTradeLabel(row), render: row => insiderTradeLabel(row),
    cellProps: row => ({ 'data-change': row.type === 'buy' ? 'up' : row.type === 'sell' ? 'down' : 'flat' }),
  },
  { id: 'price', head: '价格', num: true, sortValue: row => row.price, render: row => (row.price === null ? '—' : formatPrice(row.price)) },
  {
    id: 'value', head: '金额', num: true, hint: `${HINTS.value}小字「Form 4」可打开 SEC 原始申报。`, sortValue: row => amountSortValue(row.value),
    render: row => <>{formatUsdAmount(row.value)}{row.formUrl && <small><a href={row.formUrl} target="_blank" rel="noreferrer">Form 4<ExternalLink size={11} aria-hidden="true" /></a></small>}</>,
  },
  { id: 'delta', head: '持股变化', num: true, hint: HINTS.delta, sortValue: row => deltaValue(row.deltaOwn), render: row => deltaText(row.deltaOwn) },
]

function modeHint(data: InsiderData, mode: InsiderMode): string {
  if (mode === 'clusters') return `按公司汇总多人买入。「申报列表」列出该公司近期的 Form 4，可能包含卖出、授予等其他交易。大额买入表中的「聚集」表示 ${data.clusterWindowDays} 天内有 2 名以上内部人买入。`
  const screen = data.screens[mode]
  if (mode === 'buys') {
    return `近 ${screen.filedWithinDays} 天申报、单笔金额至少 ${formatUsdAmount(screen.minValueK * 1000)} 的买入（P - Purchase，不含期权行权、赠与等），按申报时间从新到旧。`
  }
  return `近 ${screen.filedWithinDays} 天申报、单笔金额至少 ${formatUsdAmount(screen.minValueK * 1000)} 的卖出申报（含「S - Sale」与「S - Sale+OE」，后者涉及期权行权），按申报时间从新到旧。`
}

export default function InsiderPanel(): JSX.Element {
  const [mode, setMode] = useState<InsiderMode>('clusters')
  const { state, retry } = useDailySnapshot('us-insider-trades.json', parseInsider)
  return <section className="usdc-panel" aria-labelledby="usdc-insider-title">
    <div className="usdc-panel__head">
      <div><h2 id="usdc-insider-title">公司内部交易（全市场）</h2><p>董事、高管和大股东买卖自家公司证券的申报记录。</p></div>
      <RefreshButton onClick={retry} loading={state.status === 'loading'} />
    </div>
    <Segmented label="内部交易类型" items={MODES} value={mode} onChange={setMode} />
    <PanelGuide
      what="这里汇总董事、高管及大股东向美国证券交易委员会（SEC）申报的交易。买入和卖出都可能在公开市场成交，也可能是私下交易。"
      how="「聚集买入」按公司合并。切换到大额买入或卖出，点「金额」按成交金额大小排序，点 Form 4 查原件。"
      watch="交易日和申报日可能不同。卖出可能与纳税、分散持仓或预设计划有关，仅凭交易方向无法判断动机。"
      terms={[
        ['内部人', '公司董事、高管，以及持股超过 10% 的股东。'],
        ['Form 4', '记录交易日期、股数和价格等信息，通常在交易后两个工作日内申报。'],
        ['买入和卖出', 'Form 4 中 P 表示买入，S 表示卖出。代码本身不能区分公开市场和私下交易。'],
        ['卖出（含行权）', 'OpenInsider 将同时涉及卖出和期权行权的记录标为 Sale+OE。具体股数和时间请核对原件。'],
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
        <SourceFooter>来源：<a href={data.sourceUrl} target="_blank" rel="noreferrer">OpenInsider<ExternalLink size={11} aria-hidden="true" /></a>（整理自 SEC Form 4 申报）。<a href="https://www.sec.gov/files/form4.pdf#page=11" target="_blank" rel="noreferrer">SEC 交易代码说明</a>。代码标「研究页」的可打开站内公司研究，其余跳到个股查询。</SourceFooter>
      </>
    })()}
  </section>
}
