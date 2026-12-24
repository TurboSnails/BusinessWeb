import { useId, useMemo, useState } from 'react'
import type { Metrics } from './metrics'
import './healthChart.css'

const W = 320
const PAD_L = 4
const PAD_R = 4
const TOP_H = 132
const SUB_H = 76

type View = 'drawdown' | 'giveback'
const SUB: Record<View, string> = { drawdown: '离最高点多远', giveback: '领先少了多少' }

const pct = (v: number, signed = false): string => {
  const r = Math.round(v * 10000) / 100
  const s = Math.abs(r).toFixed(2)
  if (r < 0) return `−${s}%`
  return `${signed && r > 0 ? '+' : ''}${s}%`
}

function path(xs: number[], ys: number[]): string {
  return xs.map((x, i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${ys[i].toFixed(1)}`).join('')
}

/** 相对净值（1+相对收益）相对截至当日最高值的回吐，≤0 */
export function givebackSeries(relative: number[]): number[] {
  let peak = -Infinity
  return relative.map(r => {
    const nav = 1 + r
    peak = Math.max(peak, nav)
    return peak > 0 ? nav / peak - 1 : 0
  })
}

export function HealthChart({ metrics, benchmark, daily=true }: { metrics: Metrics; benchmark: string; daily?: boolean }) {
  const uid = useId()
  const trail = metrics.trail
  const n = trail.length
  const [view, setView] = useState<View>('drawdown')
  const [picked, setPicked] = useState<number | null>(null)

  const giveback = useMemo(() => givebackSeries(trail.map(t => t.relative)), [trail])
  const idx = Math.min(picked ?? n - 1, n - 1)

  const geo = useMemo(() => {
    const step = n > 1 ? (W - PAD_L - PAD_R) / (n - 1) : 0
    const xs = trail.map((_, i) => PAD_L + step * i)
    const vals = trail.flatMap(t => [t.strategy, t.benchmark, 0])
    const hi = Math.max(...vals)
    const lo = Math.min(...vals)
    const span = hi - lo || 1
    const yTop = (v: number) => 6 + (1 - (v - lo) / span) * (TOP_H - 12)
    const sub = view === 'drawdown' ? trail.map(t => t.drawdown) : giveback
    const subLo = Math.min(...sub, -0.0001)
    const ySub = (v: number) => 6 + (v / subLo) * (SUB_H - 12)
    return {
      xs,
      sPath: path(xs, trail.map(t => yTop(t.strategy))),
      bPath: path(xs, trail.map(t => yTop(t.benchmark))),
      zeroTop: yTop(0),
      sub,
      subPath: path(xs, sub.map(ySub)),
      subArea: `${path(xs, sub.map(ySub))}L${xs[xs.length - 1]?.toFixed(1)} 6L${xs[0]?.toFixed(1)} 6Z`,
      subLo,
    }
  }, [trail, giveback, view, n])

  if (n < 2) return null

  const pick = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    if (!box.width) return
    const ratio = (e.clientX - box.left) / box.width
    setPicked(Math.max(0, Math.min(n - 1, Math.round(ratio * (n - 1)))))
  }
  const move = (d: number) => setPicked(Math.max(0, Math.min(n - 1, idx + d)))
  const cx = geo.xs[idx]
  const cur = trail[idx]
  const subVal = geo.sub[idx]
  const subName = SUB[view]
  const sliderId = `${uid}-slider`

  return (
    <div className="shc-chart" data-testid="health-chart">
      <div className="shc-legend" aria-hidden="true">
        <span className="shc-key shc-key-strategy">这条规则</span>
        <span className="shc-key shc-key-bench">{benchmark}</span>
      </div>
      <svg
        className="shc-svg shc-svg-top"
        viewBox={`0 0 ${W} ${TOP_H}`}
        role="img"
        aria-label={`累计收益：这条规则与${benchmark}`}
        onPointerDown={pick}
        onPointerMove={e => e.buttons > 0 && pick(e)}
        data-testid="health-chart-top"
      >
        <line className="shc-zero" x1={PAD_L} x2={W - PAD_R} y1={geo.zeroTop} y2={geo.zeroTop} />
        <path className="shc-line shc-line-bench" d={geo.bPath} />
        <path className="shc-line shc-line-strategy" d={geo.sPath} />
        <line className="shc-cursor" x1={cx} x2={cx} y1={0} y2={TOP_H} />
      </svg>

      <div className="shc-switch" role="group" aria-label="下方曲线">
        {(['drawdown', 'giveback'] as const).map(v => (
          <button
            key={v}
            type="button"
            className={`shc-tab${view === v ? ' shc-tab-on' : ''}`}
            aria-pressed={view === v}
            onClick={() => setView(v)}
          >
            {SUB[v]}
          </button>
        ))}
      </div>
      <svg
        className="shc-svg shc-svg-sub"
        viewBox={`0 0 ${W} ${SUB_H}`}
        role="img"
        aria-label={subName}
        onPointerDown={pick}
        onPointerMove={e => e.buttons > 0 && pick(e)}
        data-testid="health-chart-sub"
      >
        <path className="shc-area" d={geo.subArea} />
        <path className="shc-line shc-line-sub" d={geo.subPath} />
        <line className="shc-cursor" x1={cx} x2={cx} y1={0} y2={SUB_H} />
      </svg>

      <div className="shc-scrub">
        <button type="button" className="shc-step" aria-label={daily?'前一日':'前一期'} disabled={idx <= 0} onClick={() => move(-1)}>
          ‹
        </button>
        <input
          id={sliderId}
          className="shc-range"
          type="range"
          min={0}
          max={n - 1}
          step={1}
          value={idx}
          aria-label={daily?'逐日核对':'逐期核对'}
          aria-valuetext={`${cur.date}`}
          onChange={e => setPicked(Number(e.target.value))}
        />
        <button type="button" className="shc-step" aria-label={daily?'后一日':'后一期'} disabled={idx >= n - 1} onClick={() => move(1)}>
          ›
        </button>
      </div>

      <dl className="shc-read" data-testid="health-chart-read" aria-live="polite">
        <div className="shc-read-date">
          <dt>日期</dt>
          <dd data-testid="shc-date">{cur.date}</dd>
        </div>
        <div>
          <dt>这条规则</dt>
          <dd data-testid="shc-strategy">{pct(cur.strategy, true)}</dd>
        </div>
        <div>
          <dt>{benchmark}</dt>
          <dd data-testid="shc-benchmark">{pct(cur.benchmark, true)}</dd>
        </div>
        <div>
          <dt>和对照比</dt>
          <dd data-testid="shc-relative">{pct(cur.relative, true)}</dd>
        </div>
        <div>
          <dt>{subName}</dt>
          <dd data-testid="shc-sub">{pct(subVal)}</dd>
        </div>
      </dl>
    </div>
  )
}
