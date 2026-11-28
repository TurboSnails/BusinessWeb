#!/usr/bin/env node
// L-053 → src/features/strategy-lab/data/lowvol-core-cn.json（只导出页面展示用的汇总数字）
// 用法：node docs/research/lowvol-core-cn-2026-11-28/export-ui.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const here = (p) => fileURLToPath(new URL(p, import.meta.url))
const res = JSON.parse(readFileSync(here('./results.json'), 'utf8'))
const r = (x, d = 4) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d)

const cand = (c) => {
  const w = res.W1[c], a = res.halves.W1a[c], b = res.halves.W1b[c], v = res.verdict[c]
  return {
    volRatio: r(w.volRatio), halves: [r(a.volRatio), r(b.volRatio)],
    mdd: { S: r(w.mdd.S, 2), B: r(w.mdd.B, 2), Bstar: r(w.mdd.Bstar, 2), Bbeta: r(w.mdd.Bbeta, 2) },
    sharpe: { S: r(w.sharpe.S, 3), B: r(w.sharpe.B, 3) }, ann: { S: r(w.ann.S, 2), B: r(w.ann.B, 2) },
    L: r(w.L), Lbeta: r(w.Lbeta), Lstar: r(w.Lstar), br: r(w.br), brDimson: r(w.dimson.br), beta: r(w.beta, 3),
    placeboP: r(w.placebo.p, 3), holmP: r(v.holmP, 3),
    deltaShare: r(w.deltaShare, 3), deltaMaxSegment: w.deltaMaxSegment,
    without2021: { Lbeta: r(v.downgrades.D2.LbetaWithout), br: r(v.downgrades.D2.brWithout) },
    gates: v.gates, downgrades: { D2: v.downgrades.D2.triggered, D3: v.downgrades.D3.triggered, D4: v.downgrades.D4.triggered },
    contrast: { H00906: r(v.downgrades.D4.H00906), H00985: r(v.downgrades.D4.H00985) },
    level: v.level, flag: v.noExtraDrawdownFlag,
    segments: w.segments.map((s) => ({ label: `${s.peak} 至 ${s.end}`, S: r(s.S), B: r(s.B), Bbeta: r(s.Bbeta) })),
  }
}
const out = {
  window: [res.calendar.W1.from, res.calendar.W1.to], days: res.calendar.W1.days,
  C1: cand('C1'), C2: cand('C2'),
  rho: r(res.diversificationBaseline.rho), baseline: r(res.diversificationBaseline.baseline),
  drift: r(res.drift.drift, 3),
  E1: { C1: r(res.explore.E1.C1.volRatio), C2: r(res.explore.E1.C2.volRatio) },
  bank: { slope: r(res.explore.E3.H00951.slope, 3), t: r(res.explore.E3.H00951.tNW, 2), r2: r(res.explore.E3.H00951.r2, 3) },
  // 以下为处理决定与预注册常量，不是本次计算
  disposition: { status: '不通过', date: '2026-11-28', forwardRecord: false, readW2: false, cooldownUntil: '2027-02-26' },
  crosscheck: { fields: 941, diffs: 0, stochastic: 172 },
}
writeFileSync(here('../../../src/features/strategy-lab/data/lowvol-core-cn.json'), `${JSON.stringify(out, null, 2)}\n`)
console.log('ok')
