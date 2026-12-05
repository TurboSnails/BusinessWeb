import React, { useState } from 'react'
import { TableWrap } from '../../components/ui'
import { actionLabel, freshnessOf, type MasterFreshness } from './freshness'
import { hasComparison, NO_COMPARISON } from './picks'
import type { HoldingRow, MasterEntry } from './types'

export const CONFIDENTIAL_HINT = '公开表有保密省略，未列出的不代表清仓'
export const CHECK_FAILED_HINT = '核验失败，显示上次数据'

export const FRESHNESS_LABEL: Record<MasterFreshness['level'], string> = {
  latest: '最新',
  awaiting: '等待新一期',
  stale: '已过期',
}

/** 本机日期 YYYY-MM-DD：「距今」与新鲜度都按读者当天算 */
export function todayLocal(now: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export function fmtWeight(ratio: number): string {
  const pct = ratio * 100
  if (pct > 0 && pct < 0.1) return '<0.1%'
  return `${pct.toFixed(1)}%`
}

export function fmtUsd(value: number): string {
  const abs = Math.abs(value)
  if (abs >= 1e8) return `${(value / 1e8).toFixed(abs >= 1e10 ? 0 : 1)} 亿美元`
  if (abs >= 1e4) return `${Math.round(value / 1e4).toLocaleString('en-US')} 万美元`
  return `${Math.round(value).toLocaleString('en-US')} 美元`
}

export function fmtShares(shares: number): string {
  if (shares >= 1e8) return `${(shares / 1e8).toFixed(2)} 亿股`
  if (shares >= 1e4) return `${(shares / 1e4).toFixed(1)} 万股`
  return `${Math.round(shares).toLocaleString('en-US')} 股`
}

const QUARTER_BEFORE: Record<string, (year: number) => string> = {
  '03': y => `${y - 1}-12-31`,
  '06': y => `${y}-03-31`,
  '09': y => `${y}-06-30`,
  '12': y => `${y}-09-30`,
}

export function previousQuarterEnd(period: string): string | null {
  const match = /^(\d{4})-(03|06|09|12)-\d{2}$/.exec(period)
  return match ? QUARTER_BEFORE[match[2]](Number(match[1])) : null
}

/** 一行持仓的本季动作：写具体季度（「2026Q2→Q3 加仓」）；没有上一季对比、只有期权或只有可转债等时直说 */
export function rowAction(master: MasterEntry, row: HoldingRow): string {
  if (!(row.shares > 0)) return row.options.length ? '仅期权' : row.other?.length ? '仅可转债等本金类' : '—'
  if (!hasComparison(row)) return NO_COMPARISON
  const previous = master.period ? previousQuarterEnd(master.period) : null
  const label = previous && master.period ? actionLabel(previous, master.period, row.action) : row.action
  if (row.action === 'new' || row.sharesChangePct == null || Math.abs(row.sharesChangePct) < 0.05) return label
  const change = row.sharesChangePct
  return `${label}（${change > 0 ? '+' : ''}${change.toFixed(1)}%）`
}

export function stockRows(master: MasterEntry): HoldingRow[] {
  return master.holdings.filter(row => row.shares > 0)
}

export function masterNotes(master: MasterEntry): string[] {
  return [master.valueUnitNote, master.note].filter((text): text is string => typeof text === 'string' && text.trim() !== '')
}

/** 卡片上必须一眼看到的异常：本次核验失败、公开表有保密省略 */
export function masterWarnings(master: MasterEntry): string[] {
  return [
    master.checkStatus === 'failed' || master.status === 'error' ? CHECK_FAILED_HINT : null,
    master.confidentialOmitted ? CONFIDENTIAL_HINT : null,
  ].filter((text): text is string => !!text)
}

/** 期权与可转债等本金类证券：期权按标的名义值，PRN 写市值与本金 */
export function sideText(row: HoldingRow): string {
  const parts = row.options.map(o => `${o.putCall === 'Put' ? '看跌' : '看涨'} ${fmtUsd(o.value)}`)
  const prn = row.other?.filter(o => o.kind === 'PRN') ?? []
  if (prn.length) {
    const value = prn.reduce((sum, o) => sum + o.value, 0)
    const principal = prn.reduce((sum, o) => sum + o.principal, 0)
    parts.push(`可转债等本金类 ${fmtUsd(value)}（本金 ${fmtUsd(principal)}）`)
  }
  return parts.length ? parts.join('；') : '—'
}

export function Warnings({ master }: { master: MasterEntry }): JSX.Element | null {
  const items = masterWarnings(master)
  if (!items.length) return null
  return <>{items.map(text => <p key={text} className="mh-warn" role="note">{text}</p>)}</>
}

export function edgarFilingsUrl(cik: string): string {
  return `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}&type=13F-HR&dateb=&owner=include&count=40`
}

export function freshnessDetail(master: MasterEntry, level: MasterFreshness['level']): string {
  const deadline = master.nextDeadline ?? '未知'
  if (master.status === 'no-filing') return '本站没有找到这位的 13F 申报。'
  if (level === 'latest') return `已是能拿到的最新一期；新一期 ${deadline} 前申报。`
  if (level === 'awaiting') return `新一期截止日 ${deadline} 已过，这位还没申报，或本站还没抓到；这里仍是上一期持仓。`
  return `新一期截止日 ${deadline} 已过三天以上，本站自动更新没有跑，持仓可能已落后一期，请到 EDGAR 核对。`
}

export function FreshnessBadge({ level }: { level: MasterFreshness['level'] }): JSX.Element {
  return <span className={`mh-badge mh-badge--${level}`}>{FRESHNESS_LABEL[level]}</span>
}

/** 单人的四个日期：持仓真实日、申报日、距今、下一期 */
export function MasterDates({ master, freshness }: { master: MasterEntry; freshness: MasterFreshness }): JSX.Element {
  return (
    <dl className="mh-dates">
      <div><dt>持仓真实日</dt><dd>{master.period ?? '—'}</dd></div>
      <div><dt>申报日</dt><dd>{master.filedAt ?? '—'}</dd></div>
      <div><dt>距今</dt><dd>{freshness.daysSincePeriod == null ? '—' : `${freshness.daysSincePeriod} 天`}</dd></div>
      <div><dt>下一期</dt><dd>{master.nextPeriod ?? '—'} 报告期末，{master.nextDeadline ?? '—'} 前申报</dd></div>
    </dl>
  )
}

const uniqSorted = (values: Array<string | null>): string[] =>
  [...new Set(values.filter((v): v is string => !!v))].sort()

/** 多人汇总的日期：持仓真实日取最早一位并注明，申报日给范围 */
export function GroupDates({ masters, today, checkedAt }: { masters: MasterEntry[]; today: string; checkedAt: string }): JSX.Element | null {
  const filed = masters.filter(m => m.period)
  if (!filed.length) return null
  const periods = uniqSorted(filed.map(m => m.period))
  const earliest = periods[0]
  const latest = periods[periods.length - 1]
  const earliestNames = filed.filter(m => m.period === earliest).map(m => m.name).join('、')
  const filedDates = uniqSorted(filed.map(m => m.filedAt))
  const days = (date: string): number | null => freshnessOf({ ...filed[0], period: date }, checkedAt, today).daysSincePeriod
  const nextDeadlines = uniqSorted(filed.map(m => m.nextDeadline))
  const nextPeriods = uniqSorted(filed.map(m => m.nextPeriod))
  const nextPeriod = nextPeriods[nextPeriods.length - 1]
  const nextDeadline = nextDeadlines[nextDeadlines.length - 1]
  return (
    <dl className="mh-dates mh-dates--group">
      <div>
        <dt>持仓真实日</dt>
        <dd>{periods.length === 1 ? earliest : `最早 ${earliest}（${earliestNames}），最新 ${latest}`}</dd>
      </div>
      <div><dt>申报日</dt><dd>{filedDates.length > 1 ? `${filedDates[0]} ～ ${filedDates[filedDates.length - 1]}` : filedDates[0] ?? '—'}</dd></div>
      <div>
        <dt>距今</dt>
        <dd>{periods.length === 1 ? `${days(earliest)} 天` : `最早一期 ${days(earliest)} 天，最新一期 ${days(latest)} 天`}</dd>
      </div>
      <div><dt>下一期</dt><dd>{nextPeriod ?? '—'} 报告期末，{nextDeadline ?? '—'} 前申报</dd></div>
    </dl>
  )
}

function companyLabel(row: { ticker: string | null; issuer: string }): JSX.Element {
  return (
    <span className="mh-company">
      <strong>{row.ticker ?? row.issuer}</strong>
      {row.ticker ? <small>{row.issuer}</small> : <small className="mh-pending">代码待核</small>}
    </span>
  )
}

const PREVIEW_ROWS = 20

function HoldingsTable({ master }: { master: MasterEntry }): JSX.Element {
  const [showAll, setShowAll] = useState(false)
  const rows = master.holdings
  const visible = showAll ? rows : rows.slice(0, PREVIEW_ROWS)
  return (
    <>
      <TableWrap label={`${master.name}最新一期 13F 持仓`} className="mh-table-wrap">
        <table className="ui-table mh-table">
          <thead>
            <tr>
              <th scope="col">公司</th>
              <th scope="col" className="mh-num">占比</th>
              <th scope="col" className="mh-num">市值</th>
              <th scope="col" className="mh-num">股数</th>
              <th scope="col">本季动作</th>
              <th scope="col" className="mh-num">连续持有</th>
              <th scope="col">期权（名义值）与可转债等</th>
            </tr>
          </thead>
          <tbody>
            {visible.map(row => (
              <tr key={row.key}>
                <th scope="row">{companyLabel(row)}</th>
                <td className="mh-num">{row.shares > 0 ? fmtWeight(row.weight) : '—'}</td>
                <td className="mh-num">{row.shares > 0 ? fmtUsd(row.value) : '—'}</td>
                <td className="mh-num">{row.shares > 0 ? fmtShares(row.shares) : '—'}</td>
                <td>{rowAction(master, row)}</td>
                <td className="mh-num">{row.quartersHeld > 0 ? `${row.quartersHeld} 季` : '—'}</td>
                <td>{sideText(row)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
      {rows.length > PREVIEW_ROWS && (
        <button type="button" className="mh-more" onClick={() => setShowAll(v => !v)}>
          {showAll ? `收起，只看前 ${PREVIEW_ROWS} 行` : `显示全部 ${rows.length} 行`}
        </button>
      )}
    </>
  )
}

const LIST_LIMIT = 15

/** 长名单只列前 15 个，其余写总数 */
export function listText(items: string[]): string {
  if (!items.length) return '无'
  const head = items.slice(0, LIST_LIMIT).join('、')
  return items.length > LIST_LIMIT ? `${head} 等 ${items.length} 家` : head
}

function ChangeLists({ master }: { master: MasterEntry }): JSX.Element | null {
  const added = stockRows(master).filter(row => row.action === 'new')
  if (!added.length && !master.exits.length) return null
  return (
    <div className="mh-changes">
      <p><strong>本季新进</strong> {listText(added.map(row => `${row.ticker ?? row.issuer} ${fmtWeight(row.weight)}`))}</p>
      <p><strong>本季清仓</strong> {listText(master.exits.map(exit => `${exit.ticker ?? exit.issuer}（上期 ${fmtWeight(exit.prevWeight)}）`))}</p>
      {master.confidentialOmitted && master.exits.length > 0 && <p className="mh-warn" role="note">{CONFIDENTIAL_HINT}</p>}
    </div>
  )
}

function MasterStatus({ master, level }: { master: MasterEntry; level: MasterFreshness['level'] }): JSX.Element {
  const notes = masterNotes(master)
  return (
    <>
      <p className={`mh-fresh mh-fresh--${level}`}>
        <FreshnessBadge level={level} /> {freshnessDetail(master, level)}
      </p>
      <Warnings master={master} />
      {notes.map(text => <p key={text} className="mh-note" role="note">{text}</p>)}
      <p className="mh-links">
        {master.edgarUrl && <a href={master.edgarUrl} target="_blank" rel="noopener noreferrer">EDGAR 原件</a>}
        {level !== 'latest' && <a href={edgarFilingsUrl(master.cik)} target="_blank" rel="noopener noreferrer">去 EDGAR 查新申报</a>}
      </p>
    </>
  )
}

function MasterDetail({ master, freshness }: { master: MasterEntry; freshness: MasterFreshness }): JSX.Element {
  return (
    <article
      id={`mh-master-${master.slug}`}
      className={`mh-detail${freshness.level === 'stale' ? ' mh-detail--stale' : ''}`}
      aria-labelledby={`mh-master-title-${master.slug}`}
    >
      <header className="mh-detail__head">
        <h3 id={`mh-master-title-${master.slug}`}>{master.name} · {master.filer}</h3>
        <span className="mh-detail__group">{master.group === 'value' ? '价值组 · 进入选股' : '宏观组 · 只看风向，不进选股'}</span>
      </header>
      <MasterDates master={master} freshness={freshness} />
      <MasterStatus master={master} level={freshness.level} />
      {master.status === 'no-filing' || !master.holdings.length ? (
        <p className="mh-empty">暂无可显示的持仓。</p>
      ) : (
        <>
          <p className="mh-detail__total">
            股票合计 {master.totalValue != null ? fmtUsd(master.totalValue) : '—'}，共 {master.holdings.length} 家发行人；占比按股票市值计算，期权按标的名义值、可转债等本金类证券按市值单列，都不计入占比。
          </p>
          <ChangeLists master={master} />
          <HoldingsTable master={master} />
        </>
      )}
    </article>
  )
}

/** ③ 每人持仓：卡片列表选一位，下方展开他的完整持仓 */
export default function MasterCards({ masters, checkedAt, today, selected, onSelect }: {
  masters: MasterEntry[]
  checkedAt: string
  today: string
  selected: string | null
  onSelect(slug: string): void
}): JSX.Element {
  const current = masters.find(m => m.slug === selected) ?? masters[0]
  return (
    <div className="mh-cards-wrap">
      <ul className="mh-cards" aria-label="选择一位大师">
        {masters.map(master => {
          const freshness = freshnessOf(master, checkedAt, today)
          const top = stockRows(master).slice(0, 3)
          const active = master.slug === current?.slug
          return (
            <li key={master.slug} className={`mh-card${freshness.level === 'stale' || master.checkStatus === 'failed' ? ' mh-card--stale' : ''}${active ? ' is-active' : ''}`}>
              <button type="button" className="mh-card__btn" aria-pressed={active} onClick={() => onSelect(master.slug)}>
                <span className="mh-card__title">
                  <strong>{master.name}</strong>
                  <FreshnessBadge level={freshness.level} />
                </span>
                <span className="mh-card__filer">{master.filer} · {master.group === 'value' ? '价值组' : '宏观组'}</span>
                <span className="mh-card__top">{top.length ? top.map(row => `${row.ticker ?? row.issuer} ${fmtWeight(row.weight)}`).join(' · ') : '暂无持仓'}</span>
              </button>
              <MasterDates master={master} freshness={freshness} />
              <Warnings master={master} />
              {masterNotes(master).map(text => <p key={text} className="mh-note" role="note">{text}</p>)}
              {freshness.level === 'stale' && (
                <a className="mh-card__edgar" href={edgarFilingsUrl(master.cik)} target="_blank" rel="noopener noreferrer">已过期：去 EDGAR 查新申报</a>
              )}
            </li>
          )
        })}
      </ul>
      {current && <MasterDetail master={current} freshness={freshnessOf(current, checkedAt, today)} />}
    </div>
  )
}
