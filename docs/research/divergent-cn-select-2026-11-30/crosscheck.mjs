// L-076 第二实现（独立写，只按 SPEC.md 第一、二节）：重算 C1 / C2 主窗口的仓位、年化、波动、夏普、MDD、ΔS，
// 以及 G7（中证 500）ΔS，与 results.json 比对。用法：node crosscheck.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '../../..')
const CUT = '2023-10-31'
const RF = 0.015 / 252
const FEE = 0.002 / 252
const COST = 0.001

const inputs = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/research/etf-volume-2026-11-25/inputs.json'), 'utf8'))
function series(code) {
  const m = new Map()
  for (const [d, c] of inputs.targets[code].rows) if (!d.endsWith('-01-01') && d >= '2005-01-01') m.set(d, Number(c))
  return m
}
const P300 = series('H00300')
const P500 = series('H00905')
const cal = [...P300.keys()].sort()
const idx = new Map(cal.map((d, i) => [d, i]))

// 月末决策日
const monthEnd = new Map()
for (const d of cal) monthEnd.set(d.slice(0, 7), d)

// 信号
const lines = fs.readFileSync(path.join(HERE, 'signal-monthly.csv'), 'utf8').trim().split('\n')
const head = lines[0].split(',')
const rows = lines.slice(1).map((l) => Object.fromEntries(l.split(',').map((v, i) => [head[i], v])))
const sig = rows.filter((r) => r.ym >= '2007-06')

function zTargets() {
  const vals = sig.map((r) => (r.npr3 === '' ? NaN : Number(r.npr3)))
  const out = new Map()
  for (let i = 0; i < vals.length; i++) {
    if (Number.isNaN(vals[i])) continue
    const win = vals.slice(Math.max(0, i - 59), i + 1).filter((x) => !Number.isNaN(x))
    if (win.length < 24) continue
    const mean = win.reduce((a, b) => a + b, 0) / win.length
    const sd = Math.sqrt(win.reduce((a, b) => a + (b - mean) ** 2, 0) / (win.length - 1))
    const z = sd > 0 ? (vals[i] - mean) / sd : 0
    out.set(sig[i].decision_day, z >= 1 ? 1 : z <= -1 ? 0.5 : 0.75)
  }
  return out
}

function waveTargets() {
  const n = sig.map((r) => Number(r.e1_events))
  const out = new Map()
  let last = -1e9
  for (let i = 12; i < n.length; i++) {
    const base = n.slice(i - 12, i).reduce((a, b) => a + b, 0) / 12
    if (n[i] >= 2 * base && n[i] >= 10) last = i
    out.set(sig[i].decision_day, i - last < 6 ? 1 : 0.75)
  }
  return out
}

function run(targets, start, prices) {
  // 每日权重：决策日 d → 执行日 cal[i+1]，生效日 cal[i+2]
  const decs = [...targets.keys()].sort()
  const days = cal.filter((d) => d >= start && d <= CUT)
  const w = new Map()
  const cost = new Map()
  let prev = null
  for (const d of decs) {
    const i = idx.get(d)
    if (i + 2 >= cal.length) continue
    const v = targets.get(d)
    if (prev !== null) cost.set(cal[i + 1], (cost.get(cal[i + 1]) || 0) + COST * Math.abs(v - prev))
    for (let k = i + 2; k < cal.length; k++) w.set(cal[k], v)
    prev = v
  }
  const rS = []
  const wl = []
  for (let k = 0; k < days.length; k++) {
    const d = days[k]
    const r = prices.get(d) / prices.get(cal[idx.get(d) - 1]) - 1
    const ww = w.get(d)
    const c = k === 0 ? 0 : cost.get(d) || 0
    rS.push(ww * r + (1 - ww) * RF - ww * FEE - c)
    wl.push(ww)
  }
  const wbar = wl.reduce((a, b) => a + b, 0) / wl.length
  const rX = days.map((d) => {
    const r = prices.get(d) / prices.get(cal[idx.get(d) - 1]) - 1
    return wbar * r + (1 - wbar) * RF - wbar * FEE
  })
  const yrs = (Date.parse(days[days.length - 1]) - Date.parse(days[0])) / 86400000 / 365.25
  return { S: stats(rS, yrs), X: stats(rX, yrs), wbar, start: days[0] }
}

function stats(r, yrs) {
  const af = r.length / yrs
  let nav = 1
  let peak = 1
  let mdd = 0
  for (const x of r) {
    nav *= 1 + x
    peak = Math.max(peak, nav)
    mdd = Math.min(mdd, nav / peak - 1)
  }
  const ex = r.map((x) => x - RF)
  const m = ex.reduce((a, b) => a + b, 0) / ex.length
  const sd = Math.sqrt(ex.reduce((a, b) => a + (b - m) ** 2, 0) / (ex.length - 1))
  const rm = r.reduce((a, b) => a + b, 0) / r.length
  const vol = Math.sqrt(r.reduce((a, b) => a + (b - rm) ** 2, 0) / (r.length - 1)) * Math.sqrt(af)
  return { ann: nav ** (1 / yrs) - 1, vol, sharpe: (m / sd) * Math.sqrt(af), mdd }
}

const c1 = zTargets()
const c2 = waveTargets()
const first = [...c1.keys()].sort()[0]
const start = cal[idx.get(first) + 2]
const res = JSON.parse(fs.readFileSync(path.join(HERE, 'results.json'), 'utf8'))
const out = { start, fields: [], maxAbsDiff: 0, mismatches: 0 }
function cmp(name, a, b) {
  const diff = Math.abs(a - b)
  out.maxAbsDiff = Math.max(out.maxAbsDiff, diff)
  if (diff > 1e-9) out.mismatches++
  out.fields.push({ name, mine: a, main: b, diff })
}
for (const [nm, tg] of [['C1', c1], ['C2', c2]]) {
  const r = run(tg, start, P300)
  const m = res[nm]
  cmp(`${nm}.wbar`, r.wbar, m.wbar)
  for (const k of ['ann', 'vol', 'sharpe', 'mdd']) {
    cmp(`${nm}.S.${k}`, r.S[k], m.S[k])
    cmp(`${nm}.X.${k}`, r.X[k], m.X[k])
  }
  cmp(`${nm}.dSharpe`, r.S.sharpe - r.X.sharpe, m.dSharpe)
  const r5 = run(tg, start, P500)
  cmp(`${nm}.csi500.dSharpe`, r5.S.sharpe - r5.X.sharpe, m.csi500.dSharpe)
}
out.windowStartMatches = start === res.meta.window.start
fs.writeFileSync(path.join(HERE, 'crosscheck.json'), JSON.stringify(out, null, 1) + '\n')
console.log(`fields ${out.fields.length}, mismatches ${out.mismatches}, maxAbsDiff ${out.maxAbsDiff.toExponential(2)}, start ${start} (${out.windowStartMatches ? 'same' : 'DIFFERENT'})`)
