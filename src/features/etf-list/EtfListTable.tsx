import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import EtfTechCell from '../../components/EtfTechCell'
import { TableWrap } from '../../components/ui'
import { fmtNum, fmtPct } from '../../utils/format'
import EtfDocumentRemark from '../../pages/EtfDocumentRemark'
import { SORT_LABEL, ariaSort, shortDate, type EtfView, type SortKey, type SortState, type Trend } from './model'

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

function TrendCell({ view }: { view: EtfView }): JSX.Element {
  const { trend, rec } = view
  return (
    <div className="etf-trend-cell">
      <div className="etf-trend-cell__main">
        <TrendBadge trend={trend} />
        {trend.hint && <span className="etf-status__hint">{trend.hint}</span>}
      </div>
      {rec && (
        <details className="etf-why">
          <summary>为什么</summary>
          <p>{trend.reason}</p>
          <EtfTechCell rec={rec} />
        </details>
      )}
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

function ProfileCell({ view }: { view: EtfView }): JSX.Element {
  const [open, setOpen] = useState(false)
  if (view.holdings.length > 0) {
    const shown = open ? view.holdings : view.holdings.slice(0, 3)
    const rest = view.holdings.length - 3
    return (
      <td className="etf-c-profile" data-label="持仓">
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
export default function EtfListTable({ label, views, sort, onSort, asOf, profileLabel }: {
  label: string
  views: EtfView[]
  sort: SortState
  onSort(key: SortKey): void
  asOf: string | null
  profileLabel: string
}): JSX.Element {
  return (
    <TableWrap label={`${label}表格`} stickyFirst className="etf-table-wrap">
      <table className="ui-table etf-table">
        <colgroup>
          <col className="etf-col-name" /><col className="etf-col-trend" /><col className="etf-col-num" /><col className="etf-col-num" />
          <col className="etf-col-num" /><col className="etf-col-profile" /><col /><col className="etf-col-links" />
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
            <tr key={`${view.sectionId}-${view.code}`}>
              <NameCell view={view} />
              <td className="etf-c-trend" data-label="走势"><TrendCell view={view} /></td>
              <NumCells view={view} asOf={asOf} />
              <ProfileCell view={view} />
              <td className="etf-c-note" data-label="笔记">
                {view.category === 'bond' ? <span className="etf-empty-cell">—</span> : <EtfDocumentRemark code={view.code} />}
              </td>
              <LinksCell view={view} />
            </tr>
          ))}
        </tbody>
      </table>
    </TableWrap>
  )
}
