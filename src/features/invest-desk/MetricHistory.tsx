import { isCalendarDate } from '../../utils/datasetEnvelope'
import React, { useMemo, useState } from 'react'
import type { Metric, Point } from './types'
import { age, stale, staleAfter } from './marketMetrics'
import './metricHistory.css'

type Range = 20 | 60 | 'all'
const MIN_PERCENTILE = 20
const W = 320, H = 168, L = 46, R = 12, T = 14, B = 26

const fmt = (n: number) => n.toLocaleString('zh-CN', { maximumFractionDigits: Math.abs(n) < 1 ? 4 : 2 })
const sgn = (n: number) => Math.abs(n) < 1e-10 ? '0' : (n > 0 ? '+' : '−') + fmt(Math.abs(n))
const withUnit = (n: number, unit: string) => fmt(n) + unit
const ms = (d: string) => Date.parse(d)

// 清洗：丢弃无效日期/非有限数值与晚于 day 的点，同日取最后一条，按日期升序。
export function cleanPoints(points: Point[], day: string): Point[] {
  const byDay = new Map<string, number>()
  for (const p of points ?? []) {
    if (!Array.isArray(p)) continue
    const [d, v] = p
    if (!isCalendarDate(d) || d > day) continue
    if (typeof v !== 'number' || !Number.isFinite(v)) continue
    byDay.set(d, v)
  }
  return [...byDay].sort((a, b) => (a[0] < b[0] ? -1 : 1))
}

// 与 valuationWindow 一致：样本内不高于当前值的个数占比。
export function percentileRank(values: number[], x: number) {
  return values.filter(v => v <= x).length / values.length * 100
}

export function MetricHistory({ metric, day }: { metric: Metric; day: string }) {
  const all = useMemo(() => cleanPoints(metric.points, day), [metric.points, day])
  const n = all.length
  const options: Range[] = [...(n > 20 ? [20 as const] : []), ...(n > 60 ? [60 as const] : []), ...(n >= 2 ? ['all' as const] : [])]
  const [pick, setPick] = useState<{ metric: Metric; range: Range }>({ metric, range: 'all' })
  const wanted = pick.metric === metric ? pick.range : 'all'
  const range: Range = options.includes(wanted) ? wanted : 'all'
  const sample = range === 'all' ? all : all.slice(-range)
  const [active, setActive] = useState<{ metric: Metric; i: number } | null>(null)
  const ai = active && active.metric === metric && active.i < sample.length ? active.i : null

  const m = sample.length
  const last = sample.at(-1)
  const first = sample[0]
  const outdated = all.length ? stale({ ...metric, points: all }, day) : true
  const lastAge = last ? age(day, last[0]) : 0

  const geo = useMemo(() => {
    if (m < 2) return null
    const vs = sample.map(p => p[1])
    const lo = Math.min(...vs), hi = Math.max(...vs)
    const span = hi - lo
    const t0 = ms(sample[0][0]), t1 = ms(sample[m - 1][0])
    const x = (d: string) => L + (ms(d) - t0) / (t1 - t0) * (W - L - R)
    const y = (v: number) => span === 0 ? (T + H - B) / 2 : H - B - (v - lo) / span * (H - T - B)
    const xy = sample.map(p => [x(p[0]), y(p[1])] as const)
    return { lo, hi, span, xy, path: xy.map(([a, b], i) => `${i ? 'L' : 'M'}${a.toFixed(1)} ${b.toFixed(1)}`).join('') }
  }, [sample, m])

  if (n === 0) {
    return <section className="mh" aria-label="指标历史"><p className="mh-empty" role="status">暂无可用的历史观测，不绘制趋势。</p><p className="mh-note">仅同一指标自身的历史对比，不构成投资建议。</p></section>
  }

  const setRange = (r: Range) => { setPick({ metric, range: r }); setActive(null) }
  const cur = last!
  const shown = ai === null ? null : sample[ai]

  const moveTo = (i: number) => setActive({ metric, i: Math.max(0, Math.min(m - 1, i)) })
  const onKey = (e: React.KeyboardEvent) => {
    const at = ai ?? m - 1
    if (e.key === 'ArrowLeft') moveTo(ai === null ? m - 1 : at - 1)
    else if (e.key === 'ArrowRight') moveTo(at + 1)
    else if (e.key === 'Home') moveTo(0)
    else if (e.key === 'End') moveTo(m - 1)
    else if (e.key === 'Escape') { setActive(null); return }
    else return
    e.preventDefault()
  }
  const onPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!geo) return
    const box = e.currentTarget.getBoundingClientRect()
    if (!box.width) return
    const px = (e.clientX - box.left) / box.width * W
    let best = 0
    geo.xy.forEach(([a], i) => { if (Math.abs(a - px) < Math.abs(geo.xy[best][0] - px)) best = i })
    moveTo(best)
  }

  const vs = sample.map(p => p[1])
  const hiPt = (() => { let k = 0; sample.forEach((p, i) => { if (p[1] >= sample[k][1]) k = i }); return sample[k] })()
  const loPt = (() => { let k = 0; sample.forEach((p, i) => { if (p[1] <= sample[k][1]) k = i }); return sample[k] })()
  const delta = last && first ? last[1] - first[1] : 0
  const rel = first && first[1] > 0 && ['点',' 美元','亿元','亿港元','倍'].includes(metric.unit) ? delta / first[1] * 100 : null
  const isPct = metric.unit === '%'
  const constant = geo ? geo.span === 0 : true
  const rank = m >= MIN_PERCENTILE && !constant ? percentileRank(vs, cur[1]) : null
  const tier = rank === null ? '' : rank >= 80 ? '偏高区' : rank <= 20 ? '偏低区' : '中间区'
  const rangeName = (r: Range) => r === 'all' ? '全部' : `近 ${r}`

  return (
    <section className="mh" aria-label="指标历史">
      <p className="mh-now">
        <span className="mh-now-label">{outdated ? '最近一次读数' : '当前读数'}</span>
        <strong className="mh-now-value">{withUnit(cur[1], metric.unit)}</strong>
        <time className="mh-now-date" dateTime={cur[0]}>{cur[0]}</time>
      </p>
      {outdated && <p className="mh-stale" role="status">已过期 · 距上次观测 {lastAge} 天（{metric.frequency}频超过 {staleAfter[metric.frequency]} 天未更新），以下为历史数据，不代表当前读数。</p>}

      {options.length > 1 && (
        <div className="mh-range" role="group" aria-label="观测范围">
          {options.map(r => (
            <button key={r} type="button" className="mh-btn" aria-pressed={range === r} onClick={() => setRange(r)}>
              {rangeName(r)}{r === 'all' ? '' : ' 个'}
            </button>
          ))}
        </div>
      )}

      {m < 2 ? (
        <p className="mh-empty" role="status">仅 {n} 个观测，样本不足，不绘制趋势，也不做区间对比。</p>
      ) : geo && (
        <>
          <div className="mh-comparison">
            <div className="mh-graph">
              <div
                className="mh-plot"
                tabIndex={0}
                role="group"
                aria-roledescription="折线图"
                aria-label={`${metric.label}历史折线，${first[0]} 至 ${last![0]}，共 ${m} 个观测。左右方向键逐点查看，Home、End 跳到首尾。`}
                onKeyDown={onKey}
                onPointerMove={onPointer}
                onPointerDown={onPointer}
                onPointerLeave={e => { if (e.pointerType === 'mouse') setActive(null) }}
                onBlur={() => setActive(null)}
              >
                <svg viewBox={`0 0 ${W} ${H}`} className="mh-svg" aria-hidden="true" focusable="false">
                  <line className="mh-grid" x1={L} x2={W - R} y1={T} y2={T} />
                  <line className="mh-grid" x1={L} x2={W - R} y1={H - B} y2={H - B} />
                  {!constant && <line className="mh-grid mh-grid-mid" x1={L} x2={W - R} y1={(T + H - B) / 2} y2={(T + H - B) / 2} />}
                  <text className="mh-tick" x={L - 6} y={constant ? (T + H - B) / 2 + 4 : T + 4} textAnchor="end">{fmt(geo.hi)}</text>
                  {!constant && <text className="mh-tick" x={L - 6} y={H - B + 4} textAnchor="end">{fmt(geo.lo)}</text>}
                  <text className="mh-tick" x={L} y={H - 8} textAnchor="start">{first[0]}</text>
                  <text className="mh-tick" x={W - R} y={H - 8} textAnchor="end">{last![0]}</text>
                  <path className="mh-line" d={geo.path} />
                  {!constant && [hiPt, loPt].map((p, k) => {
                    const i = sample.indexOf(p)
                    return <circle key={k} className="mh-ext" cx={geo.xy[i][0]} cy={geo.xy[i][1]} r="3" />
                  })}
                  <circle className="mh-last" cx={geo.xy[m - 1][0]} cy={geo.xy[m - 1][1]} r="4" />
                  {ai !== null && (
                    <g>
                      <line className="mh-cursor" x1={geo.xy[ai][0]} x2={geo.xy[ai][0]} y1={T} y2={H - B} />
                      <circle className="mh-dot" cx={geo.xy[ai][0]} cy={geo.xy[ai][1]} r="5" />
                    </g>
                  )}
                </svg>
              </div>
              <p className="mh-readout" aria-live="polite" data-active={ai !== null}>
                {shown ? <><time dateTime={shown[0]}>{shown[0]}</time> · <strong>{withUnit(shown[1], metric.unit)}</strong>（第 {ai! + 1}/{m} 个）</> : '移动指针、触摸或用方向键查看逐点日期与数值。'}
              </p>

            </div>
            <dl className="mh-stats">
              <div><dt>区间最高</dt><dd>{withUnit(hiPt[1], metric.unit)}<small>{hiPt[0]}</small></dd></div>
              <div><dt>区间最低</dt><dd>{withUnit(loPt[1], metric.unit)}<small>{loPt[0]}</small></dd></div>
              <div>
                <dt>较期初（{first[0]}）</dt>
                <dd className={delta > 0 ? 'mh-up' : delta < 0 ? 'mh-down' : undefined}>
                  {isPct ? `${sgn(delta)} 个百分点` : `${sgn(delta)}${metric.unit}`}
                  {!isPct && rel !== null && <small>{sgn(rel)}%</small>}
                </dd>
              </div>
              <div>
                <dt>所选样本分位</dt>
                <dd>
                  {rank !== null ? <>{fmt(rank)}%<small>{tier}</small></> : <small>{constant ? '区间内数值无差异，不分级' : `不足 ${MIN_PERCENTILE} 个观测，不计算分位`}</small>}
                </dd>
              </div>
              <div><dt>样本</dt><dd>{m} 个<small>{metric.frequency}频</small></dd></div>
            </dl>
          </div>
          <p className="mh-note">
            分位只相对当前所选的 {m} 个观测（{rangeName(range)}{range === 'all' ? '' : ' 个'}），表示不高于当前值的观测占比。切换范围后分位可能变化。
          </p>

          <details className="mh-details">
            <summary>历史明细（{m} 个，最新在前）</summary>
            <table className="mh-table">
              <thead><tr><th scope="col">日期</th><th scope="col">数值</th></tr></thead>
              <tbody>
                {sample.slice().reverse().map(([d, v]) => <tr key={d}><td>{d}</td><td>{withUnit(v, metric.unit)}</td></tr>)}
              </tbody>
            </table>
          </details>
        </>
      )}
      <p className="mh-note">仅同一指标自身的历史对比，不跨指标比较，不构成投资建议。</p>
    </section>
  )
}
