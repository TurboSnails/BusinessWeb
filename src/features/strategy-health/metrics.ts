// 策略健康度：累计收益、相对基准与回撤的纯函数计算。不含任何阈值或标签。

export type Point = { date: string; nav: number; benchmark: number }

export type Spell = {
  /** 当前相对高点的跌幅，≤0 */
  current: number
  /** 历来最深跌幅，≤0 */
  worst: number
  /** 当前这一段的高点日（末日即新高/持平时为末日） */
  peak: string
  /** 当前高点至末日的自然日数 */
  days: number
  /** 历来最长的一段：高点到首次收复高点（或截至末日）的自然日数 */
  longest: number
  /** 最深回撤对应的高点日；从未下跌时为首日 */
  worstPeak: string
  /** 最深回撤的谷底日；从未下跌时为首日 */
  trough: string
  /** 最深回撤之后首次收复该高点的日期；未收复或从未下跌为 null */
  recovered: string | null
}

export type TrailPoint = { date: string; strategy: number; benchmark: number; relative: number; drawdown: number }

export type Metrics = {
  strategy: number
  benchmark: number
  excess: number
  relative: number
  lag: Spell
  drawdown: Spell
  trail: TrailPoint[]
}

/** 浮点噪声容差：相对高点低于该比例内视为持平 */
const EPS = 1e-12
const DAY_MS = 86_400_000
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

function dayNumber(date: string): number | null {
  const m = DATE_RE.exec(date)
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const back = new Date(0)
  back.setUTCFullYear(y, mo - 1, d) // 避免 Date.UTC 把 0–99 年当成 19xx
  const t = back.getTime()
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null
  return Math.round(t / DAY_MS)
}

const clean = (x: number) => (Math.abs(x) <= EPS ? 0 : x) // 与高点判断使用相同的浮点容差

function spellOf(dates: string[], days: number[], values: number[]): Spell {
  let peakIdx = 0
  let peakVal = values[0]
  let worst = 0
  let worstPeak = dates[0]
  let trough = dates[0]
  let recovered: string | null = null
  let worstOpen = false // 最深回撤所在这一段尚未收复
  let longest = 0
  let current = 0
  let inDrop = false

  for (let i = 1; i < values.length; i++) {
    const v = values[i]
    if (v >= peakVal * (1 - EPS)) {
      // 新高或持平：若此前处于回撤，则本段在此收复
      if (inDrop) {
        longest = Math.max(longest, days[i] - days[peakIdx])
        if (worstOpen) {
          recovered = dates[i]
          worstOpen = false
        }
        inDrop = false
      }
      peakIdx = i
      peakVal = Math.max(peakVal, v)
      current = 0
    } else {
      inDrop = true
      current = v / peakVal - 1
      if (current < worst - EPS) {
        worst = current
        worstPeak = dates[peakIdx]
        trough = dates[i]
        recovered = null
        worstOpen = true
      }
    }
  }
  const last = values.length - 1
  const openDays = days[last] - days[peakIdx]
  if (current < 0) longest = Math.max(longest, openDays)
  return {
    current: clean(current),
    worst: clean(worst),
    peak: dates[peakIdx],
    days: openDays,
    longest,
    worstPeak,
    trough,
    recovered,
  }
}

export function measure(points: Point[]): Metrics | null {
  if (!Array.isArray(points) || points.length < 2) return null
  const days: number[] = []
  for (const p of points) {
    if (!p || typeof p.date !== 'string') return null
    if (!(Number.isFinite(p.nav) && p.nav > 0 && Number.isFinite(p.benchmark) && p.benchmark > 0)) return null
    const d = dayNumber(p.date)
    if (d === null) return null
    if (days.length && d <= days[days.length - 1]) return null
    days.push(d)
  }
  const dates = points.map(p => p.date)
  const n0 = points[0].nav
  const b0 = points[0].benchmark
  const ratio0 = n0 / b0
  const ratios = points.map(p => p.nav / p.benchmark / ratio0)
  const navs = points.map(p => p.nav)

  let runPeak = navs[0]
  const trail: TrailPoint[] = points.map((p, i) => {
    runPeak = Math.max(runPeak, p.nav)
    const dd = p.nav >= runPeak * (1 - EPS) ? 0 : p.nav / runPeak - 1
    return {
      date: p.date,
      strategy: clean(p.nav / n0 - 1),
      benchmark: clean(p.benchmark / b0 - 1),
      relative: clean(ratios[i] - 1),
      drawdown: clean(dd),
    }
  })

  const lastT = trail[trail.length - 1]
  const result: Metrics = {
    strategy: lastT.strategy,
    benchmark: lastT.benchmark,
    excess: clean(lastT.strategy - lastT.benchmark),
    relative: lastT.relative,
    lag: spellOf(dates, days, ratios),
    drawdown: spellOf(dates, days, navs),
    trail,
  }
  const nums = [result.strategy, result.benchmark, result.excess, result.relative,
    result.lag.current, result.lag.worst, result.drawdown.current, result.drawdown.worst,
    ...trail.flatMap(t => [t.strategy, t.benchmark, t.relative, t.drawdown])]
  return nums.every(Number.isFinite) ? result : null
}
