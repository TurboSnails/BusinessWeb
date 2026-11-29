import React, { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { Callout, EmptyState, Segmented } from '../../components/ui'
import { formatUsdAmount, insiderTitleZh, parseInsider, useDailySnapshot, type InsiderCluster, type InsiderData, type InsiderTrade } from './daily'
import { Loading, RefreshButton } from './DataChrome'
import { PartialNotice, SnapshotError, SnapshotMeta, SourceFooter, StaleNotice, SymbolLink } from './DailyChrome'
import { formatPrice } from './format'
import './daily-panels.css'

type InsiderMode = 'clusters' | 'buys' | 'sells'
const MODES: { id: InsiderMode; label: string }[] = [
  { id: 'clusters', label: '聚集买入' },
  { id: 'buys', label: '大额买入' },
  { id: 'sells', label: '大额卖出' },
]
const SECTION_LABEL: Record<InsiderMode, string> = { clusters: '聚集买入', buys: '大额买入', sells: '大额卖出' }

const dateOnly = (value: string | null) => value?.slice(0, 10) ?? '—'

function DateCell({ filed, tradeDate }: { filed: string | null; tradeDate: string }): JSX.Element {
  return <td data-label="申报 / 交易">{dateOnly(filed)}<small>交易于 {tradeDate}</small></td>
}

function ClusterTable({ rows }: { rows: InsiderCluster[] }): JSX.Element {
  return <div className="usdc-table-wrap"><table className="usdc-table usdc-insider-table">
    <caption className="visually-hidden">聚集买入：同一公司多名内部人近期买入，按申报时间从新到旧</caption>
    <thead><tr><th scope="col">代码</th><th scope="col">公司</th><th scope="col">申报 / 交易</th><th scope="col">买入人数</th><th scope="col">均价</th><th scope="col">合计金额</th><th scope="col">持股变化</th></tr></thead>
    <tbody>{rows.map(row => <tr key={`${row.ticker}-${row.filed}`} className="usdc-insider-row--cluster">
      <th scope="row"><SymbolLink symbol={row.ticker} lib={row.lib} /></th>
      <td data-label="公司" className="usdc-company">{row.company}{row.industry && <small>{row.industry}</small>}</td>
      <DateCell filed={row.filed} tradeDate={row.tradeDate} />
      <td data-label="买入人数">{row.insiders ?? '—'} 人</td>
      <td data-label="均价">{row.price === null ? '—' : formatPrice(row.price)}</td>
      <td data-label="合计金额" data-change="up">{formatUsdAmount(row.value)}</td>
      <td data-label="持股变化">{row.deltaOwn === 'New' ? '新进' : row.deltaOwn ?? '—'}</td>
    </tr>)}</tbody>
  </table></div>
}

function TradeTable({ rows, mode }: { rows: InsiderTrade[]; mode: 'buys' | 'sells' }): JSX.Element {
  return <div className="usdc-table-wrap"><table className="usdc-table usdc-insider-table">
    <caption className="visually-hidden">{SECTION_LABEL[mode]}：单笔申报，按申报时间从新到旧</caption>
    <thead><tr><th scope="col">代码</th><th scope="col">公司</th><th scope="col">申报 / 交易</th><th scope="col">内部人 · 职务</th><th scope="col">方向</th><th scope="col">价格</th><th scope="col">金额</th><th scope="col">持股变化</th></tr></thead>
    <tbody>{rows.map((row, index) => <tr key={`${row.ticker}-${row.filed}-${index}`} className={row.cluster ? 'usdc-insider-row--cluster' : undefined}>
      <th scope="row"><SymbolLink symbol={row.ticker} lib={row.lib} />{row.cluster && <span className="usdc-daily-tag" title="同一公司 10 天内有 2 名以上内部人买入">聚集</span>}</th>
      <td data-label="公司" className="usdc-company">{row.company}</td>
      <DateCell filed={row.filed} tradeDate={row.tradeDate} />
      <td data-label="内部人" className="usdc-insider-who">{row.insider}<small title={row.title}>{insiderTitleZh(row.title)}</small></td>
      <td data-label="方向" data-change={row.type === 'buy' ? 'up' : row.type === 'sell' ? 'down' : 'flat'}>{row.type === 'buy' ? '买入' : row.type === 'sell' ? '卖出' : '其他'}</td>
      <td data-label="价格">{row.price === null ? '—' : formatPrice(row.price)}</td>
      <td data-label="金额">{formatUsdAmount(row.value)}{row.formUrl && <small><a href={row.formUrl} target="_blank" rel="noreferrer">Form 4<ExternalLink size={11} aria-hidden="true" /></a></small>}</td>
      <td data-label="持股变化">{row.deltaOwn === 'New' ? '新进' : row.deltaOwn ?? '—'}</td>
    </tr>)}</tbody>
  </table></div>
}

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
    <Callout tone="muted" className="usdc-filter">
      申报后公开数据，有 2 个工作日左右延迟：内部人在交易后 2 个工作日内向 SEC 递交 Form 4，这里看到的是已公开的申报。内部人卖出常出于纳税、分散持仓或预设计划，信息量通常小于买入；多人同时买入更值得留意，但都不代表股价方向。
    </Callout>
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
          : mode === 'clusters' ? <ClusterTable rows={data.sections.clusters.rows} /> : <TradeTable rows={data.sections[mode].rows} mode={mode} />}
        <SourceFooter>来源：<a href={data.sourceUrl} target="_blank" rel="noreferrer">OpenInsider<ExternalLink size={11} aria-hidden="true" /></a>（整理自 SEC Form 4 申报）。代码标「研究页」的可打开站内公司研究，其余跳到个股查询。</SourceFooter>
      </>
    })()}
  </section>
}
