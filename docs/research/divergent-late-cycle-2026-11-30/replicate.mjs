#!/usr/bin/env node
// L-072 第二实现（独立重写，不调用 run.py）：按 SPEC 第六节月度引擎重算主数字，与 results.json 比对（容差 1e-9）。
// 用法：node docs/research/divergent-late-cycle-2026-11-30/replicate.mjs
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const here = p => fileURLToPath(new URL(p, import.meta.url))
const ro = JSON.parse(readFileSync(here('../return-objective-2026-11-28/inputs.json'), 'utf8'))
const sig = new Map(JSON.parse(readFileSync(here('./signals.json'), 'utf8')).rows.map(r => [r.d, r]))
const res = JSON.parse(readFileSync(here('./results.json'), 'utf8'))

const toIdx = d => { const [y, m] = d.split('-').map(Number); return y * 12 + m - 1 }
const fromIdx = i => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`
const ret = new Map(ro.monthly.returns.map(([d, r, c]) => [d, [r, c]]))
const eq = ro.equityShare

const base = t => eq[sig.get(t).tier]
const rules = {
  hold: () => 1,
  v22: base,
  M13: t => Math.min(1.3, 1.3 * base(t)),
  T: t => (sig.get(t).trendUp ? 1 : base(t)),
  C1: t => { const s = sig.get(t); return s.trendUp && s.n <= 1 ? Math.max(1, base(t)) : base(t) },
  C2: t => {
    const s = sig.get(t)
    if (s.trendUp && s.n <= 1) return Math.max(1, base(t))
    if (!s.trendUp && s.n >= 3) return Math.min(0.3, base(t))
    return base(t)
  },
}

function simulate(rule, lag) {
  const out = []
  let drift = null
  for (let i = toIdx('1973-03'); i <= toIdx('2026-10'); i += 1) {
    const m = fromIdx(i); const t = fromIdx(i - lag)
    if (!sig.has(t)) continue
    const e = rule(t)
    const [r, c] = ret.get(m)
    const gross = e * r + (1 - e) * c - Math.max(0, e - 1) * 0.015 / 12
    const cost = drift === null ? 0 : 0.001 * Math.abs(e - drift)
    out.push({ m, R: (1 + gross) * (1 - cost) - 1 })
    drift = e * (1 + r) / (1 + gross)
  }
  return out
}
function summarize(rows) {
  let nav = 1; let hi = 1; let dd = 0
  for (const { R } of rows) { nav *= 1 + R; if (nav > hi) hi = nav; dd = Math.min(dd, nav / hi - 1) }
  return { cagr: nav ** (12 / rows.length) - 1, maxDd: dd }
}

let worst = 0; let checks = 0
const cmp = (a, b, label) => { const d = Math.abs(a - b); worst = Math.max(worst, d); checks += 1; if (d > 1e-9) { console.error('不一致', label, a, b); process.exitCode = 1 } }
for (const [id, rule] of Object.entries(rules)) {
  const rows = simulate(rule, 2)
  const full = summarize(rows)
  const h1 = summarize(rows.filter(x => x.m < '2000-01'))
  const h2 = summarize(rows.filter(x => x.m >= '2000-01'))
  const l3 = summarize(simulate(rule, 3))
  cmp(full.cagr, res.perf[id].full.cagr, `${id} cagr`)
  cmp(full.maxDd, res.perf[id].full.maxDd, `${id} mdd`)
  cmp(h1.cagr, res.perf[id].h1.cagr, `${id} h1`)
  cmp(h2.cagr, res.perf[id].h2.cagr, `${id} h2`)
  cmp(h1.maxDd, res.perf[id].h1.maxDd, `${id} h1 mdd`)
  cmp(h2.maxDd, res.perf[id].h2.maxDd, `${id} h2 mdd`)
  cmp(l3.cagr, res.lag3[id].full.cagr, `${id} lag3`)
  console.log(id.padEnd(5), (full.cagr * 100).toFixed(4), (full.maxDd * 100).toFixed(4))
}
console.log(`第二实现：${checks} 项比较，最大差 ${worst.toExponential(2)}`)
