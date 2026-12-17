import React, { useMemo, useState } from 'react'
import { ACTION_GLYPH, actionKind, actionTagText, holdNote, quarterSpan, type ActionKind } from './actions'
import { isDisplayHolding, optionsNotRelisted } from './exits'
import { fmtShares, fmtUsd, fmtWeight } from './format'
import HoldingName from './HoldingName'
import { useCompanyRefIndex } from './links'
import { previousQuarterEnd } from './MasterCards'
import type { HoldingRow, MasterEntry } from './types'
import { useMediaQuery } from './useLayout'

export type GroupFilter = { kind: 'sector' | 'asset'; label: string }

type ActionFilter = 'all' | 'new' | 'add' | 'trim' | 'hold'
const ACTION_FILTERS: { key: ActionFilter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'new', label: '新进' },
  { key: 'add', label: '加仓' },
  { key: 'trim', label: '减仓' },
  { key: 'hold', label: '持平' },
]

type SortKey = 'weight' | 'value' | 'action'
const SORT_LABEL: Record<SortKey, string> = { weight: '占比', value: '市值', action: '本季动作' }

/** 季度动作排序：新进、加仓、减仓、持平、无上季对比，只有期权或可转债的排最后 */
const ACTION_RANK: Record<ActionKind, number> = { new: 0, add: 1, trim: 2, hold: 3, none: 5, side: 6 }

export const PAGE_ROWS = 20

export function ActionTag({ row }: { row: HoldingRow }): JSX.Element {
  const kind = actionKind(row)
  const note = holdNote(row)
  const glyph = ACTION_GLYPH[kind]
  return (
    <span className="mh-act-cell">
      <span className={`mh-tag mh-act--${kind}`}>
        {glyph && <span aria-hidden="true" className="mh-tag__glyph">{glyph}</span>}
        {actionTagText(row)}
      </span>
      {note && <small className="mh-tag__note">{note}</small>}
    </span>
  )
}

/** 期权与可转债等：公司名后的小标签（「含看涨 9,039 万美元」） */
export function SideTags({ row }: { row: HoldingRow }): JSX.Element | null {
  const tags = row.options.map((o, i) => (
    <span key={`o${i}`} className={`mh-side-tag mh-side-tag--${o.putCall === 'Put' ? 'put' : 'call'}`}>
      含{o.putCall === 'Put' ? '看跌' : '看涨'} {fmtUsd(o.value)}
    </span>
  ))
  const prn = row.other?.filter(o => o.kind === 'PRN') ?? []
  if (prn.length) {
    const value = prn.reduce((s, o) => s + o.value, 0)
    const principal = prn.reduce((s, o) => s + o.principal, 0)
    tags.push(<span key="prn" className="mh-side-tag">含可转债等 {fmtUsd(value)}（本金 {fmtUsd(principal)}）</span>)
  }
  return tags.length ? <span className="mh-side-tags">{tags}</span> : null
}

function WeightBar({ row, max }: { row: HoldingRow; max: number }): JSX.Element {
  if (!(row.shares > 0)) return <span className="mh-weight">—</span>
  return (
    <span className="mh-weight">
      <span className="mh-weight__num">{fmtWeight(row.weight)}</span>
      <svg className="mh-weight__bar" viewBox="0 0 100 4" preserveAspectRatio="none" aria-hidden="true">
        <rect className="mh-weight__track" x={0} y={0} width={100} height={4} rx={2} />
        <rect className="mh-weight__fill" x={0} y={0} width={Math.max(1.5, (row.weight / max) * 100)} height={4} rx={2} />
      </svg>
    </span>
  )
}

/** 全部持仓：搜索、动作筛选、行业或资产类型筛选（由上方条形图传入）；手机改卡片列表 */
export default function HoldingsTable({ master, groupFilter, groupOf, onClearGroup, showAll, onShowAll }: {
  master: MasterEntry
  groupFilter: GroupFilter | null
  /** 行业 / 资产类型筛选用的归类 */
  groupOf: (row: HoldingRow, kind: GroupFilter['kind']) => string | null
  onClearGroup(): void
  showAll: boolean
  onShowAll(next: boolean): void
}): JSX.Element {
  const refs = useCompanyRefIndex()
  const narrow = useMediaQuery('(max-width: 640px)')
  const [sort, setSort] = useState<SortKey>('weight')
  const [query, setQuery] = useState('')
  const [action, setAction] = useState<ActionFilter>('all')

  const span = quarterSpan(master.period ? previousQuarterEnd(master.period) : null, master.period)
  const q = query.trim().toUpperCase()

  const displayHoldings = useMemo(() => master.holdings.filter(isDisplayHolding), [master])
  const optionsGone = useMemo(() => optionsNotRelisted(master), [master])

  const base = useMemo(() => displayHoldings.filter(row => {
    if (groupFilter && (!(row.shares > 0) || groupOf(row, groupFilter.kind) !== groupFilter.label)) return false
    if (q && !(row.ticker ?? '').toUpperCase().includes(q) && !row.issuer.toUpperCase().includes(q)
      && !(row.tickers ?? []).some(t => t.toUpperCase().includes(q))) return false
    return true
  }), [displayHoldings, groupFilter, groupOf, q])

  const counts = useMemo(() => {
    const c: Record<ActionFilter, number> = { all: base.length, new: 0, add: 0, trim: 0, hold: 0 }
    for (const row of base) {
      const k = actionKind(row)
      if (k === 'new' || k === 'add' || k === 'trim' || k === 'hold') c[k] += 1
    }
    return c
  }, [base])

  const rows = useMemo(() => {
    const list = action === 'all' ? [...base] : base.filter(row => actionKind(row) === action)
    if (sort === 'action') list.sort((a, b) => ACTION_RANK[actionKind(a)] - ACTION_RANK[actionKind(b)] || b.value - a.value)
    else list.sort((a, b) => (sort === 'weight' ? b.weight - a.weight : b.value - a.value) || b.value - a.value)
    return list
  }, [base, action, sort])

  const visible = showAll ? rows : rows.slice(0, PAGE_ROWS)
  const maxWeight = Math.max(0.0001, ...displayHoldings.map(r => r.weight))
  const filters = [
    groupFilter ? `${groupFilter.kind === 'sector' ? '行业' : '资产类型'}「${groupFilter.label}」` : null,
    action !== 'all' ? `动作「${ACTION_FILTERS.find(f => f.key === action)?.label}」` : null,
    q ? `搜索“${query.trim()}”` : null,
  ].filter((t): t is string => !!t)
  const clearAll = (): void => { setQuery(''); setAction('all'); onClearGroup() }
  const hidden = master.holdings.length - displayHoldings.length
  const otherHidden = Math.max(0, hidden - optionsGone.length)
  const hiddenBits = [
    optionsGone.length ? `${optionsGone.length} 家上季有期权、本季未再列出` : null,
    otherHidden ? `${otherHidden} 条本季无持仓的记录未列入表内` : null,
  ].filter(Boolean)
  const totalLabel = hidden > 0
    ? `（本季共持有 ${displayHoldings.length} 家${hiddenBits.length ? `，另有 ${hiddenBits.join('、')}` : ''}）`
    : rows.length !== displayHoldings.length ? `（共 ${displayHoldings.length} 家发行人）` : ''

  const sortHeader = (key: SortKey, className: string | undefined, text: React.ReactNode): JSX.Element => (
    <th scope="col" className={className} aria-sort={sort === key ? (key === 'action' ? 'other' : 'descending') : undefined}>
      <button type="button" className={`mh-sort${sort === key ? ' is-active' : ''}`} onClick={() => setSort(key)}>
        {text}{sort === key ? ' ↓' : ''}
      </button>
    </th>
  )

  return (
    <div className="mh-holdings">
      <div className="mh-holdings__tools">
        <label className="mh-search">
          <span className="visually-hidden">搜索代码或公司名</span>
          <svg viewBox="0 0 16 16" aria-hidden="true" className="mh-search__icon"><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5 14 14" /></svg>
          <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="搜代码或公司名" aria-label="搜索代码或公司名" />
        </label>
        <div className="mh-chips" role="group" aria-label="按本季动作筛选">
          {ACTION_FILTERS.filter(f => f.key === 'all' || counts[f.key] > 0 || action === f.key).map(f => (
            <button
              key={f.key}
              type="button"
              className={`mh-chip${action === f.key ? ' is-active' : ''}${f.key !== 'all' ? ` mh-chip--${f.key}` : ''}`}
              aria-pressed={action === f.key}
              aria-label={`${f.label}，${counts[f.key]} 家`}
              onClick={() => setAction(f.key)}
            >
              {f.key !== 'all' && <span aria-hidden="true" className="mh-chip__glyph">{ACTION_GLYPH[f.key]}</span>}
              {f.label}<span className="mh-chip__count">{counts[f.key]}</span>
            </button>
          ))}
        </div>
      </div>

      <p className="mh-holdings__status" role="status">
        <span>显示 {visible.length} / {rows.length} 家{totalLabel}</span>
        {filters.length > 0 && (
          <>
            <span className="mh-holdings__filters">筛选：{filters.join('、')}</span>
            <button type="button" className="mh-clear" onClick={clearAll}>清除筛选</button>
          </>
        )}
      </p>

      {rows.length === 0 && <p className="mh-empty">没有符合条件的持仓。</p>}

      {rows.length > 0 && narrow && (
        <ul className="mh-hcards" aria-label={`${master.name}完整持仓`}>
          {visible.map(row => (
            <li key={row.key} className="mh-hcard">
              <div className="mh-hcard__head">
                <HoldingName ticker={row.ticker} tickers={row.tickers} issuer={row.issuer} refs={refs} />
                <span className="mh-hcard__value">{row.shares > 0 ? fmtUsd(row.value) : '—'}</span>
              </div>
              <WeightBar row={row} max={maxWeight} />
              <div className="mh-hcard__foot">
                <ActionTag row={row} />
                {row.quartersHeld > 0 && <small className="mh-hcard__held">连续持有 {row.quartersHeld} 季</small>}
              </div>
              <SideTags row={row} />
            </li>
          ))}
        </ul>
      )}

      {rows.length > 0 && !narrow && (
        <div className="mh-table-box" role="region" aria-label={`${master.name}完整持仓`}>
          <table className="ui-table mh-table mh-table--holdings">
            <thead>
              <tr>
                <th scope="col">公司</th>
                {sortHeader('weight', 'mh-col-weight', SORT_LABEL.weight)}
                {sortHeader('value', 'mh-num', SORT_LABEL.value)}
                <th scope="col" className="mh-num">股数</th>
                {sortHeader('action', 'mh-col-action', <>{SORT_LABEL.action}{span ? <small className="mh-th-sub">（{span}）</small> : null}</>)}
                <th scope="col" className="mh-num">连续持有</th>
              </tr>
            </thead>
            <tbody>
              {visible.map(row => (
                <tr key={row.key}>
                  <th scope="row">
                    <HoldingName ticker={row.ticker} tickers={row.tickers} issuer={row.issuer} refs={refs} />
                    <SideTags row={row} />
                  </th>
                  <td className="mh-col-weight"><WeightBar row={row} max={maxWeight} /></td>
                  <td className="mh-num">{row.shares > 0 ? fmtUsd(row.value) : '—'}</td>
                  <td className="mh-num">{row.shares > 0 ? fmtShares(row.shares) : '—'}</td>
                  <td><ActionTag row={row} /></td>
                  <td className="mh-num">{row.quartersHeld > 0 ? `${row.quartersHeld} 季` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {rows.length > PAGE_ROWS && (
        <button type="button" className="mh-more" onClick={() => onShowAll(!showAll)}>
          {showAll ? `收起，只看前 ${PAGE_ROWS} 行` : `显示全部 ${rows.length} 行`}
        </button>
      )}
    </div>
  )
}
