import React, { useMemo, useState } from 'react'
import { responsiveHeight, useElementWidth } from '../../hooks/useElementWidth'
import { fullDate, scoreText, verdict } from './model'
import type { WeekRow } from './types'

const TOP = 14
const AXIS = 26
const TIP_W = 178

type Pt = [number, number]
const fmt = (v: number): string => Math.round(v).toLocaleString('en-US')

/** 断开的地方不连线 */
function runs<T>(rows: (T | null)[]): T[][] {
  const out: T[][] = [[]]
  for (const r of rows) {
    if (r === null) { if (out[out.length - 1]!.length) out.push([]) } else out[out.length - 1]!.push(r)
  }
  return out.filter(r => r.length)
}
const line = (pts: Pt[]): string => pts.map(([a, b], i) => `${i ? 'L' : 'M'}${a.toFixed(1)},${b.toFixed(1)}`).join('')

function niceTicks(lo: number, hi: number): number[] {
  const step = [500, 1000, 2000, 2500, 5000, 10000].find(s => (hi - lo) / s <= 5) ?? 20000
  const out: number[] = []
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(v)
  return out
}

function Tip({ x, W, y, title, rows }: { x: number; W: number; y: number; title: string; rows: { key?: string; name: string; value: string }[] }): JSX.Element {
  const left = x + 12 + TIP_W > W ? x - 12 - TIP_W : x + 12
  return (
    <g className="dlt-tip" transform={`translate(${Math.max(0, left)},${y})`} aria-hidden="true">
      <rect width={TIP_W} height={30 + rows.length * 20} rx={8} />
      <text x={12} y={20} className="dlt-tip__date">{title}</text>
      {rows.map((r, i) => (
        <g key={r.name} transform={`translate(0,${40 + i * 20})`}>
          {r.key && <line x1={12} x2={24} y1={-4} y2={-4} className={r.key} />}
          <text x={r.key ? 30 : 12}>{r.name}</text>
          <text x={TIP_W - 12} textAnchor="end" className="dlt-tip__value">{r.value}</text>
        </g>
      ))}
    </g>
  )
}

/** 上下两张图共用横轴和十字线，各用各的纵轴 */
export default function ScoreCharts({ weekly }: { weekly: WeekRow[] }): JSX.Element {
  const [boxRef, measured] = useElementWidth<HTMLDivElement>(960)
  const [active, setActive] = useState<number | null>(null)
  const W = Math.max(280, measured)
  const narrow = W < 640
  const L = narrow ? 50 : 56
  const R = narrow ? 12 : 104
  const H1 = responsiveHeight(W, 220, 0.23, 280)
  const H2 = responsiveHeight(W, 240, 0.27, 330)

  const view = useMemo(() => {
    const times = weekly.map(w => Date.parse(w[0]))
    const t0 = times[0]!
    const span = times[times.length - 1]! - t0 || 1
    const xs = times.map(t => L + ((t - t0) / span) * (W - L - R))
    const ys = (v: number): number => TOP + (1 - v / 100) * (H1 - TOP - AXIS)
    const fair = weekly.map(([, close, , a, b, c]) => (a == null || b == null || c == null ? null : [close * a, close * b, close * c] as const))
    const all = [...weekly.map(w => w[1]), ...fair.flatMap(f => (f ? [...f] : []))]
    const [min, max] = [Math.min(...all), Math.max(...all)]
    const pad = (max - min || 1) * 0.04
    const [lo, hi] = [Math.max(0, min - pad), max + pad]
    const yp = (v: number): number => TOP + (1 - (v - lo) / (hi - lo)) * (H2 - TOP - AXIS)
    const years = [...new Set(weekly.map(w => w[0].slice(0, 4)))].map(y => ({ y, x: L + ((Date.parse(`${y}-01-01`) - t0) / span) * (W - L - R) })).filter(t => t.x >= L)
    const every = Math.ceil(years.length / Math.max(2, Math.floor((W - L - R) / 48)))
    const bands = runs(fair.map((f, i) => (f ? { x: xs[i]!, f } : null)))
    return {
      xs, ys, yp, fair,
      ticks: niceTicks(lo, hi),
      years: years.filter((_, i) => i % every === 0),
      score: runs(weekly.map((w, i): Pt | null => (w[2] == null ? null : [xs[i]!, ys(w[2])]))).map(line).join(''),
      price: line(weekly.map((w, i): Pt => [xs[i]!, yp(w[1])])),
      mid: bands.map(b => line(b.map((p): Pt => [p.x, yp(p.f[1])]))).join(''),
      band: bands.map(b => `${line([...b.map((p): Pt => [p.x, yp(p.f[2])]), ...[...b].reverse().map((p): Pt => [p.x, yp(p.f[0])])])}Z`).join(''),
    }
  }, [weekly, W, L, R, H1, H2])

  const last = weekly.length - 1
  const { xs, ys, yp, fair } = view
  const onMove = (e: React.PointerEvent<SVGSVGElement>): void => {
    const box = e.currentTarget.getBoundingClientRect()
    if (!box.width) return
    const px = ((e.clientX - box.left) / box.width) * W
    let best = 0
    xs.forEach((x, i) => { if (Math.abs(x - px) < Math.abs(xs[best]! - px)) best = i })
    setActive(best)
  }
  const onKey = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') { setActive(null); return }
    const step = { ArrowLeft: -1, ArrowRight: 1, Home: -Infinity, End: Infinity }[e.key]
    if (step === undefined) return
    e.preventDefault()
    setActive(i => Math.max(0, Math.min(last, (i ?? last) + step)))
  }
  const pointer = {
    onPointerDown: onMove,
    onPointerMove: onMove,
    onPointerLeave: (e: React.PointerEvent) => { if (e.pointerType !== 'touch') setActive(null) },
  }

  const at = active === null ? null : weekly[active]!
  // 窄屏放不下浮动提示，读数写在两张图中间，没点的时候写最新一周
  const read = weekly[active ?? last]!
  const readFair = fair[active ?? last]
  const x = active === null ? 0 : xs[active]!
  const atFair = active === null ? null : fair[active]!
  const end = weekly[last]!
  const endFair = fair[last]
  // 右端两个名字挤在一起时推开
  const priceY = yp(end[1])
  const midY = endFair ? yp(endFair[1]) : priceY
  const push = Math.abs(priceY - midY) < 36 ? (36 - Math.abs(priceY - midY)) / 2 : 0
  const up = priceY <= midY ? -1 : 1

  const xAxis = (H: number): JSX.Element => (
    <>
      <line className="dlt-axis" x1={L} x2={W - R} y1={H - AXIS} y2={H - AXIS} />
      {view.years.map(t => <text key={t.y} className="dlt-tick" x={t.x} y={H - 7} textAnchor="middle">{t.y}</text>)}
    </>
  )

  return (
    <div className="dlt-charts" ref={boxRef} role="group" tabIndex={0} aria-label="评分和点位走势，左右方向键逐周看" onKeyDown={onKey} onBlur={() => setActive(null)}>
      <h3>评分：越高越便宜</h3>
      <svg viewBox={`0 0 ${W} ${H1}`} role="img" aria-label={`穿透评分走势，最新 ${end[2] == null ? '没有数' : `${scoreText(end[2])} 分`}`} {...pointer}>
        <rect className="dlt-zone dlt-zone--good" x={L} width={W - L - R} y={ys(100)} height={ys(80) - ys(100)} />
        <rect className="dlt-zone dlt-zone--bad" x={L} width={W - L - R} y={ys(20)} height={ys(0) - ys(20)} />
        {[0, 20, 40, 60, 80, 100].map(v => (
          <g key={v}>
            <line className="dlt-grid" x1={L} x2={W - R} y1={ys(v)} y2={ys(v)} />
            <text className="dlt-tick" x={L - 8} y={ys(v) + 4} textAnchor="end">{v}</text>
          </g>
        ))}
        <line className="dlt-ref" x1={L} x2={W - R} y1={ys(50)} y2={ys(50)} />
        <path className="dlt-line dlt-line--fair" d={view.score} />
        <text className="dlt-note dlt-halo" x={L + 8} y={ys(100) + 17}>80 分以上：便宜</text>
        <text className="dlt-note dlt-halo" x={L + 8} y={ys(0) - 8}>20 分以下：贵</text>
        <text className="dlt-note dlt-halo" x={W - R - 8} y={ys(50) + 16} textAnchor="end">50 分：现价等于估出的价值</text>
        {end[2] != null && <circle className="dlt-dot dlt-dot--fair" cx={xs[last]} cy={ys(end[2])} r={4.5} />}
        {end[2] != null && !narrow && <text className="dlt-end" x={xs[last]! + 12} y={ys(end[2]) + 5}>{scoreText(end[2])} 分</text>}
        {xAxis(H1)}
        {at && <line className="dlt-cross" x1={x} x2={x} y1={TOP} y2={H1 - AXIS} />}
        {at?.[2] != null && <circle className="dlt-dot dlt-dot--fair" cx={x} cy={ys(at[2])} r={4.5} />}
        {at && !narrow && <Tip x={x} W={W} y={TOP + 4} title={fullDate(at[0])} rows={[{ key: 'dlt-line--fair', name: '评分', value: at[2] == null ? '没有数' : `${scoreText(at[2])} · ${verdict(at[2]).word}` }]} />}
      </svg>

      {narrow && (
        <dl className="dlt-readout">
          <div><dt>{fullDate(read[0])}</dt><dd>{read[2] == null ? '没有评分' : `${scoreText(read[2])} 分 · ${verdict(read[2]).word}`}</dd></div>
          <div><dt>指数</dt><dd>{fmt(read[1])}</dd></div>
          <div><dt>合理，中性</dt><dd>{readFair ? fmt(readFair[1]) : '没有数'}</dd></div>
          <div><dt>保守到乐观</dt><dd>{readFair ? `${fmt(readFair[0])}–${fmt(readFair[2])}` : '没有数'}</dd></div>
        </dl>
      )}

      <h3>指数点位和估出的合理点位</h3>
      <ul className="dlt-legend">
        <li><i className="is-price" aria-hidden="true" />指数点位</li>
        <li><i className="is-fair" aria-hidden="true" />合理点位（中性）</li>
        <li><i className="is-band" aria-hidden="true" />保守到乐观</li>
      </ul>
      <svg viewBox={`0 0 ${W} ${H2}`} role="img" aria-label={`指数点位最新 ${fmt(end[1])}${endFair ? `，中性合理点位 ${fmt(endFair[1])}` : ''}`} {...pointer}>
        {view.ticks.map(v => (
          <g key={v}>
            <line className="dlt-grid" x1={L} x2={W - R} y1={yp(v)} y2={yp(v)} />
            <text className="dlt-tick" x={L - 8} y={yp(v) + 4} textAnchor="end">{fmt(v)}</text>
          </g>
        ))}
        <path className="dlt-band" d={view.band} />
        <path className="dlt-line dlt-line--fair" d={view.mid} />
        <path className="dlt-line dlt-line--price" d={view.price} />
        <circle className="dlt-dot dlt-dot--price" cx={xs[last]} cy={priceY} r={4.5} />
        {endFair && <circle className="dlt-dot dlt-dot--fair" cx={xs[last]} cy={midY} r={4.5} />}
        {!narrow && (
          <>
            <text className="dlt-end" x={xs[last]! + 12} y={priceY + up * push}>{fmt(end[1])}<tspan className="dlt-note" x={xs[last]! + 12} dy={15}>指数</tspan></text>
            {endFair && <text className="dlt-end" x={xs[last]! + 12} y={midY - up * push}>{fmt(endFair[1])}<tspan className="dlt-note" x={xs[last]! + 12} dy={15}>合理，中性</tspan></text>}
          </>
        )}
        {xAxis(H2)}
        {at && <line className="dlt-cross" x1={x} x2={x} y1={TOP} y2={H2 - AXIS} />}
        {at && <circle className="dlt-dot dlt-dot--price" cx={x} cy={yp(at[1])} r={4.5} />}
        {atFair && <circle className="dlt-dot dlt-dot--fair" cx={x} cy={yp(atFair[1])} r={4.5} />}
        {at && !narrow && <Tip x={x} W={W} y={TOP + 4} title={fullDate(at[0])} rows={[
          { key: 'dlt-line--price', name: '指数', value: fmt(at[1]) },
          ...(atFair ? [
            { key: 'dlt-line--fair', name: '合理，中性', value: fmt(atFair[1]) },
            { name: '保守到乐观', value: `${fmt(atFair[0])}–${fmt(atFair[2])}` },
          ] : []),
        ]} />}
      </svg>
      <p className="visually-hidden" aria-live="polite">
        {at ? `${fullDate(at[0])}，评分 ${at[2] == null ? '没有数' : scoreText(at[2])}，指数 ${fmt(at[1])}${atFair ? `，合理点位保守 ${fmt(atFair[0])}，中性 ${fmt(atFair[1])}，乐观 ${fmt(atFair[2])}` : '，没有合理点位'}` : ''}
      </p>
    </div>
  )
}
