import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, Grid3x3 } from 'lucide-react'
import { loadDataJson } from '../../utils/dataJson'
import { correlate, type CorrelationPair, type CorrelationResult } from './correlation'
import { seriesFor } from './priceSeries'
import type { Series } from './replay'
import { pct } from './summary'
import type { Portfolio } from './types'
import './correlationPanel.css'

const WINDOWS = [90, 180, 365] as const
type WindowDays = (typeof WINDOWS)[number]
const dayMs = 86_400_000
const REASONS: Record<NonNullable<CorrelationPair['reason']>, string> = {
  missing: '缺行情',
  invalid: '行情无效',
  weekly: '仅有周线',
  insufficient: '样本不足',
  constant: '收益无波动',
}

const hasSecurities = (p: Portfolio) => p.holdings.some(h => h.value > 0n)
const lookbackStart = (asOf: string, days: number) =>
  new Date(Date.parse(`${asOf}T00:00:00.000Z`) - days * dayMs).toISOString().slice(0, 10)
const gapDays = (a: string, b: string) =>
  (Date.parse(`${b}T00:00:00.000Z`) - Date.parse(`${a}T00:00:00.000Z`)) / dayMs
const short = (key: string) => key.slice(key.indexOf(':') + 1)
const fmtR = (r: number | null) => (r === null ? '—' : r.toFixed(2))
const heat = (r?: number | null) => r == null ? 'none' :
  (r < 0 ? 'negative' : 'positive') + Math.min(4,Math.floor(Math.abs(r)*5))

function parsePrices(raw: unknown): Record<string, Series> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const prices = (raw as { prices?: unknown }).prices
  if (!prices || typeof prices !== 'object' || Array.isArray(prices)) return null
  return prices as Record<string, Series>
}

function orderedKeys(result: CorrelationResult): string[] {
  const keys: string[] = []
  const seen = new Set<string>()
  for (const p of result.pairs) {
    for (const k of [p.left, p.right]) {
      if (!seen.has(k)) {
        seen.add(k)
        keys.push(k)
      }
    }
  }
  return keys
}

function findPair(pairs: CorrelationPair[], a: string, b: string): CorrelationPair | null {
  if (a === b) return null
  return pairs.find(p => (p.left === a && p.right === b) || (p.left === b && p.right === a)) ?? null
}

function Matrix({
  result,
  asOf,
  focus,
  onFocus,
}: {
  result: CorrelationResult
  asOf: string
  focus: [number, number] | null
  onFocus: (cell: [number, number]) => void
}) {
  const keys = orderedKeys(result)
  const n = keys.length
  useEffect(() => {
    if (!focus) return
    const el = document.querySelector<HTMLElement>('.pr-corr-cell[aria-selected="true"]')
    el?.focus()
  }, [focus])
  if (n < 2) return <p role="status">可入选证券不足两只，暂不计算两两相关。</p>
  const usable=result.pairs.filter(p=>p.r!==null)
  const strongest=usable.sort((a,b)=>(b.r??0)-(a.r??0))[0]
  const pair = focus ? findPair(result.pairs, keys[focus[0]], keys[focus[1]]) : strongest
  const stale = pair?.to && gapDays(pair.to, asOf) > 7
  const move = (row: number, col: number, key: string) => {
    if (key === 'ArrowUp') onFocus([Math.max(0, row - 1), col])
    else if (key === 'ArrowDown') onFocus([Math.min(n - 1, row + 1), col])
    else if (key === 'ArrowLeft') onFocus([row, Math.max(0, col - 1)])
    else if (key === 'ArrowRight') onFocus([row, Math.min(n - 1, col + 1)])
    else if (key === 'Home') onFocus([row, 0])
    else if (key === 'End') onFocus([row, n - 1])
  }
  return <>
    <small>越接近 +1，涨跌越同步。越接近 −1，越倾向反向变动。暖色为正，蓝色为负。点击格子查看区间和样本数。</small>
    <div className="pr-corr-scroll">
      <div role="grid" aria-label="组合相关性热力矩阵" className="pr-corr-matrix">
        <div role="row" className="pr-corr-head">
          <div role="columnheader" className="pr-corr-corner"/>
          {keys.map(k => <div role="columnheader" key={k} title={k}>{short(k)}</div>)}
        </div>
        {keys.map((rowKey, i) => (
          <div role="row" key={rowKey}>
            <div role="rowheader" title={rowKey}>{short(rowKey)}</div>
            {keys.map((colKey, j) => {
              const cell = findPair(result.pairs, rowKey, colKey)
              const selected = focus?.[0] === i && focus?.[1] === j
              const label = i === j
                ? `${short(rowKey)} 自身`
                : `${short(rowKey)} 与 ${short(colKey)} 相关系数 ${fmtR(cell?.r ?? null)}`
              return <button
                key={colKey}
                type="button"
                role="gridcell"
                tabIndex={selected || (!focus && i === 0 && j === 1) ? 0 : -1}
                aria-selected={selected}
                aria-label={label}
                className="pr-corr-cell"
                data-heat={heat(cell?.r)}
                onClick={() => onFocus([i, j])}
                onKeyDown={e => {
                  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
                    e.preventDefault()
                    move(i, j, e.key)
                  } else if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onFocus([i, j])
                  }
                }}
              >{i === j ? '·' : fmtR(cell?.r ?? null)}</button>
            })}
          </div>
        ))}
      </div>
    </div>
    {focus && focus[0]===focus[1] && <small>同一标的，不做配对比较。</small>}
    {pair && <div className="pr-corr-detail" role="status">
      <b>{!focus && '最高相关系数 · '}{short(pair.left)} × {short(pair.right)}</b>
          <p>相关系数 <strong>{fmtR(pair.r)}</strong>
            {pair.reason ? ` · ${REASONS[pair.reason]}` : ''}
            {pair.n > 0 ? ` · 收益对 ${pair.n}` : ''}
            {pair.from && pair.to ? ` · 有效区间 ${pair.from} 至 ${pair.to}` : ''}
          </p>
          {stale && <p className="pr-corr-warn">该对有效行情截止早于估值日超过 7 天，区间可能偏旧。</p>}
    </div>}
  </>
}

function Body({ portfolio, days, onDays }: { portfolio: Portfolio; days: WindowDays; onDays: (d: WindowDays) => void }) {
  const [attempt, setAttempt] = useState(0)
  const [payload, setPayload] = useState<unknown>()
  const [focus, setFocus] = useState<[number, number] | null>(null)
  useEffect(() => {
    const abort = new AbortController()
    setPayload(undefined)
    loadDataJson('portfolio-correlation.json', { signal: abort.signal, fresh: attempt > 0, timeoutMs: 15000 })
      .then(value => { if (!abort.signal.aborted) setPayload(value ?? null) })
      .catch(() => { if (!abort.signal.aborted) setPayload(null) })
    return () => abort.abort()
  }, [attempt])
  const fallback = useMemo(()=>{
    if (!payload || typeof payload!=='object' || !('fallback' in payload) || !Array.isArray(payload.fallback)) return []
    const lookup=Object.fromEntries(payload.fallback.filter(k=>typeof k==='string').map(k=>[k,{dates:[],values:[]}]))
    return [...seriesFor(portfolio,lookup).keys()].map(short)
  },[portfolio,payload])
  const model = useMemo(() => {
    if (payload === undefined) return undefined
    const prices = parsePrices(payload)
    if (!prices) return null
    const series = seriesFor(portfolio, prices)
    const start = lookbackStart(portfolio.asOf, days)
    try {
      return correlate(portfolio, series, start, portfolio.asOf)
    } catch {
      return null
    }
  }, [portfolio, days, payload])
  useEffect(() => { setFocus(null) }, [days, payload])

  if (payload === undefined) return <p role="status">正在读取相关行情…</p>
  if (!model) return <p role="alert">相关行情读取失败或无法对齐。<button type="button" onClick={() => { setPayload(undefined); setAttempt(n => n + 1) }}>重新读取</button></p>

  return <>
    <div className="pr-meta">
      <label>回看窗口　<select aria-label="回看窗口" value={days} onChange={e => onDays(Number(e.target.value) as WindowDays)}>
        {WINDOWS.map(d => <option key={d} value={d}>近 {d} 天</option>)}
      </select></label>
      <small>回看区间 {lookbackStart(portfolio.asOf, days)} 至 {portfolio.asOf}</small>
    </div>
    <div className="pr-kpis">
      <div data-tone="known">有效行情占总资产<strong>{pct(model.covered)}</strong></div>
      <div data-tone={model.missing.length?"warn":undefined}>行情不足标的<strong>{model.missing.length}</strong></div>
      <div data-tone={model.omitted?"warn":undefined}>未入选（前 20 外）<strong>{model.omitted}</strong></div>
      <div>有效配对<strong>{model.pairs.filter(p=>p.r!==null).length} / {model.pairs.length}</strong></div>
    </div>
    {model.missing.length > 0 && <p className="pr-note">缺或不可用：{model.missing.map(short).join('、')}。原因见矩阵单元格与下方明细。</p>}
    {fallback.length>0 && <small>{fallback.join('、')} 的近期复权收益与站内存档不一致，已改用存档日线。</small>}
    {model.pairs.some(p=>p.to && gapDays(p.to,portfolio.asOf)>7) && <small>部分配对的末次共同观测距估值日超过 7 天，详见各格有效区间。</small>}
    <Matrix result={model} asOf={portfolio.asOf} focus={focus && Math.max(...focus)<orderedKeys(model).length ? focus : null} onFocus={setFocus}/>
    <details><summary>相关系数怎么算？</summary><p>按共同交易日之间的原币复权收益计算皮尔逊相关系数。跨市场同日收盘时间不同，现金不计入矩阵。跳过间隔超过 7 天的观测，至少需 30 对收益，缺值不填零。历史关联不预示未来。</p></details>
    <small>日线来自站内组合行情、Yahoo Finance 复权收盘价及境内 ETF 比例复权存档。每对证券的有效日期可能不同。</small>
  </>
}

export function CorrelationPanel({ portfolio, embedded=false }: { portfolio: Portfolio; embedded?: boolean }) {
  const [open, setOpen] = useState(false)
  const [days, setDays] = useState<WindowDays>(365)
  const empty = !hasSecurities(portfolio)
  return <section className="pr-box pr-history pr-corr">
    <h2>
      {embedded ? <>组合相关性<small>按共同交易日比较证券涨跌</small></> : <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Grid3x3 size={19} aria-hidden="true"/>组合相关性
        <small>{open ? '收起' : '近 '+days+' 天相关矩阵'}</small>
        <ChevronDown size={18} aria-hidden="true"/>
      </button>}
    </h2>
    {(embedded || open) && (empty
      ? <p role="status">当前没有可计入的证券持仓，不读取相关行情。</p>
      : <Body portfolio={portfolio} days={days} onDays={setDays}/>)}
  </section>
}
