// L-118 第二实现（Node）：不读 run.py，直接调用生产计分 scoresAt 与生产 performance。
// C1 的写法：信号月 t 上，超过最长沿用期的指标整条序列换成空数组（生产代码随即视为缺值）。
// 数据中断：指标 i 只保留可得日 ≤ 起始月月末的行。输出 replication.json，供 run.py 结果逐项比对。
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../../..', import.meta.url))
const imp = p => import(resolve(ROOT, p))
const { scoresAt } = await imp('scripts/lib/market-radar/indicators.mjs')
const { classifyHeat, heatScoreFromScores } = await imp('scripts/lib/combined-strategy/heat.mjs')
const { baseTier, TIERS } = await imp('scripts/lib/macro-posture/model.mjs')
const { performance } = await imp('scripts/lib/macro-posture/backtest.mjs')
const { ageDays, monthEnd } = await imp('scripts/lib/macro-posture/panel.mjs')

const INP = JSON.parse(readFileSync(new URL('./inputs/radar-inputs.json', import.meta.url)))
const IDS = Object.keys(INP.indicators)
const HEAT_IDS = new Set(['pe', 'erp', 'equityShare', 'cashShare', 'finraDebtYoy'])
const series = Object.fromEntries(IDS.map(id => [id, INP.indicators[id].rows.map(([o, a, v, b]) => ({
  observedOn: o, availableOn: a, value: v, ...(b === null ? {} : { below: b }),
}))]))
const LIMIT = Object.fromEntries(IDS.map(id => [id, INP.indicators[id].staleDays]))
const months = INP.signals.map(s => s.d)
const dates = months.map(d => monthEnd(d + '-01'))
const share = Object.fromEntries(TIERS.map(t => [t.id, t.equityShare]))
const addMonths = (d, k) => monthEnd(d + '-01', k).slice(0, 7)

const lastPoint = (rows, date) => {
  let last = null
  for (const r of rows) if (r.availableOn <= date) last = r
  return last
}
function evalAt(ser, date, dropStale) {
  const use = dropStale ? Object.fromEntries(IDS.map(id => {
    const p = lastPoint(ser[id], date)
    return [id, p && ageDays(date, p.observedOn) > LIMIT[id] ? [] : ser[id]]
  })) : ser
  const s = scoresAt(use, date)
  const by = Object.fromEntries(s.dimensions.map(r => [r.id, r.score]))
  return { score: s.score, tier: baseTier(s.score), heat: classifyHeat(heatScoreFromScores(by.valuation, by.crowding)) }
}

// 3.1 实际数据重放
const B = dates.map(d => evalAt(series, d, false))
const C = dates.map(d => evalAt(series, d, true))
const prodOk = B.every((x, k) => x.tier === INP.signals[k].radar && x.heat === INP.signals[k].heat)
function bt(tiers, { lag = 2, start = '1973-03', end = '9999-12', cost = 0 } = {}) {
  const rows = []
  let prev = null
  tiers.forEach((tier, k) => {
    const d = addMonths(months[k], lag)
    const r = INP.returns[d]
    if (!r || d < start || d > end || r[1] == null || tier == null) return
    const w = share[tier]
    const c = prev == null ? 0 : cost * Math.abs(w - prev)
    prev = w
    rows.push({ d, equity: w, cash: r[1], portfolio: w * r[0] + (1 - w) * r[1] - c })
  })
  return performance(rows)
}
const tb = B.map(x => x.tier), tc = C.map(x => x.tier)
const perf = Object.fromEntries(Object.entries({
  main: {}, half1: { end: '1999-12' }, half2: { start: '2000-01' }, since2015: { start: '2015-01' },
  lag3: { lag: 3 }, cost2x: { cost: 0.002 },
}).map(([k, o]) => [k, { B: bt(tb, o), C1: bt(tc, o) }]))
const n = months.length
const replay = {
  tierAgreement: B.filter((x, k) => x.tier === C[k].tier).length / n,
  heatAgreement: B.filter((x, k) => x.heat === C[k].heat).length / n,
  monthsWithAnyDrop: dates.filter(d => IDS.some(id => {
    const p = lastPoint(series[id], d)
    return p && ageDays(d, p.observedOn) > LIMIT[id] && Number.isFinite(p.value)
  })).length,
  perf,
}

// 3.2 数据中断模拟（12 个月）
const lastStart = months.indexOf('2025-10')
const cnt = { heat: 0, tier: 0, hb: 0, hc: 0, gb: 0, gc: 0 }
const perInd = {}
for (const id of IDS) {
  const pi = perInd[id] = { cells: 0, gb: 0, gc: 0 }
  for (let si = 0; si <= lastStart; si += 1) {
    const cap = dates[si]
    const frozenRows = series[id].filter(r => r.availableOn <= cap)
    const p = frozenRows.at(-1)
    if (!p) continue
    const frozen = { ...series, [id]: frozenRows }
    const dropped = { ...series, [id]: [] }
    for (let ti = si + 1; ti <= si + 12 && ti < n; ti += 1) {
      const date = dates[ti]
      if (ageDays(date, p.observedOn) <= LIMIT[id]) continue
      const b = evalAt(frozen, date, false)
      const c = evalAt(dropped, date, false)
      const t = B[ti]
      cnt.tier += 1; pi.cells += 1
      if (b.tier !== t.tier) { cnt.gb += 1; pi.gb += 1 }
      if (c.tier !== t.tier) { cnt.gc += 1; pi.gc += 1 }
      if (HEAT_IDS.has(id)) {
        cnt.heat += 1
        if (b.heat !== t.heat) cnt.hb += 1
        if (c.heat !== t.heat) cnt.hc += 1
      }
    }
  }
}
const outage = {
  cellsTier: cnt.tier, cellsHeat: cnt.heat,
  H_B: cnt.hb / cnt.heat, H_C1: cnt.hc / cnt.heat, G_B: cnt.gb / cnt.tier, G_C1: cnt.gc / cnt.tier,
  perIndicator: Object.fromEntries(Object.entries(perInd).map(([id, v]) => [id, { cells: v.cells, G_B: v.cells ? v.gb / v.cells : null, G_C1: v.cells ? v.gc / v.cells : null }])),
}
const out = { prodSignalsReproduced: prodOk, replay, outage }
writeFileSync(new URL('./replication.json', import.meta.url), JSON.stringify(out, null, 1))
console.log(JSON.stringify({ prodOk, tierAgreement: replay.tierAgreement, heatAgreement: replay.heatAgreement, monthsWithAnyDrop: replay.monthsWithAnyDrop, main: perf.main, outage: { ...outage, perIndicator: undefined } }, null, 1))
