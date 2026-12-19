// 叠加比较的图例与添加框（design 第 4.3 节）。只有比较开关打开时才渲染（src/features/chart-kernel/sources.ts，默认全关）；
// 开关关闭时工作台只显示「叠加比较待行情数据许可确认后开放」，不渲染本组件、不发比较请求。
import React, { useId, useState } from 'react'
import {
  COMPARE_FAILED_NOTE, CROSS_MARKET_INTRADAY_NOTE, LATE_LISTING_NOTE, MAX_COMPARE, type ChartMarket,
} from '../../chart-kernel'
import { lookupMarketOf } from '../marketTone'
import { parseLookupSymbol } from '../panels/symbolParse'
import { fmtPct } from './workbenchModel'

export interface CompareLegendItem {
  symbol: string
  status: 'loading' | 'ready' | 'error'
  /** 十字光标所在 K 线上的涨跌幅；休市为 null */
  value: number | null
  /** 休市时最近一个有值的读数与日期 */
  closedSince?: { value: number | null; date: string }
  late: boolean
}

export default function CompareBar({ mainSymbol, mainValue, items, intraday, guardReason, onAdd, onRemove }: {
  mainSymbol: string
  mainValue: number | null
  items: readonly CompareLegendItem[]
  intraday: boolean
  /** 现有比较不能画的原因（分时跨市场） */
  guardReason?: string
  onAdd: (symbol: string) => void
  onRemove: (symbol: string) => void
}): JSX.Element {
  const [draft, setDraft] = useState('')
  const hintId = useId()
  const mainMarket: ChartMarket = lookupMarketOf(mainSymbol)
  const candidate = draft.trim() ? parseLookupSymbol(draft.trim())?.symbol ?? draft.trim() : ''
  const crossMarket = !!candidate && intraday && lookupMarketOf(candidate) !== mainMarket
  const full = items.length >= MAX_COMPARE
  const disabledReason = full ? `最多叠加 ${MAX_COMPARE} 个` : crossMarket ? CROSS_MARKET_INTRADAY_NOTE : ''

  return (
    <div className="sl-cmp" data-testid="compare-bar">
      <ul className="sl-cmp__legend" aria-label="叠加比较">
        <li><b>{mainSymbol}</b> {fmtPct(mainValue)}</li>
        {items.map(it => (
          <li key={it.symbol} data-compare={it.symbol}>
            <b>{it.symbol}</b>{' '}
            {it.status === 'loading' && <span>加载中</span>}
            {it.status === 'error' && <span className="sl-cmp__bad">{COMPARE_FAILED_NOTE}</span>}
            {it.status === 'ready' && (it.closedSince
              ? <span>休市 · {it.closedSince.date} {fmtPct(it.closedSince.value)}</span>
              : <span>{fmtPct(it.value)}</span>)}
            {it.late && <span className="sl-cmp__late">{LATE_LISTING_NOTE}</span>}
            <button type="button" aria-label={`移除 ${it.symbol}`} onClick={() => onRemove(it.symbol)}>移除</button>
          </li>
        ))}
      </ul>
      {guardReason && <p className="sl-chart__notice" role="note">{guardReason}</p>}
      <form
        className="sl-cmp__add"
        onSubmit={e => {
          e.preventDefault()
          if (!candidate || disabledReason) return
          onAdd(candidate)
          setDraft('')
        }}
      >
        <label>
          <span className="visually-hidden">比较标的代码</span>
          <input value={draft} placeholder="叠加代码，如 SPY" onChange={e => setDraft(e.target.value)} aria-describedby={disabledReason ? hintId : undefined} />
        </label>
        <button type="submit" disabled={!candidate || !!disabledReason}>叠加比较</button>
        {disabledReason && <span id={hintId} className="sl-cmp__hint">{disabledReason}</span>}
      </form>
    </div>
  )
}
