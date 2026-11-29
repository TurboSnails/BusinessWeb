#!/usr/bin/env node
// L-076 → src/features/strategy-lab/data/divergent-cn-select.json（只导出页面展示用的汇总数字）
// 用法：node docs/research/divergent-cn-select-2026-11-30/export-ui.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const here = p => fileURLToPath(new URL(p, import.meta.url))
const res = JSON.parse(readFileSync(here('./results.json'), 'utf8'))
const cc = JSON.parse(readFileSync(here('./crosscheck.json'), 'utf8'))
const f = x => (x == null ? null : Math.round(x * 1e6) / 1e6)
const r3 = x => (x == null ? null : Math.round(x * 1000) / 1000)
const m = s => ({ ann: f(s.ann), vol: f(s.vol), sharpe: r3(s.sharpe), mdd: f(s.mdd) })

const cand = (id, name, rule) => {
  const c = res[id]
  return {
    id, name, rule,
    level: c.verdict.level,
    gates: c.verdict.gates,
    wbar: f(c.wbar),
    S: m(c.S), X: m(c.X), hold: m(c.Hold),
    mddPeak: c.S.mddPeak, mddTrough: c.S.mddTrough,
    dSharpe: r3(c.dSharpe), dMddPp: Math.round(c.dMddPp * 100) / 100, L: r3(c.L),
    halves: { H1: r3(c.halves.H1), H2: r3(c.halves.H2) },
    placeboP: r3(c.placebo.p), holmP: r3(c.holmP), cost2x: r3(c.cost2x), ex2015: r3(c.ex2015), csi500: r3(c.csi500.dSharpe),
    tierIndexReturn: Object.fromEntries(Object.entries(c.tierIndexReturn).map(([k, v]) => [k, { periods: v.periods, mean: f(v.mean) }])),
  }
}

const E = res.explore
const lv = E.lowvol
const sh = (nm, w) => r3(lv[nm][w].sharpe)
const out = {
  study: 'L-076',
  specCommit: '9d59c25b',
  window: res.meta.window,
  crosscheck: { fields: cc.fields.length, mismatches: cc.mismatches, maxAbsDiff: cc.maxAbsDiff },
  candidates: [
    cand('C1', 'C1 全市场董监高净买入广度', '过去 3 个月公开市场净买入公司数与净卖出公司数之差的比例，对自身 60 个月标准化；z ≥ +1 满仓、≤ −1 半仓、其余 75%'),
    cand('C2', 'C2 高管聚集买入浪潮', '当月高管聚集买入事件数 ≥ 过去 12 个月月均的 2 倍且 ≥ 10 个，之后 6 个月满仓，其余 75%'),
  ],
  waves: res.C2.waves,
  lowvol: ['hold300', 'holdLowvol', 'mix5050', 'E1_styleMom', 'E2_trend', 'E3_erp'].map(nm => ({
    id: nm, W1: sh(nm, 'W1'), backfill: sh(nm, 'backfill'), recent: sh(nm, 'recent'),
  })),
  e4: { divide: m(E.E4.E4_divide), eq3: m(E.E4.eq3), hold300: m(E.E4.hold300) },
  e5: { always: m(E.E5.basketAlways), trendLowvol: m(E.E5.E5a_trendElseLowvol), trendCash: m(E.E5.E5b_trendElseCash), hold300: m(E.E5.hold300) },
  e6: { topTrend: m(E.E6.E6_topTrend.W1), topNoTrend: m(E.E6.E6_topNoTrend.W1), ew10: m(E.E6.ew10.W1), hold300: m(E.E6.hold300.W1) },
  e8: { cells: E.E8_gridC1.rows.length, positive: E.E8_gridC1.rows.filter(x => x.dSharpe > 0).length, median: r3(E.E8_gridC1.median), best: r3(Math.max(...E.E8_gridC1.rows.map(x => x.dSharpe))) },
  e9: { cells: E.E9_gridC2.rows.length, positive: E.E9_gridC2.rows.filter(x => x.dSharpe > 0).length, median: r3(E.E9_gridC2.median), best: r3(Math.max(...E.E9_gridC2.rows.map(x => x.dSharpe))) },
}
const dst = fileURLToPath(new URL('../../../src/features/strategy-lab/data/divergent-cn-select.json', import.meta.url))
writeFileSync(dst, JSON.stringify(out, null, 2) + '\n')
console.log('wrote', dst)
