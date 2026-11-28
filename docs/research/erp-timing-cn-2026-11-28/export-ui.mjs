#!/usr/bin/env node
// L-057 → src/features/strategy-lab/data/erp-timing-cn.json（只导出页面展示用的汇总数字）
// 用法：node docs/research/erp-timing-cn-2026-11-28/export-ui.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const here = p => fileURLToPath(new URL(p, import.meta.url))
const res = JSON.parse(readFileSync(here('./results.json'), 'utf8'))
const r = (x, d = 4) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d)

// 一个评估窗口 → 页面用的度量（比例为小数，mddDiffPp 为百分点，正 = C 更浅）
const ev = e => ({
  window: e.window, wbar: r(e.wbar), jensen: r(e.jensen), sigmaRatio: r(e.sigma_ratio), mddDiffPp: r(e.mdd_diff_pp, 2),
  C: { sigma: r(e.C.sigma), mdd: r(e.C.mdd), sharpe: r(e.C.sharpe) },
  Bc: { sigma: r(e.Bc.sigma), mdd: r(e.Bc.mdd), sharpe: r(e.Bc.sharpe) },
})

const g6 = res.G6
const top = g6.top_episode
const lbl = s => s.replace('~', ' 至 ')
const out = {
  verdict: res.verdict,
  gates: res.gates,
  downgrades: {
    V1: res.downgrades.some(d => d.startsWith('V1')),
    V2prime: res.downgrades.some(d => d.startsWith('V2')),
    V3: res.downgrades.some(d => d.startsWith('V3')),
    singleEvent: res.downgrades.some(d => d.startsWith('单一事件')),
  },
  main: ev(res.C1.main),
  H1: ev(res.C1.H1),
  H2: ev(res.C1.H2),
  tiers: { months: res.C1.decision_months_main, ...res.C1.tier_months_main, switches: res.C1.switches_main, entries: res.C1.expensive_entries_main },
  G5: { p: r(res.G5.p, 3), K: res.G5.K, median: r(res.G5.ratio_median) },
  G6: {
    L: r(g6.L), L2015Merged: r(g6.L_2015_merged), LWithoutTop: r(g6.L_without_top), topShare: r(g6.top_share, 3), top: lbl(top),
    episodes: g6.episodes.map(e => ({ label: `${e.peak} 至 ${e.trough}`, C: r(e.C), Bc: r(e.Bc), deltaPp: r(e.delta * 100, 2) })),
    truncated: { label: '2021-02-10 至 2023-10-31', C: r(g6.truncated_2021.C), Bc: r(g6.truncated_2021.Bc) },
  },
  vetoes: {
    V1: r(res.vetoes.V1.sigma_ratio), V1window: res.vetoes.V1.window, V2prime: r(res.vetoes.V2prime.sigma_ratio),
    V3: Object.fromEntries(Object.entries(res.vetoes.V3).map(([k, v]) => [k, r(v.sigma_ratio)])), V3over: res.vetoes.V3_count_over_1,
  },
  E1: { sigmaRatio: r(res.E1.sigma_ratio), mddDiffPp: r(res.E1.mdd_diff_pp, 2), noIncrement: res.E1.rule_7_4_triggered },
  explore: {
    E2prime: { sigmaRatio: r(res.E2prime.sigma_ratio), jensen: r(res.E2prime.jensen), mddDiffPp: r(res.E2prime.mdd_diff_pp, 2) },
    E3reduced: res.E3.reduced_months_in_main_decisions,
    E4: { sigmaRatio: r(res.E4.sigma_ratio), mddDiffPp: r(res.E4.mdd_diff_pp, 2), wbar: r(res.E4.wbar) },
    E5: { sigmaRatio: r(res.E5.sigma_ratio), mddDiffPp: r(res.E5.mdd_diff_pp, 2) },
    E6: { sigmaRatio: r(res.E6.sigma_ratio), mddDiffPp: r(res.E6.mdd_diff_pp, 2) },
    E7: { k: r(res.E7.k, 3), mdd: r(res.E7.mdd) },
  },
  holdout: { sigmaRatio: r(res.holdout_2023_11_2026_11.sigma_ratio), mddDiffPp: r(res.holdout_2023_11_2026_11.mdd_diff_pp, 2) },
  // 以下来自 PREREG（冻结前模拟），不是本次计算
  prereg: { forwardC: 0.99, forwardPower: { x15: '60%–66%', x13: '41%–54%' }, forwardStart: '2026-12-31', forwardDeadline: '2036-11' },
  crosscheck: { fields: 535, diffs: 0 },
}
writeFileSync(here('../../../src/features/strategy-lab/data/erp-timing-cn.json'), `${JSON.stringify(out, null, 2)}\n`)
console.log('ok')
