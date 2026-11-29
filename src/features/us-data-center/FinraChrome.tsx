import React, { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { Search } from 'lucide-react'
import { stockPath } from './format'
import { searchRows } from './finraData'
import './finra-panels.css'

/** 代码 + 中文名（链接到个股查询） */
export function SymbolCell({ symbol, name }: { symbol: string; name?: string }): JSX.Element {
  return <th scope="row" className="usdc-finra-symbol">
    <Link className="usdc-symbol" to={stockPath(symbol)}>{symbol}</Link>
    {name && <small>{name}</small>}
  </th>
}

/** 逐日 / 逐周小柱图：缺数据的位置留空。label 给读屏用 */
export function MiniBars({ values, labels, label }: { values: (number | null)[]; labels: string[]; label: string }): JSX.Element | null {
  const present = values.filter((value): value is number => value !== null)
  if (present.length < 2) return null
  const max = Math.max(...present), min = Math.min(...present)
  const lo = Math.max(0, min - (max - min) * 0.5 - 1)
  const W = 240, H = 56, gap = 2
  const bar = (W - gap * (values.length - 1)) / values.length
  return <figure className="usdc-finra-bars">
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} preserveAspectRatio="none">
      {values.map((value, i) => value === null ? null : <rect key={labels[i] ?? i}
        x={i * (bar + gap)} width={bar} y={H - Math.max(2, (value - lo) / (max - lo || 1) * H)} height={Math.max(2, (value - lo) / (max - lo || 1) * H)}
        className={i === values.length - 1 ? 'is-latest' : undefined}><title>{`${labels[i]}：${value.toFixed(1)}%`}</title></rect>)}
    </svg>
    <figcaption><span>{labels[0]}</span><span>{labels.at(-1)}</span></figcaption>
  </figure>
}

/**
 * 查询框：输入代码或中文名，列出最多 6 个匹配，选中后由 render 画详情卡。
 * 只在本数据文件的股票范围内查。
 */
export function FinraLookup<T extends { symbol: string; name?: string }>({ rows, placeholder, render, emptyHint }: {
  rows: T[]
  placeholder: string
  render: (row: T) => React.ReactNode
  emptyHint: string
}): JSX.Element {
  const id = useId()
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<string | null>(null)
  const hits = searchRows(rows, query)
  const selected = rows.find(row => row.symbol === picked) ?? (hits[0]?.symbol === query.trim().toUpperCase().replace(/[/-]/g, '.') ? hits[0] : undefined)
  return <div className="usdc-finra-lookup">
    <label htmlFor={id}><Search size={15} aria-hidden="true" />查询</label>
    <input id={id} type="search" inputMode="search" autoComplete="off" spellCheck={false} placeholder={placeholder} value={query}
      onChange={event => { setQuery(event.target.value); setPicked(null) }} />
    {query.trim() && !selected && (hits.length
      ? <ul className="usdc-finra-hits" aria-label="匹配的股票">{hits.map(row => <li key={row.symbol}>
        <button type="button" onClick={() => { setPicked(row.symbol); setQuery(row.symbol) }}><strong>{row.symbol}</strong>{row.name && <span>{row.name}</span>}</button>
      </li>)}</ul>
      : <p className="usdc-finra-miss">{emptyHint}</p>)}
    {selected && <div className="usdc-finra-card" aria-live="polite">{render(selected)}</div>}
  </div>
}

export function FinraFooter(): JSX.Element {
  return <p className="usdc-finra-footer">数据：FINRA · 不构成买卖建议</p>
}
