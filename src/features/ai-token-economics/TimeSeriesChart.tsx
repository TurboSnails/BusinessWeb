import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useElementWidth } from '../../hooks/useElementWidth'
import type { TsMarker, TsPoint, TsSeries } from './series'

const PAD_T = 18, PAD_B = 26, FONT = 11
const DAY = 864e5
const ms = (t: string): number => Date.parse(`${t.slice(0, 10)}T00:00:00Z`)
const gapDaysAt = (s: TsSeries, t: string) => s.gapDaysUntil && t <= s.gapDaysUntil.t ? s.gapDaysUntil.days : s.gapDays

export interface RangeOption { key: string; label: string; days: number | null }
export const RANGES_LONG: RangeOption[] = [{ key: 'all', label: '全部', days: null }, { key: '1y', label: '近一年', days: 365 }, { key: '6m', label: '近半年', days: 183 }]

function linearTicks(lo: number, hi: number, count = 4): number[] {
  const span = hi - lo || 1
  const raw = span / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => span / s <= count + 0.5) ?? mag * 10
  const out: number[] = []
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Number(v.toPrecision(12)))
  return out
}

function logTicks(lo: number, hi: number): number[] {
  const a = Math.floor(Math.log10(lo)), b = Math.ceil(Math.log10(hi))
  const decades: number[] = []
  for (let e = a; e <= b; e++) decades.push(10 ** e)
  const within = (v: number) => v >= lo * 0.999 && v <= hi * 1.001
  let ticks = decades.filter(within)
  if (ticks.length < 3) ticks = decades.flatMap(d => [d, 2 * d, 5 * d]).filter(within)
  return ticks
}

/** 横轴刻度：跨度长按年、中等按季度、短按月；不到四个月且点很少时直接标各点的日期（月-日） */
function timeTicks(t0: number, t1: number, narrow: boolean, stops: string[] = [], x?: (t: number) => number): Array<{ t: number; label: string }> {
  const years = (t1 - t0) / (365 * DAY)
  if (x && years < 0.34 && stops.length >= 2 && stops.length <= 12) {
    const minGap = narrow ? 44 : 56
    const out: Array<{ t: number; label: string }> = []
    let lastX = -Infinity
    for (const s of stops) {
      const t = ms(s), px = x(t)
      if (px - lastX < minGap) continue
      out.push({ t, label: s.slice(5, 10) }); lastX = px
    }
    return out
  }
  const stepMonths = years > (narrow ? 2.2 : 3.5) ? 12 : years > (narrow ? 0.9 : 1.6) ? 6 : years > 0.7 ? 3 : 1
  const d = new Date(t0)
  let y = d.getUTCFullYear(), m = d.getUTCMonth() + 1
  const out: Array<{ t: number; label: string }> = []
  for (let i = 0; i < 200; i++) {
    if (m > 12) { m -= 12; y++ }
    const t = Date.UTC(y, m - 1, 1)
    if (t > t1) break
    if (t >= t0 && (m - 1) % stepMonths === 0) out.push({ t, label: stepMonths === 12 ? `${y}` : `${String(y).slice(2)}-${String(m).padStart(2, '0')}` })
    m++
  }
  return out
}

interface Props {
  title: string
  unit?: string
  series: TsSeries[]
  format: (v: number) => string
  log?: boolean
  /** 纵轴从 0 起（线性坐标时） */
  zero?: boolean
  markers?: TsMarker[]
  ranges?: RangeOption[]
  /** 默认区间（ranges 里的 key），缺省为第一个 */
  defaultRange?: string
  showLatestDot?: boolean
  /** 返回 true 时按所选区间重新计算序列（如以区间首日为 100 的指数） */
  transform?: (series: TsSeries[], from: string | null) => TsSeries[]
  /** 图下的说明（怎么读、看到了什么、样本局限） */
  children?: React.ReactNode
}

/**
 * 时间序列折线图：横轴按真实日期，缺的日期留缺口；悬停 / 点按显示十字线与读数框（日期、各线数值、来源），
 * 键盘 ←→ 逐点、Home / End 到两端、Esc 退出。可切换显示哪些线、看哪段区间。
 * SVG 按容器实际宽度绘制；读数框是 HTML，位置经 ref 写入 CSS 变量（不用内联样式）。
 */
export default function TimeSeriesChart({ title, unit, series, format, log = false, zero = false, markers = [], ranges, defaultRange, showLatestDot = false, transform, children }: Props): JSX.Element {
  const [wrapRef, width] = useElementWidth<HTMLDivElement>(720)
  const tipRef = useRef<HTMLDivElement>(null)
  const [on, setOn] = useState<Record<string, boolean>>(() => Object.fromEntries(series.map(s => [s.key, !s.hidden])))
  const [range, setRange] = useState<string>(defaultRange ?? ranges?.[0]?.key ?? 'all')
  const [active, setActive] = useState<number | null>(null)

  const allDates = useMemo(() => series.flatMap(s => s.points.map(p => p.t)).sort(), [series])
  const lastT = allDates[allDates.length - 1] ?? ''
  const days = ranges?.find(r => r.key === range)?.days ?? null
  const from = days && lastT ? new Date(ms(lastT) - days * DAY).toISOString().slice(0, 10) : null

  const view = useMemo(() => {
    const base = transform ? transform(series, from) : series
    return base.filter(s => on[s.key]).map(s => ({ ...s, points: from ? s.points.filter(p => p.t >= from) : s.points }))
  }, [series, on, from, transform])

  /** 所有可见线的日期并集：悬停与键盘在这些日期之间移动 */
  const stops = useMemo(() => [...new Set(view.flatMap(s => s.points.filter(p => p.v !== null).map(p => p.t)))].sort(), [view])

  useEffect(() => { setActive(null) }, [stops])

  const W = Math.max(280, width)
  const narrow = W < 560
  const H = narrow ? 230 : 290
  const PAD_R = 14
  const plotH = H - PAD_T - PAD_B

  const geo = useMemo(() => {
    const vals = view.flatMap(s => s.points.map(p => p.v)).filter((v): v is number => v !== null && (!log || v > 0))
    if (!vals.length || !stops.length) return null
    let lo = Math.min(...vals), hi = Math.max(...vals)
    let ticks: number[]
    let y: (v: number) => number
    if (log) {
      lo = lo / 1.25; hi = hi * 1.25
      ticks = logTicks(lo, hi)
      const a = Math.log10(lo), b = Math.log10(hi)
      y = v => PAD_T + (1 - (Math.log10(v) - a) / (b - a || 1)) * plotH
    } else {
      const pad = (hi - lo) * 0.08 || Math.abs(hi) * 0.1 || 1
      lo = zero ? Math.min(0, lo) : lo - pad; hi = hi + pad
      ticks = linearTicks(lo, hi)
      y = v => PAD_T + (1 - (v - lo) / (hi - lo || 1)) * plotH
    }
    // 左边距按最宽的纵轴刻度文字算（中文约 11px、其余约 6.5px），窄屏时刻度不被裁掉
    const textW = (str: string) => [...str].reduce((w, c) => w + (/[\u2E80-\uFFFF]/.test(c) ? FONT : FONT * 0.6), 0)
    const padL = Math.min(96, Math.max(34, Math.ceil(Math.max(...ticks.map(v => textW(format(v))))) + 10))
    const plotW = W - padL - PAD_R
    const t0 = ms(stops[0]), t1 = ms(stops[stops.length - 1])
    const x = (t: string | number) => padL + (t1 === t0 ? plotW / 2 : ((typeof t === 'number' ? t : ms(t)) - t0) / (t1 - t0) * plotW)
    const path = (s: TsSeries): string => {
      let out = '', pen = false, prevT = 0, prevY = 0
      for (const p of s.points) {
        if (p.v === null || (log && p.v <= 0)) { pen = false; continue }
        const t = ms(p.t), py = y(p.v)
        const gapDays = gapDaysAt(s, p.t)
        if (pen && gapDays && t - prevT > gapDays * DAY) pen = false
        if (pen && s.step) out += `L${x(t).toFixed(1)},${prevY.toFixed(1)}`
        out += `${pen ? 'L' : 'M'}${x(t).toFixed(1)},${py.toFixed(1)}`
        pen = true; prevT = t; prevY = py
      }
      if (s.step && pen) out += `L${x(t1).toFixed(1)},${prevY.toFixed(1)}`
      return out
    }
    return { x, y, ticks, t0, t1, padL, plotW, paths: view.map(s => ({ s, d: s.dotsOnly ? '' : path(s) })), xTicks: timeTicks(t0, t1, narrow, stops, x) }
  }, [view, stops, log, zero, W, H, format]) // eslint-disable-line react-hooks/exhaustive-deps

  const last = stops.length - 1
  const shown = active ?? last
  const curT = stops[shown]

  /** 某条线在 t 的读数：同一天优先；否则取 gapDays 一半以内最近的点；阶梯线取 t 之前最后一个点 */
  const valueAt = (s: TsSeries, t: string): TsPoint | null => {
    if (!t) return null
    const exact = s.points.find(p => p.t === t)
    if (exact) return exact
    const target = ms(t)
    if (s.step) { let best: TsPoint | null = null; for (const p of s.points) if (ms(p.t) <= target) best = p; return best }
    const tol = (gapDaysAt(s, t) ?? 0) / 2 * DAY
    let best: TsPoint | null = null, gap = Infinity
    for (const p of s.points) { const g = Math.abs(ms(p.t) - target); if (g < gap) { gap = g; best = p } }
    return best && gap <= tol ? best : null
  }

  /** 某条线在当前区间里最后一个有值的点（不悬停时的「最新」读数用它，各线日期可以不同）；
   *  区间内全是空值时退回最后一个点，保留它的说明（如「当周不在前 9 名」） */
  const lastOf = (s: TsSeries): TsPoint | null => {
    for (let i = s.points.length - 1; i >= 0; i--) if (s.points[i].v !== null) return s.points[i]
    return s.points[s.points.length - 1] ?? null
  }

  useLayoutEffect(() => {
    const tip = tipRef.current
    if (!tip || !geo || active === null || !curT) return
    // 读数框放在十字线左侧或右侧，并夹在图内，窄屏时不被裁掉
    const px = geo.x(curT), w = tip.offsetWidth
    const left = Math.max(0, Math.min(W - w, px > W / 2 ? px - 12 - w : px + 12))
    tip.style.setProperty('--ate-tip-x', `${left}px`)
  }, [active, geo, W, curT])

  const pick = (clientX: number, svg: SVGSVGElement): number => {
    if (!geo) return 0
    const box = svg.getBoundingClientRect()
    const rel = ((clientX - box.left) / Math.max(box.width, 1)) * W
    const t = geo.t0 + Math.max(0, Math.min(1, (rel - geo.padL) / geo.plotW)) * (geo.t1 - geo.t0)
    let best = 0, gap = Infinity
    stops.forEach((s, i) => { const g = Math.abs(ms(s) - t); if (g < gap) { gap = g; best = i } })
    return best
  }
  const onKeyDown = (event: React.KeyboardEvent<SVGSVGElement>): void => {
    const now = active ?? last
    const big = Math.max(1, Math.round(stops.length / 12))
    const next = ({ ArrowLeft: Math.max(0, now - 1), ArrowRight: Math.min(last, now + 1), PageUp: Math.max(0, now - big), PageDown: Math.min(last, now + big), Home: 0, End: last, Escape: null } as Record<string, number | null>)[event.key]
    if (next === undefined) return
    event.preventDefault()
    setActive(next)
  }

  const toggles = series.length > 1 && (
    <div className="ate-ts-toggles" role="group" aria-label={`${title}：显示哪些线`}>
      {series.map(s => (
        <button key={s.key} type="button" className="ate-ts-toggle" data-tone={s.tone} data-dashed={s.dashed ? 'true' : undefined} data-dots={s.dotsOnly ? 'true' : undefined}
          aria-pressed={!!on[s.key]} onClick={() => setOn(cur => ({ ...cur, [s.key]: !cur[s.key] }))}>{s.label}</button>
      ))}
    </div>
  )
  const rangeBar = ranges && (
    <div className="ate-ts-ranges" role="group" aria-label={`${title}：区间`}>
      {ranges.map(r => <button key={r.key} type="button" className="ate-ts-range" aria-pressed={range === r.key} onClick={() => setRange(r.key)}>{r.label}</button>)}
    </div>
  )

  const readout = (t: string, latest = false) => <>
    <time dateTime={t}>{t}</time>
    {view.map(s => {
      const p = latest ? lastOf(s) : valueAt(s, t)
      return <span key={s.key} className="ate-ts-read" data-tone={s.tone} data-dashed={s.dashed ? 'true' : undefined}>
        {s.label} <strong>{p && p.v !== null ? format(p.v) : '—'}</strong>{p && p.t !== t && <small>（{p.t}）</small>}{p?.note && <small>{p.note}</small>}
      </span>
    })}
  </>
  const sources = [...new Set(view.map(s => s.source))].join('；')
  const first = stops[0], latest = stops[last]
  const aria = `${title}${unit ? `（${unit}）` : ''}：${first ?? ''} 至 ${latest ?? ''}，${log ? '对数坐标，' : ''}`
    + view.map(s => { const p = lastOf(s); return `${s.label}最新 ${p && p.v !== null ? format(p.v) : '—'}` }).join('，')
    + '。可用左右方向键逐点查看。'

  return (
    <figure className="ate-ts">
      <figcaption>{title}{unit && <small> · {unit}{log ? '，对数坐标' : ''}</small>}</figcaption>
      {(toggles || rangeBar) && <div className="ate-ts-controls">{toggles}{rangeBar}</div>}
      <div className="ate-ts-plot" ref={wrapRef}>
        {!geo || !curT ? <p className="ate-note">{view.length ? '所选的线在这个区间里没有数据，换一个区间或多选几条线。' : '请至少选择一条线。'}</p> : <>
          <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label={aria} tabIndex={0}
            onPointerDown={e => { if (e.pointerType === 'mouse' && e.button !== 0) return; setActive(pick(e.clientX, e.currentTarget)) }}
            onPointerMove={e => setActive(pick(e.clientX, e.currentTarget))}
            onPointerLeave={e => { if (e.pointerType === 'mouse') setActive(null) }}
            onBlur={() => setActive(null)}
            onKeyDown={onKeyDown}>
            {geo.ticks.map(v => <g key={`y${v}`}>
              <line className="ate-ts-grid" x1={geo.padL} x2={W - PAD_R} y1={geo.y(v)} y2={geo.y(v)} />
              <text className="ate-ts-tick" x={geo.padL - 6} y={geo.y(v) + 4} textAnchor="end" fontSize={FONT}>{format(v)}</text>
            </g>)}
            {geo.xTicks.map(tk => <text key={`x${tk.t}`} className="ate-ts-tick" x={geo.x(tk.t)} y={H - 8} textAnchor="middle" fontSize={FONT}>{tk.label}</text>)}
            {markers.filter(m => ms(m.t) >= geo.t0 && ms(m.t) <= geo.t1).map(m => {
              // 靠近右边时文字放到线的左侧
              const mx = geo.x(m.t), flip = mx + m.label.length * 10 + 6 > W - PAD_R
              return <g key={`m${m.t}`} className="ate-ts-marker">
                <line x1={mx} x2={mx} y1={PAD_T} y2={H - PAD_B} />
                <text x={flip ? mx - 3 : mx + 3} y={PAD_T + 9} fontSize={10} textAnchor={flip ? 'end' : 'start'}>{m.label}</text>
              </g>
            })}
            {geo.paths.map(({ s, d }) => d && <path key={s.key} className="ate-ts-line" data-tone={s.tone} data-dashed={s.dashed ? 'true' : undefined} d={d} />)}
            {geo.paths.flatMap(({ s }) => {
              const showAllDots = s.dotsOnly || s.step || (s.points.length <= 40 && (!s.gapDays || s.gapDays >= 90))
              if (!showAllDots && !s.gapDaysUntil) return []
              return s.points.filter(p => p.v !== null && (!log || p.v > 0)
                && (showAllDots || (s.gapDaysUntil && p.t <= s.gapDaysUntil.t))).map(p =>
                <circle key={`${s.key}${p.t}`} className="ate-ts-dot" data-tone={s.tone} data-hollow={s.dotsOnly ? 'true' : undefined} cx={geo.x(p.t)} cy={geo.y(p.v!)} r={s.dotsOnly ? 4 : 2.6} />)
            })}
            {showLatestDot && active === null && view.map(s => {
              const p = lastOf(s)
              return p && p.v !== null && (!log || p.v > 0) ? <circle key={s.key} className="ate-ts-dot ate-ts-dot--active" data-tone={s.tone} cx={geo.x(p.t)} cy={geo.y(p.v)} r={4.5} /> : null
            })}
            {active !== null && <line className="ate-ts-cursor" x1={geo.x(curT)} x2={geo.x(curT)} y1={PAD_T} y2={H - PAD_B} />}
            {active !== null && view.map(s => { const p = valueAt(s, curT); return p && p.v !== null && (!log || p.v > 0) ? <circle key={`a${s.key}`} className="ate-ts-dot ate-ts-dot--active" data-tone={s.tone} cx={geo.x(p.t)} cy={geo.y(p.v)} r={4.5} /> : null })}
          </svg>
          {active !== null && <div className="ate-ts-tip" ref={tipRef} aria-hidden="true">{readout(curT)}<span className="ate-ts-tip__src">来源：{sources}</span></div>}
        </>}
      </div>
      {curT && <p className="ate-ts-readout" aria-live="polite">{active === null && <span className="ate-ts-readout__hint">最新：</span>}{readout(curT, active === null)}</p>}
      {children && <div className="ate-ts-note">{children}</div>}
    </figure>
  )
}
