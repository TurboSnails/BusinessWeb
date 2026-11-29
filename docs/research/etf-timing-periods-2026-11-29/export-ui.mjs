#!/usr/bin/env node
// L-063 → src/features/strategy-lab/data/etf-timing-periods.json（只导出页面展示用的数字）
// 用法：node docs/research/etf-timing-periods-2026-11-29/export-ui.mjs
// 带出：三张汇总表的中位数与个数；逐只明细只带「指数四个时期」15 行与「ETF 近五年」81 行，
//       ETF 分时段的逐只明细不带（在 results.json 的 etfs.periods[].rows）。
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const here = p => fileURLToPath(new URL(p, import.meta.url))
const res = JSON.parse(readFileSync(here('./results.json'), 'utf8'))
// results.json 里年化、回撤、区间收益是百分数（30.6 = 30.6%）；页面统一用小数（0.306），保留 6 位
const f = x => (x == null ? null : Math.round(x * 1e4) / 1e6)
// 在场时间本来就是 0–1 的小数
const r = (x, d = 4) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d)
const sum = s => ({
  n: s.n, ruleMed: f(s.ruleAnnMed), holdMed: f(s.holdAnnMed), higher: s.higher, within1: s.within1,
  ruleDdMed: f(s.ruleDdMed), holdDdMed: f(s.holdDdMed), shallower: s.shallower,
})
const cell = x => ({ rule: f(x.rule), hold: f(x.hold), ruleDd: f(x.ruleDd), holdDd: f(x.holdDd) })
const byDiff = (a, b) => (b.rule - b.hold) - (a.rule - a.hold)

// ---- 指数：四个时期的汇总 + 15 行明细（每行四个时期；按 2011 年起合计那一段的「规则 − 持有」从高到低）
const periods = res.indices.periods
const SORT_BY = '2011-2026'
const sortPeriod = periods.find(p => p.id === SORT_BY)
const indexRows = [...sortPeriod.rows].sort(byDiff).map(row => ({
  code: row.code,
  name: row.name,
  periods: Object.fromEntries(periods.map(p => [p.id, cell(p.rows.find(x => x.code === row.code))])),
}))

// ---- ETF 近五年：分组汇总 + 81 行明细（按「规则 − 持有」从高到低）
const five = res.etfs.fiveYear
const fiveSum = (id, s) => ({ id, ...sum(s), inMarketMed: r(s.inMarketMed) })
const groups = [
  fiveSum('all', five.all), fiveSum('aShare', five.aShare), fiveSum('nonA', five.nonA),
  ...['hs', 'cyb', 'watch', 'none'].map(g => fiveSum(g, five.byGroup[g])),
]
const etfRows = [...five.rows].sort(byDiff).map(x => ({
  code: x.code, name: x.name, group: x.group, nonA: x.nonA, from: x.from, years: r(x.years, 2), ...cell(x), inMarket: r(x.inMarket),
}))

const out = {
  id: res.study,
  date: '2026-11-29',
  rule: res.rule,
  indices: {
    count: res.indices.count,
    sortBy: SORT_BY,
    periods: periods.map(p => ({ id: p.id, from: p.from, to: p.to, source: p.source, note: p.note, ...sum(p) })),
    rows: indexRows,
  },
  etfs: {
    count: res.etfs.count,
    fiveYear: { window: five.window, groups, rows: etfRows },
    // 只算 A 股类；unit = total 的段不足一年，数字是区间总收益而不是年化
    periods: res.etfs.periods.map(p => ({ from: p.from, to: p.to, label: p.label, unit: p.unit, ...sum(p) })),
  },
}
writeFileSync(here('../../../src/features/strategy-lab/data/etf-timing-periods.json'), `${JSON.stringify(out, null, 2)}\n`)
console.log(`ok：指数 ${indexRows.length} 行 × ${periods.length} 个时期；ETF 近五年 ${etfRows.length} 行；ETF 分时段 ${out.etfs.periods.length} 段`)
