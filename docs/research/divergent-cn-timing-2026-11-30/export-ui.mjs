// L-075 页面数据：results.json → src/features/strategy-lab/data/divergent-cn-timing.json
// 用法（仓库根目录）：node docs/research/divergent-cn-timing-2026-11-30/export-ui.mjs
import fs from 'node:fs'
import path from 'node:path'

const HERE = path.dirname(new URL(import.meta.url).pathname)
const ROOT = path.resolve(HERE, '../../..')
const r = JSON.parse(fs.readFileSync(path.join(HERE, 'results.json'), 'utf8'))
const chk = JSON.parse(fs.readFileSync(path.join(HERE, 'check-results.json'), 'utf8'))
const rd = (x, d = 4) => (x == null ? null : +x.toFixed(d))

const row = (id, name, s, extra = {}) => ({
  id, name, w: rd(s.w, 3), ann: rd(s.C.ann), sharpe: rd(s.C.sharpe), mdd: rd(s.C.mdd), mddBavg: rd(s.Bavg.mdd), sigmaRatio: rd(s.sigmaRatio), ...extra,
})
const confirm = ['C1', 'C2'].map((k) => {
  const x = r.confirm[k]
  return {
    ...row(k, x.name, x.summary, { lossRatio: rd(x.lossRatio), p: rd(x.placebo.p, 3), holm: rd(x.placebo.holm, 3) }),
    sharpeB100: rd(x.summary.B100.sharpe), mddGain: rd(x.summary.mddGainVsBavg, 2),
    halves: x.halves.map((h) => ({ sharpeC: rd(h.sharpeC), sharpeB100: rd(h.sharpeB100), ok: h.ok })),
    cost03: rd(x.cost03.sharpe), nBreadth: x.nBreadth, gates: x.gates, verdict: x.verdict, betterThanR1: x.betterThanR1,
  }
})
const refs = Object.entries(r.refs).map(([k, x]) => row(k, x.name, x.summary, { lossRatio: rd(x.lossRatio) }))
const explore = Object.entries(r.explore).map(([k, x]) => row(k, x.name, x.summary, {
  lossRatio: rd(x.lossRatio), p: rd(x.placeboP, 3), halves: x.halves.map((h) => rd(h.sharpeDiff)), never: x.summary.cutDays === 0,
}))
const big4 = Object.fromEntries(['C1', 'R1', 'R2'].map((k) => [k, Object.fromEntries(Object.entries(k === 'C1' ? r.confirm.C1.big4 : r.refs[k].big4).map(([e, v]) => [e, { C: rd(v.C), Bavg: rd(v.Bavg), B100: rd(v.B100) }]))]))
const ev10 = r.eventTable.find((e) => e.threshold === 0.1)
const out = {
  study: 'L-075',
  prereg: r.prereg_commit,
  window: r.confirm.C1.summary.window,
  b100: { ann: rd(r.confirm.C1.summary.B100.ann), sharpe: rd(r.confirm.C1.summary.B100.sharpe), mdd: rd(r.confirm.C1.summary.B100.mdd) },
  confirm, refs, explore, big4,
  rebound: { n: ev10.n, mean60: rd(ev10.mean[60]), mean120: rd(ev10.mean[120]), neg60: ev10.hitNeg[60], uncond60: rd(r.uncond[60]), uncond120: rd(r.uncond[120]) },
  report: {
    window: r.report.window,
    C1prime: rd(r.report.C1prime.C.sharpe), C2prime: rd(r.report.C2prime.C.sharpe), B100: rd(r.report.C1prime.B100.sharpe), R2: rd(r.report.R2.C.sharpe),
  },
  heatEpisodes: r.heatEpisodes.length,
  check: { items: chk.items, maxRelDiff: chk.maxRelDiff },
}
const dest = path.join(ROOT, 'src/features/strategy-lab/data/divergent-cn-timing.json')
fs.writeFileSync(dest, JSON.stringify(out, null, 1) + '\n')
console.log('wrote', path.relative(ROOT, dest))
