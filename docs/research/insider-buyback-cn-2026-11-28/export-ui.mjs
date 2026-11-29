#!/usr/bin/env node
// L-054 → src/features/strategy-lab/data/insider-buyback-cn.json（只导出页面展示用的汇总数字）
// 用法：node docs/research/insider-buyback-cn-2026-11-28/export-ui.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const here = p => fileURLToPath(new URL(p, import.meta.url))
const res = JSON.parse(readFileSync(here('./results.json'), 'utf8'))
// 小数（0.0123 = 1.23%）保留 6 位；t、p、相关系数保留 4 位
const f = x => (x == null ? null : Math.round(x * 1e6) / 1e6)
const r = (x, d = 4) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d)
const pf = p => ({ ann: f(p.ann), mdd: f(p.mdd), peak: p.peak ?? null, trough: p.trough ?? null })

const cand = (X, extra) => {
  const c = res[X]
  const rep = res.report[X]
  const mk = res.report.R10[X].markets
  return {
    ...extra,
    events: {
      csvTotal: c.events.csv_total, inWindow: c.events.in_window, outOfUniverse: c.events.out_of_universe,
      abandoned: c.events.abandoned, used: c.events.used, usedExplore: c.events.used_explore, usedValidate: c.events.used_validate,
    },
    ct: {
      all: { mean: f(c.ct.all.mean), t: r(c.ct.all.t, 2), months: c.ct.all.months },
      explore: { mean: f(c.ct.explore.mean), t: r(c.ct.explore.t, 2), months: c.ct.explore.months },
      validate: { mean: f(c.ct.validate.mean), t: r(c.ct.validate.t, 2), p: r(c.ct.validate.p), months: c.ct.validate.months },
      firstHalf: f(c.ct.first_half_mean), secondHalf: f(c.ct.second_half_mean),
      ex2015H2: c.ct.ex2015H2_mean == null ? null : f(c.ct.ex2015H2_mean),
    },
    holmP: r(c.holm_p_validate),
    portfolio: {
      M: pf(c.portfolio.M), S20: pf(c.portfolio.S20), S20val: pf(c.portfolio.S20_val),
      S20ex2015H2: c.portfolio.S20_ex2015H2 ? pf(c.portfolio.S20_ex2015H2) : null,
      slip2xAnn: f(c.portfolio.S20_slip2x.ann),
      noCostAnn: f(rep.S20_no_cost.ann),
      poolEqualWeight: pf(mk.pool_equal_weight),
      H00985: pf(mk.H00985_official_total_return),
    },
    abandonRatio: f(c.abandon_ratio),
    gates: c.gates,
    verdict: c.verdict,
    extra: {
      meanEventsValidate: r(rep.ct_extra.mean_events_in_hold.validate, 1),
      medianEventsValidate: r(rep.ct_extra.median_events_in_hold_validate, 0),
      ctStdValidate: f(rep.ct_extra.ct_monthly_std.validate),
      turnoverPerYear: r(rep.portfolio_extra.S20.turnover_one_way_per_year, 2),
      costPerYear: f(rep.portfolio_extra.S20.cost_per_year),
      outOfUniverseShare: f(c.events.out_of_universe / c.events.in_window),
    },
  }
}

const out = {
  id: 'L-054',
  date: '2026-11-29',
  cooldownUntil: '2027-02-27', // 结论日 2026-11-29 起 90 天（PREREG 8.3）
  forwardRecord: false,
  sanity: {
    top300VsH00300Corr: r(res.sanity.top300_vs_H00300_corr),
    mVsH00985Corr: r(res.sanity.M_vs_H00985_corr),
    mMinusH00985Ann: f(res.sanity.M_minus_H00985_ann),
  },
  // 第九节（事先粗估）：真实效应每月 0.5% 时 G1 + G2 的联合通过率；验证集 Holm 下的最小可识别月超额
  power: { E1: { passAtHalfPct: 0.33, mde: 0.0092 }, E2: { passAtHalfPct: 0.47, mde: 0.0074 } },
  // 独立第二实现的对账结果（CLARIFY-2.md）
  replication: { fields: 95, maxAbsDiff: 8.5e-15, readingsRuled: 6 },
  E1: cand('E1', { name: '高管集体买入', window: ['2010-01', '2023-09'], holdDays: 121, holdMonths: 6 }),
  E2: cand('E2', { name: '回购完成', window: ['2019-01', '2023-09'], holdDays: 242, holdMonths: 12 }),
}
writeFileSync(here('../../../src/features/strategy-lab/data/insider-buyback-cn.json'), `${JSON.stringify(out, null, 2)}\n`)
console.log('ok')
