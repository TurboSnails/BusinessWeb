import React from 'react'
import { actionLabel, freshnessOf, type MasterFreshness } from './freshness'
import MasterCardMini from './MasterCardMini'
import { hasComparison, NO_COMPARISON } from './picks'
import type { HoldingRow, MasterEntry } from './types'
import { fmtShares, fmtUsd, fmtWeight } from './format'

export { fmtShares, fmtUsd, fmtWeight }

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

/**
 * 查新申报用的 CIK：优先取原件 URL 路径里的申报主体；
 * 数据里的 cik 偶发是旧实体（如潘兴广场、Oaktree），跟当前 edgarUrl 不一致。
 */
export function edgarBrowseCik(master: Pick<MasterEntry, 'cik' | 'edgarUrl'>): string {
  const fromUrl = master.edgarUrl ? /\/data\/(\d+)\//.exec(master.edgarUrl) : null
  return fromUrl?.[1] ?? master.cik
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

const LIST_LIMIT = 15

/** 长名单只列前 15 个，其余写总数 */
export function listText(items: string[]): string {
  if (!items.length) return '无'
  const head = items.slice(0, LIST_LIMIT).join('、')
  return items.length > LIST_LIMIT ? `${head} 等 ${items.length} 家` : head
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
        {level !== 'latest' && <a href={edgarFilingsUrl(edgarBrowseCik(master))} target="_blank" rel="noopener noreferrer">去 EDGAR 查新申报</a>}
      </p>
    </>
  )
}

/** 单人视图与详情页共用的抬头：四个日期、新鲜度、核验与保密提示、补充说明、EDGAR 链接 */
export function MasterHeader({ master, freshness }: { master: MasterEntry; freshness: MasterFreshness }): JSX.Element {
  return (
    <>
      <MasterDates master={master} freshness={freshness} />
      <MasterStatus master={master} level={freshness.level} />
    </>
  )
}

/** ③ 每人持仓：价值组、宏观组两个分区；每张卡片整卡是链接，进入这位大师的独立视图 */
export default function MasterCards({ masters, checkedAt, today, hrefFor, footer }: {
  masters: MasterEntry[]
  checkedAt: string
  today: string
  hrefFor(slug: string): string
  /** 放在宏观组分区下方的说明（已去世三位） */
  footer?: React.ReactNode
}): JSX.Element {
  const groups: { group: MasterEntry['group']; title: string; lead: string }[] = [
    { group: 'value', title: '价值组', lead: '选股型投资人，持仓进入上面的「优中选优」排序。' },
    { group: 'macro', title: '宏观组', lead: '宏观与交易型投资人，只看风向，不进选股排序。' },
  ]
  return (
    <div className="mh-groups">
      {groups.map(({ group, title, lead }) => {
        const list = masters.filter(m => m.group === group)
        if (!list.length && !(group === 'macro' && footer)) return null
        return (
          <section key={group} className="mh-group" aria-labelledby={`mh-group-${group}`}>
            <div className="mh-group__head">
              <h3 id={`mh-group-${group}`}>{title} <small>{list.length} 位</small></h3>
              <p>{lead}</p>
            </div>
            <ul className="mh-cards" aria-label={`${title}大师`}>
              {list.map(master => {
                const freshness = freshnessOf(master, checkedAt, today)
                const stale = freshness.level === 'stale'
                return (
                  <li key={master.slug} className={`mh-card${stale || master.checkStatus === 'failed' ? ' mh-card--stale' : ''}`}>
                    <MasterCardMini
                      master={master}
                      freshness={freshness}
                      href={hrefFor(master.slug)}
                      notes={masterNotes(master)}
                      warnings={masterWarnings(master)}
                    />
                    {stale && (
                      <a className="mh-card__edgar" href={edgarFilingsUrl(edgarBrowseCik(master))} target="_blank" rel="noopener noreferrer">已过期：去 EDGAR 查新申报</a>
                    )}
                  </li>
                )
              })}
            </ul>
            {group === 'macro' && footer}
          </section>
        )
      })}
    </div>
  )
}
