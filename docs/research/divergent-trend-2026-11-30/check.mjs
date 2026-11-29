#!/usr/bin/env node
// L-071 独立第二实现：只读 R1、R2 与生产代码 evaluate，不读 run.py 的输出与 tiers.json。
// 复算持有、M13、C1、C2 主口径（1973-03 至 2026-10，d+2，RF+1.5%，成本 0.1%）的年化与月度最大回撤，
// 并与 results.json 对比（差 < 1e-9 视为一致）。
// 用法：node docs/research/divergent-trend-2026-11-30/check.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '../../..')
const { evaluate } = await import(pathToFileURL(resolve(ROOT, 'scripts/lib/macro-posture/model.mjs')).href)
const R1 = JSON.parse(readFileSync(resolve(ROOT, 'docs/research/return-objective-2026-11-28/inputs.json'), 'utf8'))
const R2 = JSON.parse(readFileSync(resolve(ROOT, 'docs/research/robustness-2026-11-25/inputs.json'), 'utf8'))

const SHARE = { offense: 1, 'lean-offense': 0.85, neutral: 0.7, 'lean-defense': 0.5, defense: 0.3 }
const avgPrice = R1.monthly.price.map(([d, p]) => ({ d, p }))
const priceIdx = new Map(avgPrice.map((x, i) => [x.d, i]))
const ret = new Map(R1.monthly.returns.map(([d, r, c]) => [d, { r, c }]))

const shift = (d, k) => {
  const t = new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1 + k, 1))
  return t.toISOString().slice(0, 7)
}
const trend = d => {
  const i = priceIdx.get(d)
  const last10 = avgPrice.slice(i - 9, i + 1).map(x => x.p)
  const p = avgPrice[i].p
  return { below: p < last10.reduce((a, b) => a + b) / 10, up3: p > avgPrice[i - 3].p }
}

const comps = new Map(R2.realtime.map(r => [r.d, r.components]))
const exposure = {
  hold: () => 1,
  M13: d => Math.min(1.3 * SHARE[R1.monthly.timeline.find(([m]) => m === d)[1]], 1.3),
  C1: d => (trend(d).below ? 0.5 : 1.3),
  C2: d => {
    const t = trend(d)
    const tier = evaluate({ components: comps.get(d), tactical: { below: t.below && !t.up3 } }).final.tier
    return Math.min(1.3 * SHARE[tier], 1.3)
  },
}

function backtest(fn) {
  let nav = 1, peak = 1, dd = 0, last = null, n = 0
  for (let m = '1973-03'; m <= '2026-10'; m = shift(m, 1)) {
    const e = fn(shift(m, -2))
    const { r, c } = ret.get(m)
    const fee = last === null ? 0 : 0.001 * Math.abs(e - last)
    nav *= 1 + e * r + (1 - e) * c - Math.max(e - 1, 0) * 0.015 / 12 - fee
    peak = Math.max(peak, nav)
    dd = Math.min(dd, nav / peak - 1)
    last = e
    n++
  }
  return { cagr: nav ** (12 / n) - 1, maxDd: dd, months: n }
}

const mine = Object.fromEntries(Object.entries(exposure).map(([k, fn]) => [k, backtest(fn)]))
const main = JSON.parse(readFileSync(resolve(HERE, 'results.json'), 'utf8'))
const compare = Object.fromEntries(Object.entries(mine).map(([k, v]) => {
  const ref = main.rules[k].full
  const diff = Math.max(Math.abs(v.cagr - ref.cagr), Math.abs(v.maxDd - ref.maxDd))
  return [k, { check: v, main: { cagr: ref.cagr, maxDd: ref.maxDd }, maxAbsDiff: diff, ok: diff < 1e-9 }]
}))
writeFileSync(resolve(HERE, 'check.json'), JSON.stringify(compare, null, 1))
for (const [k, v] of Object.entries(compare)) {
  console.log(k.padEnd(5), `年化 ${(v.check.cagr * 100).toFixed(4)}%  回撤 ${(v.check.maxDd * 100).toFixed(2)}%  差 ${v.maxAbsDiff.toExponential(1)}  ${v.ok ? '一致' : '不一致'}`)
}
if (!Object.values(compare).every(v => v.ok)) process.exit(1)
