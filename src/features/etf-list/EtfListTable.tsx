import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import EtfTechCell from '../../components/EtfTechCell'
import { TableWrap } from '../../components/ui'
import { fmtNum, fmtPct } from '../../utils/format'
import EtfDocumentRemark from '../../pages/EtfDocumentRemark'
import { PRICEY } from './premium'
import {
  SORT_LABEL, ariaSort, shortDate,
  type BroadMetrics, type EtfView, type SortKey, type SortState, type Trend,
} from './model'

const TREND_GLYPH: Record<Trend['status'], string> = { up: '↗', sideways: '→', down: '↘', na: '·' }

/** 涨跌着色：A 股红涨绿跌；四舍五入后为 0 不着色 */
export function toneOf(v: number | null | undefined, digits: number): 'up' | 'down' | 'flat' {
  if (v == null || !Number.isFinite(v) || Number(Math.abs(v).toFixed(digits)) === 0) return 'flat'
  return v > 0 ? 'up' : 'down'
}

export function TrendBadge({ trend }: { trend: Trend }): JSX.Element {
  return (
    <span className={`etf-status etf-status--${trend.status}`} title={trend.reason}>
      <span className="etf-status__glyph" aria-hidden="true">{TREND_GLYPH[trend.status]}</span>
      {trend.label}
    </span>
  )
}

function TrendCell({ view, premium, open, onOpen }: { view: EtfView; premium?: number; open: boolean; onOpen: () => void }): JSX.Element {
  const { trend, rec } = view
  return (
    <div className="etf-trend-cell">
      <div className="etf-trend-cell__main">
        <TrendBadge trend={trend} />
        {trend.hint && <span className="etf-status__hint">{trend.hint}</span>}
      </div>
      {premium != null && premium > PRICEY && <span className="etf-status__pricey">现在加价 {fmtPct(premium, { ratio: true, digits: 1 })}，先别买</span>}
      {rec && (
        <details className="etf-why">
          <summary>为什么</summary>
          <p>{trend.reason}</p>
          <EtfTechCell rec={rec} />
        </details>
      )}
      <button type="button" className="etf-more" aria-expanded={open} aria-label={`${open ? '收起' : '展开'}${view.displayName}的介绍和笔记`} onClick={onOpen}>
        {open ? '收起' : '介绍和笔记'}
      </button>
    </div>
  )
}

function SortHeader({ k, sort, onSort, className, children }: {
  k: SortKey; sort: SortState; onSort(key: SortKey): void; className?: string; children: React.ReactNode
}): JSX.Element {
  const state = ariaSort(sort, k)
  return (
    <th scope="col" className={className} aria-sort={state}>
      <button type="button" className="etf-sort" onClick={() => onSort(k)} title={`按${SORT_LABEL[k]}排序`}>
        {children}
        <span className="etf-sort__icon" aria-hidden="true">{state === 'ascending' ? '↑' : state === 'descending' ? '↓' : '↕'}</span>
      </button>
    </th>
  )
}

function NameCell({ view }: { view: EtfView }): JSX.Element {
  const to = view.noteSlug ? `/notes/${view.noteSlug}` : null
  return (
    <th scope="row" className="etf-c-name">
      {to ? <Link to={to} className="etf-name-link" title="查看分析笔记">{view.displayName}</Link> : <span className="etf-name">{view.displayName}</span>}
      <span className="etf-code">
        {to ? <Link to={to} className="etf-code-link" title="查看分析笔记">{view.code}</Link> : view.code}
      </span>
    </th>
  )
}

/** 「芯片设计及光芯片 30.81%」→ 名称与占比分开，占比右对齐 */
function splitHolding(text: string): { label: string; pct: string | null } {
  const m = /^(.*?)\s*(\d+(?:\.\d+)?%)$/.exec(text)
  return m ? { label: m[1], pct: m[2] } : { label: text, pct: null }
}

function fmtFeePct(v: number): string {
  return fmtPct(v, { digits: 2 })
}

function fmtYi(v: number): string {
  const digits = Math.abs(v) >= 100 ? 1 : 2
  return `${fmtNum(v, { digits, trim: true })} 亿`
}

function BroadComparison({ metrics }: { metrics: BroadMetrics }): JSX.Element {
  return (
    <div className="etf-broad-metrics__body">
      <p className="etf-broad-metrics__clocks">
        <span>入选日 <time dateTime={metrics.selectedAsOf}>{metrics.selectedAsOf}</time></span>
        <span>规模日 <time dateTime={metrics.aumAsOf}>{metrics.aumAsOf}</time></span>
        <span>成交日 <time dateTime={metrics.quoteAsOf}>{metrics.quoteAsOf}</time></span>
      </p>
      <p className="etf-broad-metrics__meta">
        管理费与托管费合计 {fmtFeePct(metrics.annualFeePct)} / 年
        <span className="etf-broad-metrics__sep">·</span>
        跟踪 {metrics.indexName}
        <span className="etf-broad-metrics__sep">·</span>
        <a href={metrics.sourceUrl} target="_blank" rel="noopener noreferrer">东财概况 ↗</a>
        <span className="etf-broad-metrics__sep">·</span>
        <a href={metrics.quoteUrl} target="_blank" rel="noopener noreferrer">腾讯行情 ↗</a>
      </p>
      {metrics.peers.length > 1 && (
        <div className="etf-broad-metrics__scroll" role="region" tabIndex={0} aria-label={`${metrics.indexName}同指数候选对照`}>
          <table className="etf-broad-peers">
            <thead>
              <tr>
                <th scope="col">代码</th>
                <th scope="col">名称</th>
                <th scope="col" className="num">管理费 + 托管费 / 年</th>
                <th scope="col" className="num">规模</th>
                <th scope="col" className="num">单日成交</th>
                <th scope="col">来源</th>
              </tr>
            </thead>
            <tbody>
              {metrics.peers.map(p => (
                <tr key={p.code} className={p.selected ? 'is-selected' : undefined}>
                  <th scope="row">
                    {p.code}
                    {p.selected && <span className="etf-broad-peers__tag">清单</span>}
                  </th>
                  <td>{p.name}</td>
                  <td className="num">{fmtFeePct(p.annualFeePct)}</td>
                  <td className="num">
                    {fmtYi(p.aumYi)}
                    <small className="etf-date" title={`规模时点 ${p.aumAsOf}`}>{p.aumAsOf}</small>
                  </td>
                  <td className="num">
                    {fmtYi(p.turnoverYi)}
                    <small className="etf-date" title={`成交时点 ${p.quoteAsOf}`}>{p.quoteAsOf}</small>
                  </td>
                  <td className="etf-broad-peers__src">
                    <a href={p.sourceUrl} target="_blank" rel="noopener noreferrer" title="东方财富基金概况">概况</a>
                    <a href={p.quoteUrl} target="_blank" rel="noopener noreferrer" title="腾讯行情">行情</a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="etf-broad-metrics__foot">
        规模为季末净资产，成交额只反映当天交易。费率合计仅含管理费和托管费。入选记录保留原日期，表中数据不构成买卖建议。
      </p>
    </div>
  )
}

function ProfileCell({ view, expanded, onToggle }: { view: EtfView; expanded: boolean; onToggle: () => void }): JSX.Element {
  const [open, setOpen] = useState(false)
  if (view.holdings.length > 0) {
    const shown = open ? view.holdings : view.holdings.slice(0, 3)
    const rest = view.holdings.length - 3
    return (
      <td className="etf-c-profile" data-label="权重分布">
        {view.weights && (
          <div className="etf-weight-source">
            {view.weights.weightBasis} · <time dateTime={view.weights.weightAsOf}>{view.weights.weightAsOf}</time>
          </div>
        )}
        <ul className="etf-holdings" title={view.holdings.join('、')}>
          {shown.map((text, i) => {
            const h = splitHolding(text)
            return <li key={i}><span className="etf-holdings__label">{h.label}</span>{h.pct && <span className="etf-holdings__pct">{h.pct}</span>}</li>
          })}
        </ul>
        {rest > 0 && (
          <button type="button" className="etf-holdings__more" aria-expanded={open} onClick={() => setOpen(v => !v)}>
            {open ? '收起' : `还有 ${rest} 项`}
          </button>
        )}
      </td>
    )
  }
  return (
    <td className="etf-c-profile" data-label="跟踪" title={view.profileNote}>
      {view.profileTitle && <strong>{view.profileTitle}</strong>}
      {view.profileText && <span className="etf-profile-text">{view.profileText}</span>}
      {view.profileNote && <span className="etf-profile-note">{view.profileNote}</span>}
      {view.broadMetrics && (
        <button type="button" className="etf-broad-metrics" aria-expanded={expanded}
          aria-label={`${expanded ? '收起' : '展开'}${view.broadMetrics.indexName}同指数对照`} onClick={onToggle}>
          规模 {fmtYi(view.broadMetrics.aumYi)}
          <span className="etf-broad-metrics__sep">·</span>
          成交 {fmtYi(view.broadMetrics.turnoverYi)}
          <span className="etf-broad-metrics__hint">{expanded ? '收起' : '对照'}</span>
        </button>
      )}
    </td>
  )
}

function NumCells({ view, asOf }: { view: EtfView; asOf: string | null }): JSX.Element {
  const rec = view.rec
  const bond = view.category === 'bond'
  const date = rec ? (rec.navDate ?? rec.asOf) : null
  const change = rec?.changePct
  const ret20 = rec?.return20SessionsPct
  return (
    <>
      <td className="num etf-c-price" data-label={bond ? '净值' : '最新价'}>
        {fmtNum(rec?.close, { digits: bond ? 4 : 3 })}
        {date && date !== asOf && <small className="etf-date" title={`这只基金的数据日是 ${date}`}>{shortDate(date, asOf)}</small>}
      </td>
      <td className={`num etf-chg etf-chg--${toneOf(change, 2)}`} data-label="日涨跌">{fmtPct(change, { digits: 2, signed: true })}</td>
      <td className={`num etf-chg etf-chg--${toneOf(ret20, 1)}`} data-label="近 20 日">{fmtPct(ret20, { digits: 1, signed: true })}</td>
    </>
  )
}

function LinksCell({ view }: { view: EtfView }): JSX.Element {
  return (
    <td className="etf-c-links">
      <span className="etf-links">
        {view.links.map(link => link.to
          ? <Link key={link.label} to={link.to} className="etf-ref-link" title={link.title}>{link.label}</Link>
          : <a key={link.label} href={link.href} target="_blank" rel="noopener noreferrer" className="etf-ref-link" title={link.title}>{link.label}</a>)}
        {view.gridHref && <Link to={view.gridHref} className="etf-ref-link" title="打开网格交易计算器并带入该 ETF">行情·网格</Link>}
      </span>
    </td>
  )
}

/** 一个分组的表格；所有分组共用同一套列和排序状态 */
export default function EtfListTable({ label, views, premiums, sort, onSort, asOf, profileLabel }: {
  label: string
  views: EtfView[]
  /** 海外基金比净值贵多少，按代码取；没读到就不显示 */
  premiums?: ReadonlyMap<string, number>
  sort: SortState
  onSort(key: SortKey): void
  asOf: string | null
  profileLabel: string
}): JSX.Element {
  const [expandedCode, setExpandedCode] = useState<string | null>(null)
  /** 手机上点开过「介绍和笔记」的；电脑上各列一直都在，不看这个 */
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const toggle = (code: string): void => setOpened(prev => {
    const next = new Set(prev)
    if (!next.delete(code)) next.add(code)
    return next
  })
  return (
    <TableWrap label={`${label}表格`} stickyFirst className="etf-table-wrap">
      <table className="ui-table etf-table">
        <colgroup>
          <col className="etf-col-name" /><col className="etf-col-trend" /><col className="etf-col-num" /><col className="etf-col-num" />
          <col className="etf-col-num" /><col className="etf-col-profile" /><col className="etf-col-note" /><col className="etf-col-links" />
        </colgroup>
        <thead>
          <tr>
            <SortHeader k="name" sort={sort} onSort={onSort}>名称</SortHeader>
            <th scope="col">走势</th>
            <th scope="col" className="num">最新价</th>
            <SortHeader k="change" sort={sort} onSort={onSort} className="num">日涨跌</SortHeader>
            <SortHeader k="ret20" sort={sort} onSort={onSort} className="num">近 20 日</SortHeader>
            <th scope="col">{profileLabel}</th>
            <th scope="col">研究笔记</th>
            <th scope="col">链接</th>
          </tr>
        </thead>
        <tbody>
          {views.map(view => (
            <React.Fragment key={`${view.sectionId}-${view.code}`}>
              <tr className={opened.has(view.code) ? 'is-open' : undefined}>
                <NameCell view={view} />
                <td className="etf-c-trend" data-label="走势"><TrendCell view={view} premium={premiums?.get(view.code)} open={opened.has(view.code)} onOpen={() => toggle(view.code)} /></td>
                <NumCells view={view} asOf={asOf} />
                <ProfileCell view={view} expanded={expandedCode === view.code}
                  onToggle={() => setExpandedCode(code => code === view.code ? null : view.code)} />
                <td className="etf-c-note" data-label="笔记">
                  {view.category === 'bond' ? <span className="etf-empty-cell">—</span> : <EtfDocumentRemark code={view.code} />}
                </td>
                <LinksCell view={view} />
              </tr>
              {view.broadMetrics && expandedCode === view.code && (
                <tr className="etf-comparison-row">
                  <td colSpan={8}><BroadComparison metrics={view.broadMetrics} /></td>
                </tr>
              )}
            </React.Fragment>
          ))}
        </tbody>
      </table>
    </TableWrap>
  )
}
