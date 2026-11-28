#!/usr/bin/env node
/**
 * L-048：缩量横盘突破回测。只读 etf-volume inputs.json。
 * 用法：node docs/research/range-compression-2026-11-28/run.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { COST, windowStats } from '../../../scripts/research/etf-strategy-oos/strategies.mjs'

const here = p => fileURLToPath(new URL(p, import.meta.url))
const input = JSON.parse(readFileSync(here('../etf-volume-2026-11-25/inputs.json'), 'utf8'))

const W = 40
const BAND = 0.10
const VOL_RATIO = 0.75
const EXIT_W = 20
const EXIT_BAND = 0.08
const EXIT_VOL = 0.7
const EXIT_NEAR_HIGH = 0.03
const STOP = 0.15
const MIN_HOLD = 5
const WARMUP = 120

const WINDOWS = [
  ['全期', '2011-01-01', null],
  ['2011—2018', '2011-01-01', '2018-12-31'],
  ['2019起', '2019-01-01', null],
]

function toBars(rows) {
  return rows
    .filter(r => r[0] >= '2010-01-01' && Number.isFinite(r[1]) && r[1] > 0)
    .map(([date, close, value]) => ({
      date,
      close,
      value: Number.isFinite(value) && value > 0 ? value : null,
    }))
}

function runStrategy(bars, mode, params = null) {
  const P = params ?? {
    W, BAND, VOL_RATIO, EXIT_W, EXIT_BAND, EXIT_VOL, EXIT_NEAR_HIGH, STOP, MIN_HOLD,
  }
  // 按 P 重算局部指标（确认候选与探索口径参数不同）
  const n = bars.length
  const close = bars.map(b => b.close)
  const amt = bars.map(b => b.value)
  const ma = (i, len, series) => {
    if (i < len - 1) return null
    let s = 0
    for (let k = i - len + 1; k <= i; k++) {
      if (series[k] == null) return null
      s += series[k]
    }
    return s / len
  }
  const rangeOk = new Array(n).fill(false)
  const hi = new Array(n).fill(null)
  const shrink = new Array(n).fill(false)
  const amtMa10 = new Array(n).fill(null)
  const amtMa20 = new Array(n).fill(null)
  const amtMa30 = new Array(n).fill(null)
  const amtMa60 = new Array(n).fill(null)
  const hi60 = new Array(n).fill(null)
  const exitRangeOk = new Array(n).fill(false)

  for (let i = 0; i < n; i++) {
    amtMa10[i] = ma(i, 10, amt)
    amtMa20[i] = ma(i, 20, amt)
    amtMa30[i] = ma(i, 30, amt)
    amtMa60[i] = ma(i, 60, amt)
    if (amtMa20[i] != null && amtMa60[i] != null && amtMa60[i] > 0) {
      shrink[i] = amtMa20[i] <= P.VOL_RATIO * amtMa60[i]
    }
    if (i >= P.W - 1) {
      let mx = -Infinity, mn = Infinity
      for (let k = i - P.W + 1; k <= i; k++) {
        mx = Math.max(mx, close[k])
        mn = Math.min(mn, close[k])
      }
      hi[i] = mx
      const mid = (mx + mn) / 2
      rangeOk[i] = mid > 0 && (mx - mn) / mid <= P.BAND
    }
    if (i >= P.EXIT_W - 1) {
      let mx = -Infinity, mn = Infinity
      for (let k = i - P.EXIT_W + 1; k <= i; k++) {
        mx = Math.max(mx, close[k])
        mn = Math.min(mn, close[k])
      }
      const mid = (mx + mn) / 2
      exitRangeOk[i] = mid > 0 && (mx - mn) / mid <= P.EXIT_BAND
    }
    if (i >= 59) {
      let mx = -Infinity
      for (let k = i - 59; k <= i; k++) mx = Math.max(mx, close[k])
      hi60[i] = mx
    }
  }

  const eq = []
  const pos = []
  let cash = 1
  let units = 0
  let pend
  let entry = -1
  let peak = 0
  const roundTrips = []
  const buyEvents = []

  for (let i = 0; i < n; i++) {
    const px = bars[i].close
    if (pend === 'buy') {
      units = cash * (1 - COST) / px
      cash = 0
      entry = i
      peak = px
      pend = undefined
    } else if (pend === 'sell') {
      cash = units * px * (1 - COST)
      units = 0
      if (entry >= 0) roundTrips.push({ entry, exit: i, hold: i - entry })
      entry = -1
      pend = undefined
    }

    if (units) peak = Math.max(peak, px)

    if (i >= WARMUP && pend == null) {
      if (!units) {
        const j = i - 1
        if (j >= P.W - 1 && rangeOk[j] && shrink[j] && hi[j] != null) {
          let ok = bars[i].close > hi[j]
          if (ok && (mode === 'C2' || mode === 'E2')) {
            let s = 0, c = 0
            for (let k = j - P.W + 1; k <= j; k++) {
              if (amt[k] == null) { c = 0; break }
              s += amt[k]
              c++
            }
            const avg = c === P.W ? s / P.W : null
            ok = avg != null && amt[i] != null && amt[i] >= avg
          }
          if (ok) {
            pend = 'buy'
            let days = P.W
            for (let k = j - 1; k >= Math.max(0, j - 120); k--) {
              if (!rangeOk[k]) break
              days = j - k + 1
            }
            buyEvents.push({ i, days, px: bars[i].close })
          }
        }
      } else if (entry >= 0 && i - entry >= P.MIN_HOLD) {
        const stopHit = peak > 0 && px <= peak * (1 - P.STOP)
        const exitVol = amtMa10[i] != null && amtMa30[i] != null && amtMa30[i] > 0
          && amtMa10[i] <= P.EXIT_VOL * amtMa30[i]
        const nearHigh = hi60[i] != null && px >= hi60[i] * (1 - P.EXIT_NEAR_HIGH)
        const highConsol = exitRangeOk[i] && exitVol && nearHigh
        if (stopHit || highConsol) pend = 'sell'
      }
    }

    eq.push(units ? units * px : cash)
    pos.push(units ? 1 : 0)
  }

  for (const e of buyEvents) {
    const i = e.i
    e.fwd20 = i + 20 < n ? bars[i + 20].close / bars[i].close - 1 : null
    e.fwd60 = i + 60 < n ? bars[i + 60].close / bars[i].close - 1 : null
  }

  const exposure = pos.reduce((a, b) => a + b, 0) / Math.max(1, pos.length)
  return { eq, pos, exposure, roundTrips, buyEvents }
}

function holdEq(bars) {
  const eq = []
  let units = 0
  for (let i = 0; i < bars.length; i++) {
    if (i === 0) units = (1 - COST) / bars[i].close
    eq.push(units * bars[i].close)
  }
  return eq
}

function median(xs) {
  const a = xs.filter(x => x != null && Number.isFinite(x)).sort((x, y) => x - y)
  if (!a.length) return null
  const m = Math.floor(a.length / 2)
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2
}

function spearman(xs, ys) {
  const pairs = xs.map((x, i) => [x, ys[i]]).filter(([x, y]) => x != null && y != null && Number.isFinite(x) && Number.isFinite(y))
  const n = pairs.length
  if (n < 5) return { rho: null, n }
  const rank = arr => {
    const sorted = arr.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v)
    const r = new Array(arr.length)
    for (let i = 0; i < sorted.length; ) {
      let j = i
      while (j < sorted.length && sorted[j].v === sorted[i].v) j++
      const avg = (i + j - 1) / 2 + 1
      for (let k = i; k < j; k++) r[sorted[k].i] = avg
      i = j
    }
    return r
  }
  const rx = rank(pairs.map(p => p[0]))
  const ry = rank(pairs.map(p => p[1]))
  let sxy = 0, sx = 0, sy = 0
  const mx = rx.reduce((a, b) => a + b, 0) / n
  const my = ry.reduce((a, b) => a + b, 0) / n
  for (let i = 0; i < n; i++) {
    const dx = rx[i] - mx, dy = ry[i] - my
    sxy += dx * dy
    sx += dx * dx
    sy += dy * dy
  }
  return { rho: sx > 0 && sy > 0 ? sxy / Math.sqrt(sx * sy) : null, n }
}

/** 探索口径（非确认，看过严格结果后才写进报告项）：更短横盘、稍宽振幅、稍松缩量 */
const E_PARAMS = {
  W: 20, BAND: 0.12, VOL_RATIO: 0.85,
  EXIT_W, EXIT_BAND, EXIT_VOL, EXIT_NEAR_HIGH, STOP, MIN_HOLD,
}

const results = []
const allBuys = { C1: [], C2: [], E1: [], E2: [] }
const MODES = ['C1', 'C2', 'E1', 'E2']

for (const [code, meta] of Object.entries(input.targets)) {
  const bars = toBars(meta.rows)
  if (bars.length < WARMUP + 100) continue
  const b0 = holdEq(bars)
  const runs = {
    C1: runStrategy(bars, 'C1'),
    C2: runStrategy(bars, 'C2'),
    E1: runStrategy(bars, 'E1', E_PARAMS),
    E2: runStrategy(bars, 'E2', E_PARAMS),
  }
  for (const m of MODES) allBuys[m].push(...runs[m].buyEvents)

  const row = {
    code,
    name: meta.name,
    windows: {},
    exposure: { B0: 1, ...Object.fromEntries(MODES.map(m => [m, runs[m].exposure])) },
    trades: Object.fromEntries(MODES.map(m => [m, runs[m].roundTrips.length])),
    signals: Object.fromEntries(MODES.map(m => [m, runs[m].buyEvents.length])),
  }
  for (const [label, from, to] of WINDOWS) {
    row.windows[label] = { B0: windowStats(bars, b0, from, to) }
    for (const m of MODES) row.windows[label][m] = windowStats(bars, runs[m].eq, from, to)
  }
  results.push(row)
}

function medField(cand, win, field) {
  return median(results.map(r => r.windows[win]?.[cand]?.[field]))
}

function decide(cand, { confirm = true } = {}) {
  const fullA = medField(cand, '全期', 'annual')
  const b0A = medField('B0', '全期', 'annual')
  const fullDd = medField(cand, '全期', 'dd')
  const b0Dd = medField('B0', '全期', 'dd')
  const a11 = medField(cand, '2011—2018', 'annual')
  const b011 = medField('B0', '2011—2018', 'annual')
  const a19 = medField(cand, '2019起', 'annual')
  const b019 = medField('B0', '2019起', 'annual')
  const trades = median(results.map(r => r.trades[cand]))
  const signals = median(results.map(r => r.signals[cand]))
  const exposure = median(results.map(r => r.exposure[cand]))

  // 几乎从不交易时，回撤≈0 不能当真「更浅」
  const active = trades != null && trades >= 1 && exposure != null && exposure >= 0.02
  const g1 = active && fullA != null && b0A != null && fullA >= b0A - 1
  const g2 = active && fullDd != null && b0Dd != null && fullDd >= b0Dd + 3
  const g3 = active && a11 != null && b011 != null && a19 != null && b019 != null && a11 >= b011 - 2 && a19 >= b019 - 2
  const g4 = trades != null && trades >= 5
  const pass = g1 && g2 && g3 && g4
  const strong = pass && fullA >= b0A + 1
  let verdict = '不通过'
  if (!active) verdict = '不通过（信号过稀）'
  else if (pass && strong) verdict = '通过（明显）'
  else if (pass) verdict = '通过'
  else if (g1 && (g2 || g3)) verdict = '部分成立'
  if (!confirm && verdict.startsWith('通过')) verdict = `${verdict}·探索` // 探索项不得单独采用

  return {
    verdict,
    confirm,
    gates: { g1, g2, g3, g4, active },
    medianAnnual: fullA,
    medianAnnualB0: b0A,
    medianDd: fullDd,
    medianDdB0: b0Dd,
    medianAnnual2011: a11,
    medianAnnual2019: a19,
    medianTrades: trades,
    medianSignals: signals,
    medianExposure: exposure,
  }
}

const decision = {
  C1: decide('C1'),
  C2: decide('C2'),
  E1: decide('E1', { confirm: false }),
  E2: decide('E2', { confirm: false }),
}
const corr = Object.fromEntries(MODES.map(m => [m, {
  fwd20: spearman(allBuys[m].map(e => e.days), allBuys[m].map(e => e.fwd20)),
  fwd60: spearman(allBuys[m].map(e => e.days), allBuys[m].map(e => e.fwd60)),
  nEvents: allBuys[m].length,
  meanFwd20: median(allBuys[m].map(e => e.fwd20)),
  meanFwd60: median(allBuys[m].map(e => e.fwd60)),
}]))

const out = {
  id: 'L-048',
  generatedAt: new Date().toISOString(),
  source: 'docs/research/etf-volume-2026-11-25/inputs.json',
  params: { W, BAND, VOL_RATIO, EXIT_W, EXIT_BAND, EXIT_VOL, EXIT_NEAR_HIGH, STOP, MIN_HOLD, COST },
  exploratoryParams: E_PARAMS,
  windows: WINDOWS,
  decision,
  correlation: corr,
  results,
}
writeFileSync(here('./results.json'), JSON.stringify(out, null, 2) + '\n')
console.log(JSON.stringify({
  decision: Object.fromEntries(Object.entries(decision).map(([k, v]) => [k, {
    verdict: v.verdict, medianAnnual: v.medianAnnual, medianAnnualB0: v.medianAnnualB0,
    medianDd: v.medianDd, medianTrades: v.medianTrades, medianSignals: v.medianSignals, medianExposure: v.medianExposure,
  }])),
  correlation: corr,
}, null, 2))
