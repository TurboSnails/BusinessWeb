#!/usr/bin/env node
// L-141 核对的 JavaScript 一侧：从标准输入读 check_formula.py 送来的历史数据（AQR 序列只在内存里传，不写盘），
// 用前推库 scripts/lib/l077k2-forward.mjs 重算板块入选、板块部分净收益、K2 / K1 / B 逐月净值与滚动判定，结果写到标准输出。
import {
  SECTORS, addMonth, buildRecord, judge, runPortfolio, selectAt, sleeveStep, targets,
} from '../../../scripts/lib/l077k2-forward.mjs'

const chunks = []
for await (const c of process.stdin) chunks.push(c)
const input = JSON.parse(Buffer.concat(chunks).toString('utf8'))
const out = {}

// 1) 板块入选（9 只 ETF 月末复权收盘 → 12−1 动量前 3）与板块部分净收益（连续记账，首月换手 0）
const px = input.px // { XLB: { 'YYYY-MM': 价格 }, … }
const price = (s, m) => px[s]?.[m] ?? null
out.select = {}
for (const m of input.signalMonths) {
  const sel = selectAt(price, m)
  out.select[m] = { picks: sel.picks, mom: SECTORS.map(s => sel.mom[s]) }
}
const ret = (s, t) => px[s][t] / px[s][addMonth(t, -1)] - 1
out.sleeve = {}
let d = null
for (const t of input.holdMonths) {
  const r = Object.fromEntries(SECTORS.map(s => [s, ret(s, t)]))
  const step = sleeveStep(out.select[addMonth(t, -1)].picks, r, d)
  out.sleeve[t] = { net: step.net, gross: step.gross, turnover: step.turnover }
  d = step.drift
}

// 2) 组合：每套输入给 w、eq、mf、cash 逐月序列；sec 用第 1 步的板块部分（kind = 'etf'）或 Python 送来的 KF S1（kind = 'kf'）
function nets(set, ms) {
  const secOf = t => (set.sec ? set.sec[t] : out.sleeve[t].net)
  const steps = id => ms.map(t => ({
    weights: targets(set.w[t])[id],
    sleeve: { sec: secOf(t), eq: set.eq[t], mf: set.mf[t], cash: set.cash[t] },
  }))
  const o = Object.fromEntries(['K2', 'K1', 'B'].map(id => [id, runPortfolio(steps(id))]))
  o.H = ms.map(t => set.eq[t])
  return o
}
out.portfolio = {}
out.rolling = {}
for (const [tag, set] of Object.entries(input.sets)) {
  out.portfolio[tag] = nets(set, set.months)
  out.rolling[tag] = {}
  for (const n of [36, 60]) {
    const verdicts = {}
    for (let i = 0; i + n <= set.months.length; i += 1) {
      const ms = set.months.slice(i, i + n)
      const o = nets(set, ms)
      const rows = ms.map((t, k) => ({ t, sleeve: { cash: set.cash[t] }, net: { K2: o.K2[k], K1: o.K1[k], B: o.B[k], H: o.H[k] } }))
      verdicts[ms[0]] = judge(rows).verdict
    }
    out.rolling[tag][n] = verdicts
  }
}

// 3) 前推记录函数在历史上的回放（2020-12 起点；档位当作正式定档）
const closes = Object.fromEntries(Object.entries(input.live.series).map(([k, rows]) => [k, new Map(rows)]))
const rec = buildRecord({ previous: null, closes, liveRows: input.live.liveRows, generatedAt: input.live.generatedAt, startReading: input.live.startReading })
out.live = {
  readings: rec.readings.map(r => ({ m: r.m, picks: r.picks, w: r.w })),
  months: rec.months.map(r => ({ t: r.t, net: r.net, sec: r.sleeve.sec })),
  summary: rec.summary,
}
process.stdout.write(JSON.stringify(out))
