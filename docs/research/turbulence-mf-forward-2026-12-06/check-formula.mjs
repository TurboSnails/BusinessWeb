#!/usr/bin/env node
// L-138 核对的 JavaScript 一侧：从标准输入读 check_formula.py 送来的历史数据（AQR 序列只在内存里传，不写盘），
// 用前推库 scripts/lib/turbulence-mf-forward.mjs 重算湍流、信号、组合净值与滚动判定，结果写到标准输出。
import {
  buildRecord, judge, runPortfolio, targets, turbFlags, turbulence,
} from '../../../scripts/lib/turbulence-mf-forward.mjs'

const chunks = []
for await (const c of process.stdin) chunks.push(c)
const input = JSON.parse(Buffer.concat(chunks).toString('utf8'))
const out = {}

// 1) KF 11 板块湍流（L-132 原口径）
const kfD = turbulence(input.kf.rows)
const kfF = turbFlags(kfD)
out.kf = { d: Object.fromEntries(kfD), flags: Object.fromEntries([...kfF].map(([m, f]) => [m, f.on])) }

// 1b) 9 只板块 ETF 湍流（前推口径，1999-01 起的月收益由 Python 从月末复权收盘算好送来）
const etfD = turbulence(input.etfRows)
const etfF = turbFlags(etfD)
out.etf = { d: Object.fromEntries(etfD), flags: Object.fromEntries([...etfF].map(([m, f]) => [m, f.on])) }

// 2) X4 / B / C2 组合（KF 大盘、AQR 模拟管理期货、KF 现金，1987-01 至 2026-05）
const P = input.portfolio
const stepsFor = (ms, id) => ms.map(t => {
  const on = kfF.get(P.prev[t]).on
  return { weights: targets(P.w[t], on)[id], sleeve: { eq: P.eq[t], mf: P.mf[t], cash: P.cash[t] } }
})
out.portfolio = {}
for (const id of ['X4', 'B', 'C2']) out.portfolio[id] = runPortfolio(stepsFor(P.months, id))

// 3) 滚动 36 / 60 个月判定（每个窗口从首月重算，首月换手 0）
out.rolling = {}
for (const n of [36, 60]) {
  const tally = { confirmed: 0, uncertain: 0, rejected: 0 }
  const verdicts = {}
  for (let i = 0; i + n <= P.months.length; i += 1) {
    const ms = P.months.slice(i, i + n)
    const nets = Object.fromEntries(['X4', 'B', 'C2'].map(id => [id, runPortfolio(stepsFor(ms, id))]))
    const rows = ms.map((t, k) => {
      const on = kfF.get(P.prev[t]).on
      return {
        t, w: P.w[t], turbulent: on ? 1 : 0, weights: targets(P.w[t], on),
        sleeve: { eq: P.eq[t], mf: P.mf[t], cash: P.cash[t] },
        net: { X4: nets.X4[k], B: nets.B[k], C2: nets.C2[k], H: P.eq[t] },
      }
    })
    const v = judge(rows).verdict
    tally[v] += 1
    verdicts[ms[0]] = v
  }
  out.rolling[n] = { tally, verdicts }
}

// 4) 实盘口径：用前推记录函数在历史上回放（板块 ETF 湍流、SPY / DBMF+KMLM / BIL、档位当作正式定档）
const closes = Object.fromEntries(Object.entries(input.etf.series).map(([k, rows]) => [k, new Map(rows)]))
const rec = buildRecord({ previous: null, closes, liveRows: input.etf.liveRows, generatedAt: input.etf.generatedAt, startReading: input.etf.startReading })
out.live = {
  readings: rec.readings.map(r => ({ m: r.m, d: r.d, threshold: r.threshold, turbulent: r.turbulent, w: r.w })),
  months: rec.months.map(r => ({ t: r.t, net: r.net, turbulent: r.turbulent })),
  summary: rec.summary,
}
process.stdout.write(JSON.stringify(out))
