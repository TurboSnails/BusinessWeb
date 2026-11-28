#!/usr/bin/env node
// L-058 → src/features/strategy-lab/data/hk-short-south.json（只导出页面展示用的汇总数字）
// 用法：node docs/research/hk-short-south-2026-11-28/export-ui.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const here = p => fileURLToPath(new URL(p, import.meta.url))
const res = JSON.parse(readFileSync(here('./results.json'), 'utf8'))
const r = (x, d = 4) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d)
const V = res.verdict
const S = res.summaries

// 一个窗口 → 页面用的度量（比例为小数；mddDiffPp 为百分点，正 = C1 比 Bavg 浅）
const ev = (name, key) => {
  const s = S[name][key]
  return {
    window: res.windows[key].slice(0, 2), wbar: r(s.w_bar), pReduced: r(s.p_reduced), jensen: r(s.jensen), sigmaRatio: r(s.sigma_ratio),
    mddDiffPp: r((s.mdd_C - s.mdd_Bavg) * 100, 2),
    C: { vol: r(s.vol_C), mdd: r(s.mdd_C), sharpe: r(s.sharpe_C), ann: r(s.ann_ret_C) },
    Bavg: { vol: r(s.vol_Bavg), mdd: r(s.mdd_Bavg), sharpe: r(s.sharpe_Bavg), ann: r(s.ann_ret_Bavg) },
    B100: { vol: r(s.vol_B100), mdd: r(s.mdd_B100), sharpe: r(s.sharpe_B100), ann: r(s.ann_ret_B100) },
  }
}

const out = {
  verdict: V.tier,
  pageStatus: '不通过',
  gates: V.G,
  G3: { p: r(V.G3_p, 3), K: V.G3_K },
  G5: { delay: r(S.delay1w.main.sigma_ratio), d4med: r(S.D4MED.main.sigma_ratio) },
  main: ev('C1', 'main'),
  H1: ev('C1', 'H1'),
  H2: ev('C1', 'H2'),
  holdout: ev('C1', 'holdout'),
  episodes: V.drawdown_episodes.map(e => ({ label: `${e.peak} 至 ${e.trough}`, open: e.open_at_window_end, B100: r(e.B100), C: r(e.C1), Bavg: r(e.Bavg), deltaPp: r(e.delta * 100, 2) })),
  Lrel: r(V.L_rel, 3), LvsB100: r(V.L_vs_B100_report_only, 3),
  concentration: { share: r(V.concentration_share, 3), leaveMaxOut: r(V.leave_max_out_L_rel, 3), year: V.max_delta_episode_year, triggered: V.downgrade_concentration },
  V1: { ratios: Object.fromEntries(Object.entries(V.V1).map(([k, v]) => [k, r(v.sigma_ratio)])), bad: V.V1_bad_count, triggered: V.downgrade_V1 },
  holdoutVeto: V.holdout_veto,
  mechanism: {
    corrMain: r(res.mechanism.corr_D4VW_vs_4w_tracker_return.main.corr, 3),
    corrHoldout: r(res.mechanism.corr_D4VW_vs_4w_tracker_return.holdout.corr, 3),
    upMain: res.mechanism.trigger_episodes_up_4w_before.main,
    top20Main: r(res.mechanism.top20_proxy_contribution.main.median_share_of_D4VW_from_top20, 3),
  },
  explore: Object.fromEntries([['E1', 'E1_main'], ['E2_q80', 'main'], ['E2_q95', 'main'], ['E2b', 'main'], ['E5', 'main'], ['E6', 'main']]
    .map(([n, k]) => [n, { sigmaRatio: r(S[n][k].sigma_ratio), jensen: r(S[n][k].jensen), mddDiffPp: r((S[n][k].mdd_C - S[n][k].mdd_Bavg) * 100, 2) }])),
  episodesCount: res.reports.episodes.C1,
  crosscheck: { fields: 1708, diffs: 0 },
  cooldownUntil: '2027-02-26',
}
writeFileSync(here('../../../src/features/strategy-lab/data/hk-short-south.json'), `${JSON.stringify(out, null, 2)}\n`)
console.log('ok')
