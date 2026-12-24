import React, { useEffect, useMemo, useState } from 'react'
import { Segmented } from '../../components/ui/PageTabs'
import { PageDataFreshness } from '../../components/ui/PageDataFreshness'
import { TableWrap } from '../../components/ui'
import PlainFold from '../../components/PlainFold'
import { datasetErrorText, isAbortError, loadDataset } from '../../utils/dataJson'
import { isCalendarDate, type DatasetFreshness } from '../../utils/datasetEnvelope'
import { responsiveHeight, useElementWidth } from '../../hooks/useElementWidth'
import './silver-physical.css'

export const SILVER_PHYSICAL_FILE = 'silver-physical.json'
const TABLE_ROWS = 20
const MISSING = '暂缺'
const MEDIAN_WINDOW = 5

const LEASE_NOTE = '自算近似：COMEX 相邻主力合约价差隐含的远期利率，以 SOFR 减去；不是伦敦现货租赁利率'
const CLIP_NOTE = '个别剧烈行情日两地收盘时点不同，原始日值会出现假尖峰（例如 2026-01-30），主线用 5 日中位数'

type RangeId = '1y' | '3y' | 'all'
const RANGES: { id: RangeId; label: string }[] = [
  { id: '1y', label: '1 年' },
  { id: '3y', label: '3 年' },
  { id: 'all', label: '全部' },
]

export type LeasePoint = {
  date: string
  front: number
  lease: number
  sofr: number
  forward: number
  near: string
  far: string
  days: number
}

export type PremiumPoint = {
  date: string
  sge: number
  ny: number
  fx: number
  premium: number
  premiumExVat: number
}

export type PremiumView = PremiumPoint & { premMed: number; exMed: number }

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null

function fieldIndex(fields: unknown, name: string): number {
  if (!Array.isArray(fields)) return -1
  return fields.findIndex(item => item === name)
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value)
    return Number.isFinite(n) ? n : null
  }
  return null
}

function asText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null
}

function cell(row: unknown, index: number): unknown {
  return Array.isArray(row) && index >= 0 ? row[index] : undefined
}

function sortUnique<T extends { date: string }>(rows: T[]): T[] {
  const map = new Map<string, T>()
  for (const row of rows) map.set(row.date, row)
  return [...map.values()].sort((a, b) => a.date.localeCompare(b.date))
}

/** 按 fields 找列；缺列或整段损坏时返回空数组，坏行跳过。 */
export function parseLeaseBlock(block: unknown): LeasePoint[] {
  const rec = asRecord(block)
  if (!rec) return []
  const iDate = fieldIndex(rec.fields, 'date')
  const iFront = fieldIndex(rec.fields, 'front')
  const iLease = fieldIndex(rec.fields, 'lease')
  const iSofr = fieldIndex(rec.fields, 'sofr')
  const iForward = fieldIndex(rec.fields, 'forward')
  const iNear = fieldIndex(rec.fields, 'near')
  const iFar = fieldIndex(rec.fields, 'far')
  const iDays = fieldIndex(rec.fields, 'days')
  if ([iDate, iFront, iLease, iSofr, iForward, iNear, iFar, iDays].some(i => i < 0) || !Array.isArray(rec.rows)) return []
  const out: LeasePoint[] = []
  for (const row of rec.rows) {
    const date = cell(row, iDate)
    const front = asNumber(cell(row, iFront))
    const lease = asNumber(cell(row, iLease))
    const sofr = asNumber(cell(row, iSofr))
    const forward = asNumber(cell(row, iForward))
    const near = asText(cell(row, iNear))
    const far = asText(cell(row, iFar))
    const days = asNumber(cell(row, iDays))
    if (!isCalendarDate(date) || front === null || lease === null || sofr === null || forward === null || !near || !far || days === null) continue
    out.push({ date, front, lease, sofr, forward, near, far, days })
  }
  return sortUnique(out)
}

export function parsePremiumBlock(block: unknown): PremiumPoint[] {
  const rec = asRecord(block)
  if (!rec) return []
  const iDate = fieldIndex(rec.fields, 'date')
  const iSge = fieldIndex(rec.fields, 'sge')
  const iNy = fieldIndex(rec.fields, 'ny')
  const iFx = fieldIndex(rec.fields, 'fx')
  const iPremium = fieldIndex(rec.fields, 'premium')
  const iEx = fieldIndex(rec.fields, 'premiumExVat')
  if ([iDate, iSge, iNy, iFx, iPremium, iEx].some(i => i < 0) || !Array.isArray(rec.rows)) return []
  const out: PremiumPoint[] = []
  for (const row of rec.rows) {
    const date = cell(row, iDate)
    const sge = asNumber(cell(row, iSge))
    const ny = asNumber(cell(row, iNy))
    const fx = asNumber(cell(row, iFx))
    const premium = asNumber(cell(row, iPremium))
    const premiumExVat = asNumber(cell(row, iEx))
    if (!isCalendarDate(date) || sge === null || ny === null || fx === null || premium === null || premiumExVat === null) continue
    out.push({ date, sge, ny, fx, premium, premiumExVat })
  }
  return sortUnique(out)
}

/** 载荷可在顶层，也可误放在 data 里；两段互不影响。 */
export function parseSilverPhysical(payload: unknown): { lease: LeasePoint[]; premium: PremiumPoint[] } {
  const root = asRecord(payload)
  const nested = asRecord(root?.data)
  const src = nested && (nested.lease !== undefined || nested.premium !== undefined) ? nested : root
  return {
    lease: parseLeaseBlock(src?.lease),
    premium: parsePremiumBlock(src?.premium),
  }
}

function shiftYears(iso: string, years: number): string {
  const d = new Date(`${iso}T00:00:00.000Z`)
  d.setUTCFullYear(d.getUTCFullYear() - years)
  return d.toISOString().slice(0, 10)
}

export function sliceByRange<T extends { date: string }>(rows: T[], range: RangeId): T[] {
  if (range === 'all' || rows.length === 0) return rows
  const last = rows[rows.length - 1]!.date
  const cut = shiftYears(last, range === '1y' ? 1 : 3)
  return rows.filter(row => row.date >= cut)
}

/** 滚动中位数；开头不足 window 天时用已有天数。偶数个取中间两数平均。 */
export function rollingMedian(values: number[], window = MEDIAN_WINDOW): number[] {
  return values.map((_, i) => {
    const slice = values.slice(Math.max(0, i - window + 1), i + 1).slice().sort((a, b) => a - b)
    const mid = Math.floor(slice.length / 2)
    return slice.length % 2 ? slice[mid]! : (slice[mid - 1]! + slice[mid]!) / 2
  })
}

export function withRollingMedian(rows: PremiumPoint[], window = MEDIAN_WINDOW): PremiumView[] {
  const premMed = rollingMedian(rows.map(r => r.premium), window)
  const exMed = rollingMedian(rows.map(r => r.premiumExVat), window)
  return rows.map((row, i) => ({ ...row, premMed: premMed[i]!, exMed: exMed[i]! }))
}

export function leaseHint(start: string | undefined): string {
  const startBit = start ? `历史从 ${start} 起` : '历史起点待补'
  return `${LEASE_NOTE}。这个口径长期比伦敦租赁利率低约 1–2 个百分点（期货升水里还含仓储与交易成本），看的是突然上升，尤其是期货由升水转为贴水的时候；${startBit}，过期合约取不到，2025-10 那次挤兑不在图里。`
}

const fmtPct = (v: number): string => `${v.toFixed(2)}%`
const fmtPx = (v: number): string => `${v.toFixed(2)} 美元/盎司`
const fmtAxisPct = (v: number): string => {
  const text = Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2)
  return `${text}%`
}
const fmtAxisPx = (v: number): string => v.toFixed(1)

function scaleOf(vals: number[], includeZero: boolean, extraTop = 0): { min: number; max: number } {
  const nums = includeZero ? [...vals, 0] : [...vals]
  const lo = Math.min(...nums)
  const hi = Math.max(...nums)
  const pad = (hi - lo) * 0.08 || Math.abs(hi) * 0.05 || 1
  return { min: lo - pad, max: hi + pad + extraTop }
}

function yOf(v: number, min: number, max: number, top: number, height: number): number {
  return top + (1 - (v - min) / (max - min || 1)) * height
}

function clip(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

function pathOf(dates: string[], vals: number[], x: (d: string) => number, y: (v: number) => number): string {
  return vals.map((v, i) => `${i ? 'L' : 'M'}${x(dates[i]!).toFixed(1)},${y(v).toFixed(1)}`).join('')
}

function hoverIndex(dates: string[], event: React.PointerEvent<SVGSVGElement>, width: number, left: number, right: number): number {
  const box = event.currentTarget.getBoundingClientRect()
  const rel = ((event.clientX - box.left) / box.width) * width
  const clamped = Math.max(0, Math.min(1, (rel - left) / (width - left - right)))
  const t0 = Date.parse(dates[0]!)
  const span = Math.max(Date.parse(dates.at(-1)!) - t0, 1)
  const t = t0 + clamped * span
  let best = 0
  let bestDist = Infinity
  for (let i = 0; i < dates.length; i++) {
    const dist = Math.abs(Date.parse(dates[i]!) - t)
    if (dist < bestDist) { best = i; bestDist = dist }
  }
  return best
}

export function axisYearMonths(dates: string[]): string[] {
  if (dates.length === 0) return []
  if (dates.length === 1) return [dates[0]!]
  const last = dates.length - 1
  const idxs = dates.length === 2
    ? [0, last]
    : dates.length < 8
      ? [0, Math.round(last / 2), last]
      : [0, Math.round(last / 3), Math.round((2 * last) / 3), last]
  return [...new Set(idxs)].map(i => dates[i]!)
}

function uniqueTicks(values: number[]): number[] {
  const seen = new Set<string>()
  const out: number[] = []
  for (const v of values) {
    const key = v.toFixed(6)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(v)
  }
  return out
}

function AxisTick({ x, y, text, anchor, kind }: { x: number; y: number; text: string; anchor: 'start' | 'end'; kind: string }): JSX.Element {
  return <text className="silver-phys__tick" data-tick={kind} x={x} y={y} textAnchor={anchor}>{text}</text>
}

function XAxisLabels({ dates, x, y, left, right, width }: {
  dates: string[]
  x: (d: string) => number
  y: number
  left: number
  right: number
  width: number
}): JSX.Element {
  const marks = axisYearMonths(dates)
  return (
    <>
      {marks.map((date, i) => {
        const anchor = i === 0 ? 'start' : i === marks.length - 1 ? 'end' : 'middle'
        const px = i === 0 ? left : i === marks.length - 1 ? width - right : x(date)
        return <text key={date} className="silver-phys__axis" data-tick="x" x={px} y={y} textAnchor={anchor}>{date.slice(0, 7)}</text>
      })}
    </>
  )
}

function RecentTable({ label, headers, rows }: { label: string; headers: string[]; rows: string[][] }): JSX.Element | null {
  if (rows.length === 0) return null
  return (
    <details className="silver-phys__table">
      <summary>查看最近 {rows.length} 个交易日数据</summary>
      <TableWrap label={label}>
        <table>
          <thead>
            <tr>{headers.map(h => <th key={h} scope="col">{h}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map(row => (
              <tr key={row[0]}>
                {row.map((cellText, i) => (
                  <td key={headers[i]}>{i === 0 ? <time dateTime={cellText}>{cellText}</time> : cellText}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </TableWrap>
    </details>
  )
}

function LeaseChart({ rows }: { rows: LeasePoint[] }): JSX.Element | null {
  const [hover, setHover] = useState<number | null>(null)
  const [boxRef, measured] = useElementWidth<HTMLElement>(320)
  const W = Math.max(260, measured)
  const H = responsiveHeight(W, 148)
  const LEFT = 48
  const RIGHT = 48
  const TOP = 12
  const BOTTOM = 20
  if (rows.length < 1) return null
  const dates = rows.map(r => r.date)
  const leases = rows.map(r => r.lease)
  const prices = rows.map(r => r.front)
  const t0 = Date.parse(dates[0]!)
  const span = Math.max(Date.parse(dates.at(-1)!) - t0, 1)
  const x = (date: string) => LEFT + ((Date.parse(date) - t0) / span) * (W - LEFT - RIGHT)
  const leaseMin = Math.min(...leases)
  const leaseMax = Math.max(...leases)
  const pxMin = Math.min(...prices)
  const pxMax = Math.max(...prices)
  const leaseScale = scaleOf(leases, true, Math.max(0.35, (Math.max(leaseMax, 0) - Math.min(leaseMin, 0)) * 0.12))
  const pxScale = scaleOf(prices, false)
  const plotH = H - TOP - BOTTOM
  const yLease = (v: number) => yOf(v, leaseScale.min, leaseScale.max, TOP, plotH)
  const yPx = (v: number) => yOf(v, pxScale.min, pxScale.max, TOP, plotH)
  // 切换区间后行数可能变少，悬停索引夹到范围内，避免越界读到 undefined
  const shown = hover === null ? rows.length - 1 : Math.min(hover, rows.length - 1)
  const zeroY = yLease(0)
  const leftTicks = uniqueTicks([leaseMax, leaseMin, 0])
  return (
    <>
      <figure className="silver-phys__chart" ref={boxRef}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img"
          aria-label={`COMEX 白银期货与期货隐含租赁利率：${dates[0]} 至 ${dates.at(-1)}，左轴租赁利率，右轴价格`}
          onPointerMove={e => setHover(hoverIndex(dates, e, W, LEFT, RIGHT))}
          onPointerLeave={() => setHover(null)}>
          <line className="silver-phys__zero" x1={LEFT} x2={W - RIGHT} y1={zeroY} y2={zeroY} />
          <path className="silver-phys__line silver-phys__line--lease" d={pathOf(dates, leases, x, yLease)} />
          <path className="silver-phys__line silver-phys__line--price" d={pathOf(dates, prices, x, yPx)} />
          <circle className="silver-phys__dot" cx={x(dates[shown]!)} cy={yLease(leases[shown]!)} r={3} />
          {leftTicks.map(v => (
            <AxisTick key={`l-${v}`} x={LEFT - 4} y={yLease(v) + 3} text={fmtAxisPct(v)} anchor="end" kind={v === 0 ? 'lease-zero' : v === leaseMax ? 'lease-max' : 'lease-min'} />
          ))}
          <AxisTick x={W - RIGHT + 4} y={yPx(pxMax) + 3} text={fmtAxisPx(pxMax)} anchor="start" kind="price-max" />
          <AxisTick x={W - RIGHT + 4} y={yPx(pxMin) + 3} text={fmtAxisPx(pxMin)} anchor="start" kind="price-min" />
          <XAxisLabels dates={dates} x={x} y={H - 4} left={LEFT} right={RIGHT} width={W} />
        </svg>
        <figcaption className="silver-phys__caption">
          <span>
            <time dateTime={dates[shown]}>{dates[shown]}</time>
            {' '}租赁利率 <strong>{fmtPct(leases[shown]!)}</strong>
            {' · '}COMEX <strong>{fmtPx(prices[shown]!)}</strong>
          </span>
          <span className="silver-phys__legends">
            <span><i className="silver-phys__swatch silver-phys__swatch--lease" aria-hidden="true" />租赁利率（左轴）</span>
            <span><i className="silver-phys__swatch silver-phys__swatch--price" aria-hidden="true" />COMEX 白银（右轴）</span>
            <span><i className="silver-phys__swatch silver-phys__swatch--zero" aria-hidden="true" />0%</span>
          </span>
        </figcaption>
      </figure>
      <RecentTable
        label="租赁利率最近数据"
        headers={['日期', '租赁利率', 'COMEX', '合约']}
        rows={rows.slice(-TABLE_ROWS).reverse().map(r => [r.date, fmtPct(r.lease), fmtPx(r.front), `${r.near}→${r.far}`])}
      />
    </>
  )
}

function PremiumChart({ rows }: { rows: PremiumView[] }): JSX.Element | null {
  const [hover, setHover] = useState<number | null>(null)
  const [boxRef, measured] = useElementWidth<HTMLElement>(320)
  const W = Math.max(260, measured)
  const Hpx = responsiveHeight(W, 120)
  const Hpr = responsiveHeight(W, 108)
  const LEFT = 50
  const RIGHT = 14
  const TOP = 10
  const BOTTOM = 18
  const GAP = 12
  if (rows.length < 1) return null
  const dates = rows.map(r => r.date)
  const sge = rows.map(r => r.sge)
  const ny = rows.map(r => r.ny)
  const prem = rows.map(r => r.premium)
  const ex = rows.map(r => r.premiumExVat)
  const premMed = rows.map(r => r.premMed)
  const exMed = rows.map(r => r.exMed)
  const t0 = Date.parse(dates[0]!)
  const span = Math.max(Date.parse(dates.at(-1)!) - t0, 1)
  const x = (date: string) => LEFT + ((Date.parse(date) - t0) / span) * (W - LEFT - RIGHT)
  const pxMin = Math.min(...sge, ...ny)
  const pxMax = Math.max(...sge, ...ny)
  const medMin = Math.min(...premMed, ...exMed)
  const medMax = Math.max(...premMed, ...exMed)
  const pxScale = scaleOf([...sge, ...ny], false)
  const prScale = scaleOf([...premMed, ...exMed], true)
  const clipped = prem.some(v => v < prScale.min || v > prScale.max) || ex.some(v => v < prScale.min || v > prScale.max)
  const plotH = Hpx - TOP - BOTTOM
  const yPx = (v: number) => yOf(v, pxScale.min, pxScale.max, TOP, plotH)
  const yPrRaw = (v: number) => Hpx + GAP + yOf(v, prScale.min, prScale.max, TOP, Hpr - TOP - BOTTOM)
  const yPr = (v: number) => yPrRaw(clip(v, prScale.min, prScale.max))
  const H = Hpx + GAP + Hpr
  // 切换区间后行数可能变少，悬停索引夹到范围内，避免越界读到 undefined
  const shown = hover === null ? rows.length - 1 : Math.min(hover, rows.length - 1)
  const zeroY = yPrRaw(0)
  const pctTicks = uniqueTicks([medMax, medMin, 0])
  return (
    <>
      <figure className="silver-phys__chart" ref={boxRef}>
        <svg viewBox={`0 0 ${W} ${H}`} role="img"
          aria-label={`上海金交所白银与纽约价格及溢价：${dates[0]} 至 ${dates.at(-1)}`}
          onPointerMove={e => setHover(hoverIndex(dates, e, W, LEFT, RIGHT))}
          onPointerLeave={() => setHover(null)}>
          <path className="silver-phys__line silver-phys__line--sge" d={pathOf(dates, sge, x, yPx)} />
          <path className="silver-phys__line silver-phys__line--ny" d={pathOf(dates, ny, x, yPx)} />
          <line className="silver-phys__zero" x1={LEFT} x2={W - RIGHT} y1={zeroY} y2={zeroY} />
          <path className="silver-phys__line silver-phys__line--raw" d={pathOf(dates, prem, x, yPr)} />
          <path className="silver-phys__line silver-phys__line--raw" d={pathOf(dates, ex, x, yPr)} />
          <path className="silver-phys__line silver-phys__line--prem" d={pathOf(dates, premMed, x, yPrRaw)} />
          <path className="silver-phys__line silver-phys__line--exvat" d={pathOf(dates, exMed, x, yPrRaw)} />
          <circle className="silver-phys__dot" cx={x(dates[shown]!)} cy={yPx(sge[shown]!)} r={3} />
          <AxisTick x={LEFT - 4} y={yPx(pxMax) + 3} text={fmtAxisPx(pxMax)} anchor="end" kind="px-max" />
          <AxisTick x={LEFT - 4} y={yPx(pxMin) + 3} text={fmtAxisPx(pxMin)} anchor="end" kind="px-min" />
          {pctTicks.map(v => (
            <AxisTick key={`p-${v}`} x={LEFT - 4} y={yPrRaw(v) + 3} text={fmtAxisPct(v)} anchor="end" kind={v === 0 ? 'prem-zero' : v === medMax ? 'prem-max' : 'prem-min'} />
          ))}
          <XAxisLabels dates={dates} x={x} y={H - 4} left={LEFT} right={RIGHT} width={W} />
        </svg>
        <figcaption className="silver-phys__caption">
          <span>
            <time dateTime={dates[shown]}>{dates[shown]}</time>
            {' '}上海 <strong>{fmtPx(sge[shown]!)}</strong>
            {' · '}纽约 <strong>{fmtPx(ny[shown]!)}</strong>
            {' · '}溢价原始 <strong>{fmtPct(prem[shown]!)}</strong>
            {' · '}5 日中位 <strong>{fmtPct(premMed[shown]!)}</strong>
            {' · '}扣税原始 <strong>{fmtPct(ex[shown]!)}</strong>
            {' · '}扣税中位 <strong>{fmtPct(exMed[shown]!)}</strong>
          </span>
          <span className="silver-phys__legends">
            <span><i className="silver-phys__swatch silver-phys__swatch--sge" aria-hidden="true" />上海（折美元）</span>
            <span><i className="silver-phys__swatch silver-phys__swatch--ny" aria-hidden="true" />纽约</span>
            <span><i className="silver-phys__swatch silver-phys__swatch--prem" aria-hidden="true" />含税溢价 5 日中位</span>
            <span><i className="silver-phys__swatch silver-phys__swatch--exvat" aria-hidden="true" />扣税溢价 5 日中位</span>
            <span><i className="silver-phys__swatch silver-phys__swatch--raw" aria-hidden="true" />原始日值</span>
          </span>
        </figcaption>
      </figure>
      {clipped && <p className="silver-phys__clip">{CLIP_NOTE}</p>}
      <RecentTable
        label="上海溢价最近数据"
        headers={['日期', '上海', '纽约', '含税溢价', '扣税溢价', '含税中位', '扣税中位']}
        rows={rows.slice(-TABLE_ROWS).reverse().map(r => [r.date, fmtPx(r.sge), fmtPx(r.ny), fmtPct(r.premium), fmtPct(r.premiumExVat), fmtPct(r.premMed), fmtPct(r.exMed)])}
      />
    </>
  )
}

function PairStat({ latest, prev, date }: { latest: string; prev: string | undefined; date: string }): JSX.Element {
  return (
    <p className="silver-phys__stat">
      最新 <strong>{latest}</strong>
      {prev !== undefined && <> · 前值 <strong>{prev}</strong></>}
      {' · '}<time dateTime={date}>{date}</time>
    </p>
  )
}

export default function SilverPhysical(): JSX.Element {
  const [status, setStatus] = useState<'loading' | 'ok' | 'error'>('loading')
  const [error, setError] = useState<string | null>(null)
  const [freshness, setFreshness] = useState<DatasetFreshness | null>(null)
  const [lease, setLease] = useState<LeasePoint[]>([])
  const [premium, setPremium] = useState<PremiumPoint[]>([])
  const [range, setRange] = useState<RangeId>('3y')

  useEffect(() => {
    const controller = new AbortController()
    setStatus('loading')
    loadDataset<unknown>(SILVER_PHYSICAL_FILE, null, { signal: controller.signal })
      .then(result => {
        if (controller.signal.aborted) return
        const parsed = parseSilverPhysical(result.data)
        setLease(parsed.lease)
        setPremium(parsed.premium)
        setFreshness(result.freshness)
        setError(null)
        setStatus('ok')
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || isAbortError(err)) return
        setLease([])
        setPremium([])
        setFreshness(null)
        setError(datasetErrorText(err))
        setStatus('error')
      })
    return () => controller.abort()
  }, [])

  const leaseLatest = lease.at(-1)
  const leasePrev = lease.length > 1 ? lease.at(-2) : undefined
  const premAll = useMemo(() => withRollingMedian(premium), [premium])
  const premView = useMemo(() => sliceByRange(premAll, range), [premAll, range])
  const premLatest = premAll.at(-1)
  const premPrev = premAll.length > 1 ? premAll.at(-2) : undefined

  const gap = premLatest?.exMed
  const plain = status === 'loading' ? '正在读取白银数据。'
    : status === 'error' ? '数据没读到，两张图暂缺。'
      : gap === undefined ? '暂时没有上海和纽约的比价。'
        : `扣掉税后，上海银价比纽约${gap >= 0 ? '贵' : '便宜'} ${fmtPct(Math.abs(gap))}。只作背景，不用做事。${freshness?.stale ? '数据偏旧。' : ''}`

  return (
    <PlainFold id="silver-physical" title="白银实物市场" plain={plain}>
    <div className="silver-phys">
      <p className="macro-muted">参照价格旁的实物背景，不参与阶段打分。</p>
      {status === 'loading' && <p className="macro-muted" role="status">正在加载白银实物数据…</p>}
      {status === 'error' && <p className="macro-muted" role="status">{error ?? '数据读取失败'}，两张图暂缺。</p>}
      {status !== 'loading' && (
        <PageDataFreshness datasets={[{ label: '白银实物', freshness, error: status === 'error' ? (error ?? '数据读取失败') : null }]} />
      )}

      <article className="silver-phys__block">
        <div className="silver-phys__title">
          <h3>COMEX 白银期货 vs 期货隐含租赁利率</h3>
          <p className="silver-phys__hint">{leaseHint(lease[0]?.date)}</p>
        </div>
        {leaseLatest
          ? (
            <>
              <PairStat latest={fmtPct(leaseLatest.lease)} prev={leasePrev ? fmtPct(leasePrev.lease) : undefined} date={leaseLatest.date} />
              <p className="silver-phys__stat">COMEX 连续近月 {fmtPx(leaseLatest.front)}{leasePrev && ` · 前值 ${fmtPx(leasePrev.front)}`} · 隐含利率用合约 {leaseLatest.near}→{leaseLatest.far}</p>
              <LeaseChart rows={lease} />
            </>
            )
          : <p className="silver-phys__missing">{MISSING}</p>}
      </article>

      <article className="silver-phys__block">
        <div className="silver-phys__title silver-phys__title--row">
          <div>
            <h3>上海金交所白银 vs 纽约</h3>
            <p className="silver-phys__hint">上图为折成美元的上海价与纽约价，下图为溢价。含税口径与 goldchartsrus 相同。主线是 5 个交易日中位数。</p>
          </div>
          <Segmented label="上海溢价区间" items={RANGES} value={range} onChange={setRange} />
        </div>
        {premLatest
          ? (
            <>
              <PairStat
                latest={`含税原始 ${fmtPct(premLatest.premium)} · 5 日中位 ${fmtPct(premLatest.premMed)} · 扣税原始 ${fmtPct(premLatest.premiumExVat)} · 扣税中位 ${fmtPct(premLatest.exMed)}`}
                prev={premPrev ? `含税原始 ${fmtPct(premPrev.premium)} · 扣税原始 ${fmtPct(premPrev.premiumExVat)}` : undefined}
                date={premLatest.date}
              />
              {premView.length ? <PremiumChart rows={premView} /> : <p className="silver-phys__missing">{MISSING}</p>}
            </>
            )
          : <p className="silver-phys__missing">{MISSING}</p>}
      </article>

      <div className="silver-phys__read">
        <p>租赁利率突然上升，通常意味着伦敦市场上能借到的实物白银变紧。上海溢价持续走高，说明中国实物需求强、进口窗口打开。含税溢价里大约有 13 个百分点是增值税，看趋势比盯绝对值更有用。</p>
        <p>这些读数与站长持有白银相关（模拟组合里白银单列），只作背景，不参与阶段打分，也不构成买卖指令。</p>
      </div>
    </div>
    </PlainFold>
  )
}
