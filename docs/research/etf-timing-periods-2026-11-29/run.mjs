// L-063：朋友 ETF「择时 + 只认金叉」分时段回测汇总（描述性，不判定）。
// 用法：node docs/research/etf-timing-periods-2026-11-29/run.mjs  → 同目录 results.json（确定性）
// 输入：inputs-bars.json.gz（84 只 ETF 的东财前复权日线 [日期, 开盘, 收盘]，到 2026-11-27）；
//       L-056 results.json（15 个中证全收益指数 2005–2010）；L-004 long-history.json（同 15 个指数 2011 年起）。
// 规则引擎直接用影子运行同一份 scripts/research/etf-strategy-oos/strategies.mjs。历史统计，不构成投资建议。
import fs from 'node:fs'
import zlib from 'node:zlib'
import crypto from 'node:crypto'
import { ratioTiming, timingGold, windowStats } from '../../../scripts/research/etf-strategy-oos/strategies.mjs'

const here = new URL('.', import.meta.url).pathname
const root = here + '../../../'
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null }

const P = {
  bars: here + 'inputs-bars.json.gz',
  l056: root + 'docs/research/etf-timing-confirm-2005-2026-11-28/results.json',
  l004: root + 'data-raw/etf-timing-research/long-history.json',
  hs: root + 'train/src/data/etfHs300Timing.json', cyb: root + 'train/src/data/etfMacdGood.json', watch: root + 'train/src/data/etfWatchPool.json',
  universe: root + 'scripts/research/etf-strategy-oos/universe.json',
}

// ---------------------------------------------------------------- 指数（引用已有结果，不重算）
const INDEX_NAMES = { H00300: '沪深300', H00905: '中证500', H00852: '中证1000', H00016: '上证50', H00922: '中证红利', H00986: '能源', H00987: '材料', H00988: '工业', H00989: '可选消费', H00990: '主要消费', H00991: '医药', H00992: '金融地产', H00993: '信息', H00994: '通信', H00995: '公用' }
function summarize(rows) {
  return {
    n: rows.length,
    ruleAnnMed: med(rows.map(r => r.rule)), holdAnnMed: med(rows.map(r => r.hold)), diffMed: med(rows.map(r => r.rule - r.hold)),
    higher: rows.filter(r => r.rule > r.hold).length, within1: rows.filter(r => r.rule >= r.hold - 1).length,
    ruleDdMed: med(rows.map(r => r.ruleDd)), holdDdMed: med(rows.map(r => r.holdDd)), shallower: rows.filter(r => r.ruleDd > r.holdDd).length,
  }
}
const l056 = readJson(P.l056), l004 = readJson(P.l004)
const indexPeriods = []
{
  const rows = Object.entries(l056.main.perIndex).map(([code, v]) => ({ code, name: INDEX_NAMES[code], rule: v.W.rule.annual, hold: v.W.hold.annual, ruleDd: v.W.rule.dd, holdDd: v.W.hold.dd }))
  indexPeriods.push({ id: '2005-2010', from: l056.windows.W[0], to: l056.windows.W[1], source: 'L-056', note: '规则没见过；一轮大牛市加 2008 年大熊', ...summarize(rows), rows })
}
for (const [id, key, note] of [['2011-2018', '2011—2018（规则未见过）', '规则没见过；震荡加 2015 年股灾'], ['2019-2026', '2019 起（规则设计期）', '规则是看着这一段定的'], ['2011-2026', '全期 2011-01 起', '上面两段合计']]) {
  const w = l004.windows.find(x => x[0] === key)
  const rows = l004.results.map(r => ({ code: r.code, name: INDEX_NAMES[r.code], rule: r.windows[key].hs.annual, hold: r.windows[key].hold.annual, ruleDd: r.windows[key].hs.dd, holdDd: r.windows[key].hold.dd }))
  indexPeriods.push({ id, from: w[1], to: w[2] ?? l004.results[0].end, source: 'L-004', note, ...summarize(rows), rows })
}

// ---------------------------------------------------------------- ETF（本次计算）
const bars = Object.fromEntries(Object.entries(JSON.parse(zlib.gunzipSync(fs.readFileSync(P.bars)).toString('utf8'))).map(([c, rows]) => [c, rows.map(([date, open, close]) => ({ date, open, close }))]))
const items = (p) => readJson(p).items
const hsSel = new Map(items(P.hs).map(x => [x.code, x])), cybSel = new Map(items(P.cyb).map(x => [x.code, x])), watch = new Map(items(P.watch).map(x => [x.code, x]))
const names = new Map(readJson(P.universe).items.map(x => [x.code, x.name])); for (const m of [hsSel, cybSel, watch]) for (const [c, x] of m) names.set(c, x.name)
const BENCH = ['510300', '510880', '159915']
// 海外、港股相关（含沪深港黄金产业股票 ETF）、商品：分时段 A 股表不计入，近五年表单列
const NON_A = /纳指|标普|亚太|日经|德国|法国|黄金|中概|恒生|港股|香港|豆粕|原油|油气/
const bull = ratioTiming(bars['510300'], bars['510880'])
const WARMUP = 120
const run = new Map()
for (const code of [...names.keys()].sort()) {
  if (BENCH.includes(code) || !bars[code] || !bars[code][WARMUP]) continue
  const b = bars[code]; const { eq, pos } = timingGold(b, bull, { warmup: WARMUP, fill: 'open' })
  run.set(code, { b, eq, pos, hold: b.map(x => x.close / b[0].close), ready: b[WARMUP].date })
}
const groupOf = (c) => hsSel.has(c) ? 'hs' : cybSel.has(c) ? 'cyb' : watch.has(c) ? 'watch' : 'none'

// 近五年：上市晚的从预热结束那天算，不足一年的不计
const FIVE = ['2021-11-29', '2026-11-27']
const fiveRows = []
for (const [code, v] of run) {
  const from = v.ready > FIVE[0] ? v.ready : FIVE[0]
  const r = windowStats(v.b, v.eq, from, FIVE[1]), h = windowStats(v.b, v.hold, from, FIVE[1])
  if (!r || r.annual == null) continue
  const i0 = v.b.findIndex(x => x.date >= from); const inMarket = v.pos.slice(i0).reduce((s, x) => s + x, 0) / (v.pos.length - i0)
  fiveRows.push({ code, name: names.get(code), group: groupOf(code), nonA: NON_A.test(names.get(code)), from, years: r.years, rule: r.annual, hold: h.annual, ruleDd: r.dd, holdDd: h.dd, inMarket })
}
const fiveSum = (rows) => ({ ...summarize(rows), inMarketMed: med(rows.map(r => r.inMarket)) })
const fiveYear = {
  window: FIVE,
  fullFiveYearsDefinition: '预热结束日不晚于近五年窗口起点',
  all: fiveSum(fiveRows), aShare: fiveSum(fiveRows.filter(r => !r.nonA)), nonA: fiveSum(fiveRows.filter(r => r.nonA)), fullFiveYears: fiveSum(fiveRows.filter(r => r.from === FIVE[0])),
  byGroup: Object.fromEntries(['hs', 'cyb', 'watch', 'none'].map(g => [g, fiveSum(fiveRows.filter(r => r.group === g))])),
  rows: fiveRows,
}

// 分时段：只看 A 股类、且在该段开始前已过预热的 ETF；不足一年的段报区间总收益
const SEGMENTS = [
  ['2019-01-01', '2021-11-29', '牛市'], ['2021-11-29', '2024-09-23', '慢熊'], ['2024-09-24', '2026-06-30', '大涨'], ['2026-07-01', '2026-11-27', '急跌'],
  ['2019-01-01', '2026-11-27', '2019 年起合计'], ['2021-11-29', '2026-11-27', '近五年合计'],
]
const etfPeriods = SEGMENTS.map(([from, to, label]) => {
  const rows = []
  for (const [code, v] of run) {
    if (NON_A.test(names.get(code)) || v.ready > from) continue
    const r = windowStats(v.b, v.eq, from, to), h = windowStats(v.b, v.hold, from, to); if (!r || !h) continue
    const useTotal = r.years < 1
    rows.push({ code, name: names.get(code), rule: useTotal ? r.total : r.annual, hold: useTotal ? h.total : h.annual, ruleDd: r.dd, holdDd: h.dd })
  }
  const years = (Date.parse(to) - Date.parse(from)) / (365.25 * 864e5)
  return { from, to, label, unit: years < 1 ? 'total' : 'annual', ...summarize(rows), rows }
})

const out = {
  study: 'L-063', kind: '描述性，不判定',
  rule: '择时（沪深300ETF 510300 ÷ 红利ETF 510880 收盘比值高于其 20 日均线为牛）牛市 MACD(12,26,9) 金叉次日开盘买，熊市不开新仓；死叉当日收盘卖（若当天刚买入则次日开盘卖）；预热 120 根；单边 0.1%。指数部分为中证全收益指数、次日收盘成交、分母为中证红利 000922（L-004 / L-056 原口径）。',
  inputs: Object.fromEntries(Object.entries(P).map(([k, p]) => [k, { path: p.replace(root, '').replace(here, 'docs/research/etf-timing-periods-2026-11-29/'), sha256: sha(p) }])),
  units: '年化、回撤、区间收益为百分数；inMarket 为 0–1',
  indices: { count: 15, periods: indexPeriods },
  etfs: { count: run.size, nonARegex: NON_A.source, fiveYear, periods: etfPeriods },
}
fs.writeFileSync(here + 'results.json', JSON.stringify(out, null, 1) + '\n')
const f = (v) => (v == null ? '—' : v.toFixed(1))
for (const p of indexPeriods) console.log(`指数 ${p.id} | 规则 ${f(p.ruleAnnMed)} 持有 ${f(p.holdAnnMed)} 差 ${f(p.diffMed)} | 更高 ${p.higher}/${p.n} 不低于1个点 ${p.within1} | 回撤 ${f(p.ruleDdMed)} / ${f(p.holdDdMed)} 更浅 ${p.shallower}`)
for (const [k, s] of Object.entries({ all: fiveYear.all, aShare: fiveYear.aShare, nonA: fiveYear.nonA, ...fiveYear.byGroup })) console.log(`ETF 近五年 ${k} | n ${s.n} | 规则 ${f(s.ruleAnnMed)} 持有 ${f(s.holdAnnMed)} | 更高 ${s.higher} | 回撤 ${f(s.ruleDdMed)} / ${f(s.holdDdMed)} | 在场 ${f(s.inMarketMed * 100)}%`)
for (const p of etfPeriods) console.log(`ETF ${p.from}~${p.to} ${p.label} | n ${p.n} | 规则 ${f(p.ruleAnnMed)} 持有 ${f(p.holdAnnMed)} (${p.unit}) | 更高 ${p.higher} | 回撤 ${f(p.ruleDdMed)} / ${f(p.holdDdMed)}`)
