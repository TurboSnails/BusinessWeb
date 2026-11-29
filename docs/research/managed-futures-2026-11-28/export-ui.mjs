#!/usr/bin/env node
// L-055 → 同目录 ui.json（页面卡片用的汇总数字；不含任何月度序列——AQR 条款，PREREG 第四节、裁定 6）
// 本研究不改 src/：是否把 ui.json 接到页面由 manager 决定。
// 用法：node docs/research/managed-futures-2026-11-28/export-ui.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const here = p => fileURLToPath(new URL(p, import.meta.url))
const res = JSON.parse(readFileSync(here('./results.json'), 'utf8'))
const C1 = res.C1
const C2 = res.C2_report
const E1 = res.E1_report
const R = res.reports

const pct = (x, d = 2) => `${(x * 100).toFixed(d).replace('-', '−')}%`
const pp = (x, d = 2) => `${x >= 0 ? '+' : '−'}${Math.abs(x * 100).toFixed(d)} 个百分点`
const num = (x, d = 2) => x.toFixed(d).replace('-', '−')

const passed = res.verdict.C1_tier === '通过（历史）'
const h1 = C1.halves.half1
const h2 = C1.halves.half2
const mddGap = C1.cand.mdd - C1.base.mdd

const summary = `在 M13 之上放 15% 管理期货，1987–2026 年化多 ${(C1.dcagr * 100).toFixed(2)} 个百分点，回撤深 ${Math.abs(mddGap * 100).toFixed(2)} 个百分点（容差内）；增量主要在 2010 年前，之后只多 ${(h2.dcagr * 100).toFixed(2)}。`
if ([...summary].length > 90) throw new Error(`summary 超过 90 字：${[...summary].length}`)

const row = (label, s, halves, base) => ({
  label,
  年化: pct(s.cagr),
  最大回撤: pct(s.mdd),
  夏普: num(s.sharpe),
  '1987–2009 增量': halves ? pp(halves.half1.dcagr) : '—',
  '2010–2026 增量': halves ? pp(halves.half2.dcagr) : '—',
  增量相对: base ?? '—',
})

const out = {
  study: 'L-055',
  title: '管理期货作 M13 卫星',
  date: '2026-11-29',
  status: passed ? 'pass' : 'fail',
  statusText: passed ? '通过（历史）：历史检验，不是确认；不改仓位规则' : `不通过（预注册等级：${res.verdict.C1_tier}）`,
  summary,
  keyFacts: [
    { label: '年化（C1 / M13 / 大盘）', value: `${pct(C1.cand.cagr)} / ${pct(C1.base.cagr)} / ${pct(C1.H.cagr)}` },
    { label: '相对 M13 的增量', value: `${pp(C1.dcagr)}/年（单侧 p ${C1.nw.p < 0.001 ? '< 0.001' : `= ${C1.nw.p.toFixed(3)}`}）` },
    { label: '最大回撤（C1 / M13 / 大盘）', value: `${pct(C1.cand.mdd)} / ${pct(C1.base.mdd)} / ${pct(C1.H.mdd)}` },
    { label: '子期增量', value: `1987–2009 ${pp(h1.dcagr)}；2010–2026 ${pp(h2.dcagr)}` },
    { label: '费率 3%/年时的增量', value: pp(C1.stress.dcagr) },
    { label: '数据', value: '数据：AQR Capital Management, LLC.' },
  ],
  rows: [
    row('C1：M13 + 15% 管理期货（确认候选）', C1.cand, C1.halves, 'M13'),
    row('M13：v2.2 × 1.3（基准）', C1.base, null),
    row('现行 v2.2（B0，不加杠杆）', R.B0, null),
    row('全程持有大盘（KF 市场，含息）', C1.H, null),
    row('报告项 C2：卫星常驻 15%', C2.cand, C2.halves, 'M13'),
    row('报告项 E1：v2.2 不加杠杆 + 卫星', E1.cand, E1.halves, 'B0'),
  ],
  caveats: [
    '历史检验：管理期货数据首次使用，但美股 1973–2026 已被用过多次，最高只能判「通过（历史）」，不是确认；不改仓位规则，也不改 M13。',
    `「年化高于大盘、回撤小于大盘」对 M13 类组合几乎是白给的：M13 本身就是 ${pct(C1.base.cagr)} 对 ${pct(C1.H.cagr)}，而 M13 的优势来自 v2.2 在同一段数据上的样本内表现。`,
    `最大回撤比 M13 深 ${Math.abs(mddGap * 100).toFixed(2)} 个百分点（1987 年 8–11 月），在预注册的 1 个百分点容差内；按「一点都不能更深」判，等级是「${res.verdict.C1_tier_if_G2_mdd_tol0_report}」。`,
    `2010–2026 年 C1 年化 ${pct(h2.cand.cagr)}，仍低于大盘 ${pct(h2.H.cagr)}（M13 ${pct(h2.base.cagr)}）；这一段的增量只有 ${(h2.dcagr * 100).toFixed(2)} 个百分点。`,
    `1987–2009 是原论文的样本内：卫星（扣 1.5%/年费用后）这一段年化 ${pct(R.satellite_itself.half1_cagr, 1)}，2010 年以后 ${pct(R.satellite_itself.half2_cagr, 1)}。`,
    '管理期货基金内部用期货，名义杠杆通常高于 1 倍；这里的「总暴露不超过 1.3 倍」把基金当作 1 倍持有，没有计入这部分。',
    `AQR 因子是费前的理论组合，按 1.5%/年扣费换算；可买到的产品（只报告）：DBMF 2019-06 起增量 ${pp(R.etf.products.DBMF.dcagr)}，KMLM ${pp(R.etf.products.KMLM.dcagr)}，WTMF ${pp(R.etf.products.WTMF.dcagr)}。`,
  ],
  attribution: '数据：AQR Capital Management, LLC.；Kenneth R. French Data Library；Yahoo Finance（产品实盘，只报告）',
}
writeFileSync(here('./ui.json'), `${JSON.stringify(out, null, 2)}\n`)
console.log('ok', out.status, [...summary].length)
