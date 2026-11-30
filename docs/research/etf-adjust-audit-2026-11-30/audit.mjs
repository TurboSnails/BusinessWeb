// L-095 主实现：ETF 复权口径审计（描述性，0 次试验）。口径见 SPEC.md。
// 用法：node docs/research/etf-adjust-audit-2026-11-30/audit.mjs  → 同目录 results.json（确定性）
// 输入：本目录 inputs-raw.json.gz / inputs-tencent.json.gz；原研究冻结快照（只读）。
// 引擎：影子运行 / L-063 同一份 strategies.mjs；L-003 bt.mjs 的规则（逐字照抄，bt.mjs 读本机缓存目录、不能直接 import）；
//       Train 长历史 compute.ts（esbuild 打包后调用，与其 run.mjs 相同）。历史统计，不构成投资建议。
import fs from 'node:fs'
import zlib from 'node:zlib'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { ratioTiming, timingGold, windowStats } from '../../../scripts/research/etf-strategy-oos/strategies.mjs'

const here = new URL('.', import.meta.url).pathname
const root = here + '../../../'
const gz = (p) => JSON.parse(zlib.gunzipSync(fs.readFileSync(p)).toString('utf8'))
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')
const med = (a) => { const s = a.filter((x) => x != null && Number.isFinite(x)).sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null }
const avg = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null)
const r6 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e6) / 1e6)

const P_IN = {
  raw: here + 'inputs-raw.json.gz', tencent: here + 'inputs-tencent.json.gz', ...(fs.existsSync(here + 'inputs-yahoo.json.gz') ? { yahoo: here + 'inputs-yahoo.json.gz' } : {}),
  l063bars: root + 'docs/research/etf-timing-periods-2026-11-29/inputs-bars.json.gz',
  l063res: root + 'docs/research/etf-timing-periods-2026-11-29/results.json',
  trainIn: root + 'docs/research/train-long-backtests/inputs.json.gz',
  trainRes: root + 'docs/research/train-long-backtests/results.json',
  l088in: root + 'docs/research/trend-offense-cn-2026-11-30/inputs.json.gz',
  universe: root + 'scripts/research/etf-strategy-oos/universe.json',
  hs: root + 'train/src/data/etfHs300Timing.json', cyb: root + 'train/src/data/etfMacdGood.json', watch: root + 'train/src/data/etfWatchPool.json',
}
const RAW = gz(P_IN.raw)
const CODES = Object.keys(RAW.fhsp).sort()

// =========================================================================== 1. 事件表与比例复权价格 P
const qfqOf = (code) => bars0(code, 1)
const bars0 = (code, fqt) => RAW.kline[`${code}_fqt${fqt}`].map(([date, open, close, high, low]) => ({ date, open, close, high, low }))

function events(code, raw) {
  const f = RAW.fhsp[code]
  const dates = raw.map((b) => b.date)
  const onOrAfter = (d) => dates.findIndex((x) => x >= d)
  const divs = f.dividends.map((x) => ({ ex: x.ex, D: x.per10 / 10, idx: onOrAfter(x.ex) })).filter((x) => x.idx > 0)
  const splits = []
  for (const s of f.splits) {
    const m = /^([\d.]+):([\d.]+)$/.exec(s.ratio); if (!m) continue
    const k = +m[2] / +m[1]
    let i = onOrAfter(s.date); if (i <= 0) continue
    // 作用日（CLARIFY-1 第 2 条）：折算日起 5 个交易日内，按 k 折算后开盘相对前收最接近不变的那天（SPEC 原写「跳变超过 ±25%」，漏掉 1:1.1454 这类小比例）
    let j = i, best = Infinity
    for (let x = i; x < Math.min(raw.length, i + 5); x++) { const e = Math.abs(Math.log(raw[x].open * k / raw[x - 1].close)); if (e < best) { best = e; j = x } }
    // E3（CLARIFY-1 第 3 条）：用前复权当天的涨跌扣掉市场波动后推出的折算比例
    const q = qfqOf(code)
    const kHat = (raw[j - 1].close / raw[j].close) * (q[j].close / q[j - 1].close)
    splits.push({ date: s.date, type: s.type, k, idx: j, actDate: raw[j].date, kHat, kHatOpen: raw[j - 1].close / raw[j].open, e3ok: Math.abs(kHat / k - 1) <= 0.02 })
  }
  return { divs, splits }
}

/** 比例复权：r_t = (C_t·m_t + D_t)/C_{t−1} − 1，锚定最后一天 = 不复权 */
function buildP(raw, ev) {
  const n = raw.length
  const D = new Array(n).fill(0), M = new Array(n).fill(1)
  for (const d of ev.divs) D[d.idx] += d.D
  for (const s of ev.splits) M[s.idx] *= s.k
  const g = new Array(n).fill(1) // 累计总收益指数（首日 = 1）
  const go = new Array(n), gh = new Array(n), gl = new Array(n)
  go[0] = raw[0].open / raw[0].close; gh[0] = raw[0].high / raw[0].close; gl[0] = raw[0].low / raw[0].close
  for (let t = 1; t < n; t++) {
    const base = g[t - 1] / raw[t - 1].close
    g[t] = base * (raw[t].close * M[t] + D[t])
    go[t] = base * (raw[t].open * M[t] + D[t])
    gh[t] = base * (raw[t].high * M[t] + D[t])
    gl[t] = base * (raw[t].low * M[t] + D[t])
  }
  const s = raw[n - 1].close / g[n - 1]
  return raw.map((b, t) => ({ date: b.date, open: go[t] * s, close: g[t] * s, high: gh[t] * s, low: gl[t] * s }))
}

/** 只调拆分、不加分红（复刻新浪口径） */
function buildSplitOnly(raw, ev) { return buildP(raw, { divs: [], splits: ev.splits }) }

const series = {}
const eventCheck = []
for (const code of CODES) {
  const raw = bars0(code, 0), q = bars0(code, 1), h = bars0(code, 2)
  if (raw.length !== q.length || raw.some((b, i) => b.date !== q[i].date || b.date !== h[i].date)) throw new Error(`${code} 三种复权日期不齐`)
  const ev = events(code, raw)
  // E1 / E2：从前复权、后复权推出每天的分红
  const splitIdx = new Set(ev.splits.map((s) => s.idx))
  const Fafter = (t) => ev.splits.filter((s) => s.idx > t).reduce((p, s) => p * s.k, 1)
  const Mupto = (t) => ev.splits.filter((s) => s.idx <= t).reduce((p, s) => p * s.k, 1)
  const inferQ = [], inferH = []
  for (let t = 1; t < raw.length; t++) {
    if (splitIdx.has(t)) continue
    const F = Fafter(t), M = Mupto(t)
    const dq = F * (q[t].close - q[t - 1].close) - (raw[t].close - raw[t - 1].close)
    const dh = (h[t].close - h[t - 1].close) / M - (raw[t].close - raw[t - 1].close)
    const tolQ = 0.0015 * Math.max(1, F), tolH = 0.0015 * Math.max(1, 1 / M)
    if (dq >= tolQ) inferQ.push({ date: raw[t].date, idx: t, D: dq, tol: tolQ })
    if (dh >= tolH) inferH.push({ date: raw[t].date, idx: t, D: dh, tol: tolH })
  }
  const match = (inf) => {
    const off = ev.divs.map((d) => { const x = inf.find((y) => y.idx === d.idx); return { ex: d.ex, D: d.D, inferred: x ? r6(x.D) : null, ok: !!x && Math.abs(x.D - d.D) <= x.tol } })
    const extra = inf.filter((x) => !ev.divs.some((d) => d.idx === x.idx)).map((x) => ({ date: x.date, D: r6(x.D) }))
    return { matched: off.filter((x) => x.ok).length, n: off.length, mismatches: off.filter((x) => !x.ok), extra }
  }
  // 后复权是否加法：(后复权 − 不复权·M) 在两次事件之间恒定
  let hAffine = 0, hCnt = 0
  for (let t = 1; t < raw.length; t++) {
    if (splitIdx.has(t) || ev.divs.some((d) => d.idx === t)) continue
    const M = Mupto(t)
    hCnt++; if (Math.abs((h[t].close - raw[t].close * M) - (h[t - 1].close - raw[t - 1].close * M)) <= 0.0015 * Math.max(1, M)) hAffine++
  }
  const e1 = match(inferQ), e2 = match(inferH)
  eventCheck.push({ code, rows: raw.length, first: raw[0].date, divs: ev.divs.length, splits: ev.splits.map((s) => ({ date: s.date, k: s.k, actDate: s.actDate, kHat: r6(s.kHat), e3ok: s.e3ok })),
    divSum: r6(ev.divs.reduce((s, d) => s + d.D, 0)), e1, e2, hfqAdditiveShare: r6(hAffine / hCnt) })
  series[code] = { raw, q, h, ev, P: buildP(raw, ev), S: buildSplitOnly(raw, ev) }
}

// =========================================================================== 2. 抽检 K1–K4
const L088 = gz(P_IN.l088in)
const idxMap = (rows) => new Map(rows.map((r) => [r[0], r[r.length - 1]]))
function yearlyBeta(etfBars, idx) {
  const out = {}
  for (let t = 1; t < etfBars.length; t++) {
    const d = etfBars[t].date, d0 = etfBars[t - 1].date
    if (!idx.has(d) || !idx.has(d0)) continue
    const y = d.slice(0, 4); (out[y] ??= { x: [], y: [] })
    out[y].x.push(idx.get(d) / idx.get(d0) - 1); out[y].y.push(etfBars[t].close / etfBars[t - 1].close - 1)
  }
  const res = {}
  for (const [y, { x, y: v }] of Object.entries(out)) {
    if (x.length < 60) continue
    const mx = avg(x), my = avg(v); let sxy = 0, sxx = 0
    for (let i = 0; i < x.length; i++) { sxy += (x[i] - mx) * (v[i] - my); sxx += (x[i] - mx) ** 2 }
    const cum = (a) => a.reduce((p, r) => p * (1 + r), 1) - 1
    res[y] = { n: x.length, beta: r6(sxy / sxx), etfRet: r6(cum(v) * 100), idxRet: r6(cum(x) * 100), diff: r6((cum(v) - cum(x)) * 100) }
  }
  return res
}
const K1 = {}
for (const [code, key] of [['510300', 'csi_H00300'], ['159915', 'cni_399606'], ['510500', 'csi_H00905'], ['512100', 'csi_H00852']]) {
  const idx = idxMap(L088[key])
  K1[code] = { index: key, P: yearlyBeta(series[code].P, idx), Q: yearlyBeta(series[code].q, idx), H: yearlyBeta(series[code].h, idx) }
}
// K2 Yahoo：逐年收益差（P − Yahoo adjclose）
const K2 = {}
const YAHOO = fs.existsSync(here + 'inputs-yahoo.json.gz') ? gz(here + 'inputs-yahoo.json.gz') : RAW.yahoo
for (const [sym, y] of Object.entries(YAHOO)) {
  const code = sym.slice(0, 6); if (!series[code]) continue
  const ym = new Map(y.rows.map((r) => [r[0], r[2]]))
  const P = series[code].P.filter((b) => ym.has(b.date))
  const byYear = {}
  for (const b of P) { const yr = b.date.slice(0, 4); (byYear[yr] ??= []).push(b) }
  const out = {}; let prev = null
  for (const [yr, rows] of Object.entries(byYear)) {
    const last = rows.at(-1)
    if (prev) out[yr] = { P: r6((last.close / prev.close - 1) * 100), yahoo: r6((ym.get(last.date) / ym.get(prev.date) - 1) * 100) }
    if (prev) out[yr].diff = r6(out[yr].P - out[yr].yahoo)
    prev = last
  }
  const yDivYears = new Set(y.dividends.map((d) => d[0].slice(0, 4)))
  const fDivYears = new Set(series[code].ev.divs.map((d) => d.ex.slice(0, 4)))
  K2[sym] = { years: out, yahooDividends: y.dividends.length, f10Dividends: series[code].ev.divs.length,
    yearsMissingInYahoo: [...fDivYears].filter((x) => !yDivYears.has(x)).sort() }
}
// K3 腾讯 qfq 减法 / hfq 加法：与东财不复权按日期对齐，差额在两次分红之间是否恒定
const TC = gz(P_IN.tencent)
const K3 = {}
for (const code of ['510300', '510880']) {
  const raw = new Map(series[code].raw.map((b) => [b.date, b.close]))
  const divIdx = new Set(series[code].ev.divs.map((d) => d.ex))
  const res = {}
  for (const adj of ['qfq', 'hfq']) {
    const rows = TC[`${code}_${adj}`].filter((r) => raw.has(r[0]))
    let same = 0, cnt = 0, diffSteps = []
    for (let i = 1; i < rows.length; i++) {
      const g0 = rows[i - 1][2] - raw.get(rows[i - 1][0]), g1 = rows[i][2] - raw.get(rows[i][0])
      if (Math.abs(g1 - g0) > 0.0015) diffSteps.push([rows[i][0], r6(g1 - g0)])
      else same++
      cnt++
    }
    // 东财同口径逐日对比
    const em = new Map((adj === 'qfq' ? series[code].q : series[code].h).map((b) => [b.date, b.close]))
    const maxVsEm = Math.max(...rows.filter((r) => em.has(r[0])).map((r) => Math.abs(r[2] - em.get(r[0]))))
    res[adj] = { rows: rows.length, constantGapShare: r6(same / cnt), steps: diffSteps.length, firstSteps: diffSteps.slice(0, 6), maxAbsDiffVsEastmoney: r6(maxVsEm) }
  }
  // 缺口：相邻两行相隔超过 12 个自然日
  const gaps = []
  const ds = TC[`${code}_qfq`].map((r) => r[0])
  for (let i = 1; i < ds.length; i++) if ((Date.parse(ds[i]) - Date.parse(ds[i - 1])) / 864e5 > 12) gaps.push([ds[i - 1], ds[i]])
  // 腾讯 hfq 是否按比例：hfq ÷ 不复权 在两次事件之间恒定的比例；逐年收益与比例复权 P 的差
  {
    const rows = TC[`${code}_hfq`].filter((r) => raw.has(r[0]))
    let same = 0
    for (let i = 1; i < rows.length; i++) if (Math.abs((rows[i][2] / raw.get(rows[i][0])) / (rows[i - 1][2] / raw.get(rows[i - 1][0])) - 1) < 0.002) same++
    res.hfq.constantRatioShare = r6(same / (rows.length - 1))
    const pm = new Map(series[code].P.map((b) => [b.date, b.close])), qm = new Map(series[code].q.map((b) => [b.date, b.close])), hm = new Map(series[code].h.map((b) => [b.date, b.close]))
    const ye = {}; for (const r of rows) ye[r[0].slice(0, 4)] = r
    const yrsK = Object.keys(ye).sort(); const yearly = {}
    for (let i = 1; i < yrsK.length; i++) { const a = ye[yrsK[i - 1]], b = ye[yrsK[i]]; yearly[yrsK[i]] = { tencentHfq: r6((b[2] / a[2] - 1) * 100), P: r6((pm.get(b[0]) / pm.get(a[0]) - 1) * 100), emHfq: r6((hm.get(b[0]) / hm.get(a[0]) - 1) * 100), qfq: r6((qm.get(b[0]) / qm.get(a[0]) - 1) * 100) } }
    res.hfq.yearly = yearly
    res.hfq.maxAbsYearDiffVsEmHfq = r6(Math.max(...Object.values(yearly).map((y) => Math.abs(y.tencentHfq - y.emHfq))))
    res.hfq.maxAbsYearDiffVsP = r6(Math.max(...Object.values(yearly).map((y) => Math.abs(y.tencentHfq - y.P))))
  }
  K3[code] = { ...res, gaps, dividendDays: divIdx.size }
}
// 极端单日涨跌：前复权 Q 与 P 的单日收益超过 ±15% 的天数（ETF 不该有）
const extremes = []
for (const code of CODES) {
  const { q, P, ev } = series[code]
  const splitDates = new Set(ev.splits.map((s) => s.actDate))
  for (let t = 1; t < q.length; t++) {
    if (splitDates.has(q[t].date)) continue
    const rq = q[t].close / q[t - 1].close - 1, rp = P[t].close / P[t - 1].close - 1
    if (Math.abs(rq) > 0.15 || Math.abs(rp) > 0.15) extremes.push({ code, date: q[t].date, q: r6(rq * 100), p: r6(rp * 100) })
  }
}
// 每只 ETF 的失真量级：前复权 / 后复权 / 比例复权全期年化（含息口径以 P 为准）
const distortion = CODES.map((code) => {
  const { q, h, P, raw } = series[code]
  const yrs = (Date.parse(raw.at(-1).date) - Date.parse(raw[0].date)) / (365.25 * 864e5)
  const cagr = (b) => (yrs >= 1 ? ((b.at(-1).close / b[0].close) ** (1 / yrs) - 1) * 100 : null)
  const minQ = Math.min(...q.map((b) => b.close))
  return { code, first: raw[0].date, years: r6(yrs), cagrP: r6(cagr(P)), cagrQ: minQ > 0 ? r6(cagr(q)) : null, cagrH: r6(cagr(h)), minQ: r6(minQ), divSum: r6(series[code].ev.divs.reduce((s, d) => s + d.D, 0)), lastClose: raw.at(-1).close }
})

// =========================================================================== 3. T1 L-063 ETF 部分
const toBars = (rows) => rows.map(([date, open, close]) => ({ date, open, close }))
function l063Etf(bars) {
  const items = (p) => readJson(p).items
  const hsSel = new Map(items(P_IN.hs).map((x) => [x.code, x])), cybSel = new Map(items(P_IN.cyb).map((x) => [x.code, x])), watch = new Map(items(P_IN.watch).map((x) => [x.code, x]))
  const names = new Map(readJson(P_IN.universe).items.map((x) => [x.code, x.name])); for (const m of [hsSel, cybSel, watch]) for (const [c, x] of m) names.set(c, x.name)
  const BENCH = ['510300', '510880', '159915']
  const NON_A = /纳指|标普|亚太|日经|德国|法国|黄金|中概|恒生|港股|香港|豆粕|原油|油气/
  const bull = ratioTiming(bars['510300'], bars['510880'])
  const WARMUP = 120
  const run = new Map()
  for (const code of [...names.keys()].sort()) {
    if (BENCH.includes(code) || !bars[code] || !bars[code][WARMUP]) continue
    const b = bars[code]; const { eq, pos } = timingGold(b, bull, { warmup: WARMUP, fill: 'open' })
    run.set(code, { b, eq, pos, hold: b.map((x) => x.close / b[0].close), ready: b[WARMUP].date })
  }
  const groupOf = (c) => (hsSel.has(c) ? 'hs' : cybSel.has(c) ? 'cyb' : watch.has(c) ? 'watch' : 'none')
  const summarize = (rows) => ({
    n: rows.length, ruleAnnMed: med(rows.map((r) => r.rule)), holdAnnMed: med(rows.map((r) => r.hold)), diffMed: med(rows.map((r) => r.rule - r.hold)),
    higher: rows.filter((r) => r.rule > r.hold).length, within1: rows.filter((r) => r.rule >= r.hold - 1).length,
    ruleDdMed: med(rows.map((r) => r.ruleDd)), holdDdMed: med(rows.map((r) => r.holdDd)), shallower: rows.filter((r) => r.ruleDd > r.holdDd).length,
  })
  const FIVE = ['2021-11-29', '2026-11-27']
  const fiveRows = []
  for (const [code, v] of run) {
    const from = v.ready > FIVE[0] ? v.ready : FIVE[0]
    const r = windowStats(v.b, v.eq, from, FIVE[1]), h = windowStats(v.b, v.hold, from, FIVE[1])
    if (!r || r.annual == null) continue
    const i0 = v.b.findIndex((x) => x.date >= from); const inMarket = v.pos.slice(i0).reduce((s, x) => s + x, 0) / (v.pos.length - i0)
    fiveRows.push({ code, name: names.get(code), group: groupOf(code), nonA: NON_A.test(names.get(code)), from, years: r.years, rule: r.annual, hold: h.annual, ruleDd: r.dd, holdDd: h.dd, inMarket })
  }
  const fiveSum = (rows) => ({ ...summarize(rows), inMarketMed: med(rows.map((r) => r.inMarket)) })
  const fiveYear = {
    all: fiveSum(fiveRows), aShare: fiveSum(fiveRows.filter((r) => !r.nonA)), nonA: fiveSum(fiveRows.filter((r) => r.nonA)), fullFiveYears: fiveSum(fiveRows.filter((r) => r.from === FIVE[0])),
    byGroup: Object.fromEntries(['hs', 'cyb', 'watch', 'none'].map((g) => [g, fiveSum(fiveRows.filter((r) => r.group === g))])),
    rows: fiveRows,
  }
  const SEGMENTS = [['2019-01-01', '2021-11-29', '牛市'], ['2021-11-29', '2024-09-23', '慢熊'], ['2024-09-24', '2026-06-30', '大涨'], ['2026-07-01', '2026-11-27', '急跌'], ['2019-01-01', '2026-11-27', '2019 年起合计'], ['2021-11-29', '2026-11-27', '近五年合计']]
  const periods = SEGMENTS.map(([from, to, label]) => {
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
  // 择时状态逐日（只给 T4 历史回放比较用）
  return { count: run.size, fiveYear, periods, bull }
}
const l063Snap = Object.fromEntries(Object.entries(gz(P_IN.l063bars)).map(([c, rows]) => [c, toBars(rows)]))
const t1Repro = l063Etf(l063Snap)
const l063Pub = readJson(P_IN.l063res).etfs
// 复现核对：逐数比较（近五年各组 + 分时段 + 逐行）
function deepDiff(a, b, path = '', out = { n: 0, max: 0, worst: null }) {
  if (typeof a === 'number' && typeof b === 'number') { out.n++; const d = Math.abs(a - b); if (d > out.max) { out.max = d; out.worst = path } return out }
  if (a && b && typeof a === 'object') for (const k of Object.keys(b)) if (k in a) deepDiff(a[k], b[k], path + '.' + k, out)
  return out
}
const t1ReproCheck = { fiveYear: deepDiff(t1Repro.fiveYear, l063Pub.fiveYear), periods: deepDiff(t1Repro.periods, l063Pub.periods), count: [t1Repro.count, l063Pub.count] }
const l063P = Object.fromEntries(Object.keys(l063Snap).map((c) => [c, series[c].P.map(({ date, open, close }) => ({ date, open, close }))]))
const l063Q = Object.fromEntries(Object.keys(l063Snap).map((c) => [c, series[c].q.map(({ date, open, close }) => ({ date, open, close }))]))
// 东财新取的前复权与冻结快照是否一致（截至 2026-11-27 无新除息时应逐值相同）
const snapVsFresh = { codes: 0, maxAbs: 0, worst: null }
for (const [c, rows] of Object.entries(l063Snap)) {
  snapVsFresh.codes++
  const fresh = new Map(l063Q[c].map((b) => [b.date, b]))
  for (const b of rows) { const f = fresh.get(b.date); const d = f ? Math.max(Math.abs(f.open - b.open), Math.abs(f.close - b.close)) : Infinity; if (d > snapVsFresh.maxAbs) { snapVsFresh.maxAbs = d; snapVsFresh.worst = `${c} ${b.date}` } }
}
const t1P = l063Etf(l063P)
const slim = (s) => { const { rows, ...rest } = s; return rest }
const t1 = {
  reproCheck: t1ReproCheck, snapVsFresh,
  qfq: { fiveYear: { ...Object.fromEntries(Object.entries(t1Repro.fiveYear).filter(([k]) => k !== 'rows' && k !== 'byGroup')), byGroup: t1Repro.fiveYear.byGroup }, periods: t1Repro.periods.map(slim) },
  P: { fiveYear: { ...Object.fromEntries(Object.entries(t1P.fiveYear).filter(([k]) => k !== 'rows' && k !== 'byGroup')), byGroup: t1P.fiveYear.byGroup }, periods: t1P.periods.map(slim) },
  rowsDiff: t1P.fiveYear.rows.map((r) => { const o = t1Repro.fiveYear.rows.find((x) => x.code === r.code); return o && { code: r.code, name: r.name, ruleQ: r6(o.rule), ruleP: r6(r.rule), holdQ: r6(o.hold), holdP: r6(r.hold), ruleDdQ: r6(o.ruleDd), ruleDdP: r6(r.ruleDd), holdDdQ: r6(o.holdDd), holdDdP: r6(r.holdDd) } }).filter(Boolean),
}
// 择时比值逐日不一致（L-063 / 影子口径 510300 ÷ 510880）
function bullDisagree(a, b) {
  const byYear = {}
  for (const [d, v] of a) { if (!b.has(d)) continue; const y = d.slice(0, 4); byYear[y] ??= [0, 0]; byYear[y][1]++; if (b.get(d) !== v) byYear[y][0]++ }
  return Object.fromEntries(Object.entries(byYear).map(([y, [k, n]]) => [y, { days: n, disagree: k, share: r6(k / n) }]))
}
const bullHsQ = ratioTiming(l063Q['510300'], l063Q['510880']), bullHsP = ratioTiming(l063P['510300'], l063P['510880'])
const bullCybQ = ratioTiming(l063Q['159915'], l063Q['510880']), bullCybP = ratioTiming(l063P['159915'], l063P['510880'])
const t4History = { hs: bullDisagree(bullHsQ, bullHsP), cyb: bullDisagree(bullCybQ, bullCybP) }

// =========================================================================== 4. T2 L-003（bt.mjs 规则逐字照抄）
const COST = 0.001
function macdCross(bars) {
  const gold = [], dead = []; let f = bars[0].close, s = f, dea = 0, prev
  for (let i = 0; i < bars.length; i++) {
    if (i) { f += 2 / 13 * (bars[i].close - f); s += 2 / 27 * (bars[i].close - s) }
    const dif = f - s; dea += 0.2 * (dif - dea)
    gold.push(!!prev && prev[0] <= prev[1] && dif > dea); dead.push(!!prev && prev[0] >= prev[1] && dif < dea); prev = [dif, dea]
  }
  return { gold, dead }
}
function btTiming(a, b) { const am = new Map(a.map((x) => [x.date, x.close])); const out = new Map(); const q = []; for (const x of b) { const av = am.get(x.date); if (!av) continue; const r = av / x.close; q.push(r); if (q.length > 20) q.shift(); if (q.length === 20) out.set(x.date, r > q.reduce((s, v) => s + v, 0) / 20) } return out }
function stratMacd(bars) { const { gold, dead } = macdCross(bars); const eq = new Array(bars.length).fill(1); let cash = 1, units = 0, pend; for (let i = 0; i < bars.length; i++) { const b = bars[i]; if (pend === 'buy') { units = cash * (1 - COST) / b.open; cash = 0 } else if (pend === 'sell') { cash = units * b.open * (1 - COST); units = 0 } pend = undefined; if (i >= 60) { if (!units && gold[i]) pend = 'buy'; else if (units && dead[i]) pend = 'sell' } eq[i] = units ? units * b.close : cash } return eq }
function stratTimingGold(bars, bull) { const { gold, dead } = macdCross(bars); const eq = new Array(bars.length).fill(1); let cash = 1, units = 0, pend, buyIdx = -1, lastBull; for (let i = 0; i < bars.length; i++) { const b = bars[i]; const t = bull.get(b.date); if (t !== undefined) lastBull = t; const isBull = lastBull !== false; if (pend === 'buy') { units = cash * (1 - COST) / b.open; cash = 0; buyIdx = i } else if (pend === 'sellOpen') { cash = units * b.open * (1 - COST); units = 0 } pend = undefined; if (i >= 120) { if (!units && gold[i] && isBull) pend = 'buy'; else if (units && dead[i]) { if (buyIdx === i) pend = 'sellOpen'; else { cash = units * b.close * (1 - COST); units = 0 } } } eq[i] = units ? units * b.close : cash } return eq }
function stratMa20(bars) { const eq = new Array(bars.length).fill(1); let cash = 1, units = 0, pend, sum = 0; for (let i = 0; i < bars.length; i++) { const b = bars[i]; if (pend === 'buy') { units = cash * (1 - COST) / b.open; cash = 0 } else if (pend === 'sell') { cash = units * b.open * (1 - COST); units = 0 } pend = undefined; sum += b.close; if (i >= 20) sum -= bars[i - 20].close; if (i >= 60) { const ma = sum / 20; if (!units && b.close > ma) pend = 'buy'; else if (units && b.close < ma) pend = 'sell' } eq[i] = units ? units * b.close : cash } return eq }
function btStats(bars, eq, from, to, startIdx = 0) { const i0 = bars.findIndex((b, i) => i >= startIdx && b.date >= from); if (i0 < 0) return null; let i1 = to ? bars.findIndex((b) => b.date >= to) - 1 : bars.length - 1; if (i1 < 0) i1 = bars.length - 1; if (i1 <= i0) return null; const years = (Date.parse(bars[i1].date) - Date.parse(bars[i0].date)) / (365.25 * 864e5); const ret = eq[i1] / eq[i0]; let peak = -Infinity, dd = 0; for (let i = i0; i <= i1; i++) { peak = Math.max(peak, eq[i]); dd = Math.min(dd, eq[i] / peak - 1) } return { years, annual: (ret ** (1 / years) - 1) * 100, dd: dd * 100, i0, i1 } }
const macdRule = (m, h, half) => m && h && half && half.every(Boolean) && m.years >= 3 && m.annual - h.annual >= 3 && half[0].annual > half[1].annual && half[2].annual > half[3].annual && m.dd > h.dd
const hsRule = (hs, cyb) => hs && cyb && hs.years >= 3 && hs.annual - cyb.annual >= 3 && hs.annual >= 10

/** 腾讯分段缺口：每段 [y-01-01, y+2-12-31]（y = 2005, 2008, …）只留最后 640 个交易日 */
function tencentGaps(bars) {
  const keep = []
  for (let y = 2005; y <= 2026; y += 3) {
    const seg = bars.filter((b) => b.date >= `${y}-01-01` && b.date <= `${y + 2}-12-31`)
    keep.push(...seg.slice(-640))
  }
  return keep
}

function l003(getBars, split, end = '2026-11-13') {
  const load = (c) => getBars(c).filter((b) => b.date <= end)
  const codes = readJson(P_IN.universe).items.map((x) => x.code).filter((c) => c !== '511880')
  const tHs = btTiming(load('510300'), load('510880')), tCyb = btTiming(load('159915'), load('510880'))
  const rows = []
  for (const c of codes) {
    if (!series[c]) continue
    const bars = load(c); if (bars.length < 300) continue
    const e = { macd: stratMacd(bars), hold: bars.map((b) => b.close), hs: stratTimingGold(bars, tHs), cyb: stratTimingGold(bars, tCyb), ma20: stratMa20(bars) }
    const r = { code: c }
    for (const [k, eq] of Object.entries(e)) { const st = k === 'hs' || k === 'cyb' ? 120 : 60; r[k] = { full: btStats(bars, eq, '0000', null, st), ins: btStats(bars, eq, '0000', split, st), oos: btStats(bars, eq, split, null) } }
    const ins = r.macd.ins
    if (ins) { const mid = bars[Math.floor((ins.i0 + ins.i1) / 2)].date; r.half = [btStats(bars, e.macd, '0000', mid, 60), btStats(bars, e.hold, '0000', mid, 60), btStats(bars, e.macd, mid, split), btStats(bars, e.hold, mid, split)] }
    r.oosStart = r.hold.oos ? bars[r.hold.oos.i0].date : null
    rows.push(r)
  }
  const insMacd = rows.filter((r) => macdRule(r.macd.ins, r.hold.ins, r.half))
  const insHs = rows.filter((r) => hsRule(r.hs.ins, r.cyb.ins))
  const oosAll = rows.filter((r) => r.macd.oos && r.hold.oos)
  const rep = (set, key) => { const s = set.filter((r) => r[key].oos && r.hold.oos); const ex = s.map((r) => r[key].oos.annual - r.hold.oos.annual); return { n: s.length, excess: r6(avg(ex)), beat: s.filter((_, i) => ex[i] > 0).length, dd: r6(avg(s.map((r) => r[key].oos.dd))), holdDd: r6(avg(s.map((r) => r.hold.oos.dd))), ann: r6(avg(s.map((r) => r[key].oos.annual))), holdAnn: r6(avg(s.map((r) => r.hold.oos.annual))) } }
  const s = insHs.filter((r) => r.hs.oos && r.cyb.oos)
  return {
    split, n: rows.length, insMacd: insMacd.map((r) => r.code), insHs: insHs.map((r) => r.code),
    macdSel: rep(insMacd, 'macd'), macdRest: rep(oosAll.filter((r) => !insMacd.includes(r)), 'macd'), macdAll: rep(oosAll, 'macd'), ma20All: rep(oosAll, 'ma20'),
    hsSel: rep(insHs, 'hs'), hsAll: rep(oosAll, 'hs'), cybAll: rep(oosAll, 'cyb'),
    hsMinusCybSel: { diff: r6(avg(s.map((r) => r.hs.oos.annual - r.cyb.oos.annual))), better: s.filter((r) => r.hs.oos.annual > r.cyb.oos.annual).length, n: s.length },
    oosStartLate: rows.filter((r) => r.oosStart && (Date.parse(r.oosStart) - Date.parse(split)) / 864e5 > 10).length,
  }
}
const pick = { A: (c) => series[c].q, B: (c) => series[c].P, C: (c) => series[c].S, D: (c) => tencentGaps(series[c].q) }
const t2 = {}
for (const [k, g] of Object.entries(pick)) t2[k] = ['2023-01-01', '2024-01-01', '2024-07-01'].map((sp) => l003(g, sp))
t2.published = {
  '2023-01-01': { macdSel: [0.5, 4, 8], macdRest: [-0.2, 31, 68], macdAll: -0.1, ma20All: -0.5, hsAll: [3.6, 52, 76], cybAll: [3.9, 53, 76], hsSel: [10.7, 3, 4], hsMinusCybSel: [-1.2, 1, 4], ddTiming: [-22, -42], ddMacd: [-31, -42] },
  '2024-01-01': { macdSel: [0.6, 4, 7], macdRest: [-1.1, 28, 69], macdAll: -0.9, ma20All: -0.4, hsAll: [1.7, 47, 76], cybAll: [2.3, 44, 76], hsSel: [9.7, 6, 6], hsMinusCybSel: [1.2, 3, 6], ddTiming: [-20, -39], ddMacd: [-29, -39] },
  '2024-07-01': { macdSel: [0.3, 7, 13], macdRest: [-3.8, 22, 63], macdAll: -3.1, ma20All: -2.7, hsAll: [2.1, 42, 76], cybAll: [2.1, 40, 76], hsSel: [12.2, 3, 3], hsMinusCybSel: [3.6, 2, 3], ddTiming: [-19, -39], ddMacd: [-28, -39] },
}

// =========================================================================== 5. T3 Train 长历史（compute.ts）
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('../train-long-backtests/compute.ts', import.meta.url))],
  bundle: true, platform: 'node', format: 'esm', write: false, logLevel: 'silent',
  define: { 'import.meta.env.PUBLIC_TRAIN_SYNC_ENDPOINT': '""' },
})
const { compute } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`)
const trainSnap = gz(P_IN.trainIn)
const trainRepro = compute(trainSnap)
const trainPub = readJson(P_IN.trainRes)
const trainReproCheck = (() => { const a = trainRepro.items.map(({ yearly, ...x }) => x); return deepDiff(a, trainPub.items) })()
// 冻结快照（东财 fqt=2）与本次新取的后复权是否一致
const hfqVsFresh = { maxAbs: 0, worst: null }
for (const e of trainSnap.entries) {
  if (e.kind !== 'etf') continue
  const fresh = new Map(series[e.code].h.map((b) => [b.date, b]))
  for (const [date, open, high, low, close] of e.bars) { const f = fresh.get(date); const d = f ? Math.max(Math.abs(f.open - open), Math.abs(f.close - close), Math.abs(f.high - high), Math.abs(f.low - low)) : Infinity; if (d > hfqVsFresh.maxAbs) { hfqVsFresh.maxAbs = d; hfqVsFresh.worst = `${e.code} ${date}` } }
}
const swap = (which) => ({ ...trainSnap, entries: trainSnap.entries.map((e) => e.kind !== 'etf' ? e : { ...e, bars: series[e.code][which].map((b) => [b.date, b.open, b.high, b.low, b.close]) }) })
const trainP = compute(swap('P'))
const trainQ = compute(swap('q'))
function trainSummary(out) {
  const res = {}
  for (const w of out.windows) {
    res[w.id] = {}
    for (const full of [false, true]) {
      for (const key of ['hs', 'cyb', 'macd']) {
        const samples = out.items.filter((it) => it.kind === 'etf').flatMap((it) => { const r = it.results[w.id][key]; const covers = !full || w.id === 'all' || (r && r.from <= w.firstSession && r.to >= w.lastSession); return r && covers && r.cagr !== null && r.holdCagr !== null ? [r] : [] })
        res[w.id][(full ? 'full_' : '') + key] = { n: samples.length, annual: r6(med(samples.map((r) => r.cagr * 100))), hold: r6(med(samples.map((r) => r.holdCagr * 100))), dd: r6(med(samples.map((r) => r.mdd * 100))), holdDd: r6(med(samples.map((r) => r.holdMdd * 100))), better: samples.filter((r) => r.cagr > r.holdCagr).length, both: samples.filter((r) => r.cagr > r.holdCagr && r.mdd > r.holdMdd).length }
      }
      const grids = out.items.filter((it) => it.kind === 'etf').map((it) => it.results[w.id].grid).filter(Boolean)
      if (!full) res[w.id].grid = { n: grids.length, pnlMed: r6(med(grids.map((g) => g.pnl))), holdPnlMed: r6(med(grids.map((g) => g.holdPnl))) }
    }
  }
  return res
}
// T3b：Train 优选条件（代理）
function trainSelect(out) {
  const sel = {}
  for (const key of ['hs', 'cyb']) {
    sel[key] = []
    for (const it of out.items.filter((x) => x.kind === 'etf')) {
      const ys = it.yearly.map((y) => y.plans[key]).filter((p) => p && p.sessions >= 120).map((p) => p.total * 100)
      const full = it.results.all[key]
      if (ys.length < 3 || !full || full.cagr == null) continue
      const yearAvg = avg(ys), pos = ys.filter((x) => x > 0).length / ys.length, worst = Math.min(...ys), calmar = full.mdd < 0 ? full.cagr / -full.mdd : null
      if (yearAvg >= 10 && pos >= 0.75 && worst >= -10 && calmar != null && calmar >= 0.5) sel[key].push(it.code)
    }
  }
  return sel
}
const selQ = trainSelect(trainQ), selP = trainSelect(trainP), selH = trainSelect(trainRepro)
const diffSet = (a, b) => ({ onlyFirst: a.filter((x) => !b.includes(x)), onlySecond: b.filter((x) => !a.includes(x)) })
const idx300 = trainSnap.entries.find((e) => e.code === '000300').bars.map(([date, open, high, low, close]) => ({ date, open, close }))
const trainRatioDisagree = {
  hs_hfqVsP: bullDisagree(ratioTiming(idx300, series['510880'].h), ratioTiming(idx300, series['510880'].P)),
  hs_qfqVsP: bullDisagree(ratioTiming(idx300, series['510880'].q), ratioTiming(idx300, series['510880'].P)),
  cyb_hfqVsP: bullDisagree(ratioTiming(series['159915'].h, series['510880'].h), ratioTiming(series['159915'].P, series['510880'].P)),
}
// 用后复权比值的线上页面（/lab/etf-signal-plans、Train 网格详情、Train 提醒 Worker）2026 年起与 P 不一致的日子
const disagreeDates = (a, b, from) => [...a].filter(([d, v]) => d >= from && b.has(d) && b.get(d) !== v).map(([d, v]) => ({ date: d, other: v, P: b.get(d) }))
trainRatioDisagree.recentDates = {
  hs_hfq: disagreeDates(ratioTiming(idx300, series['510880'].h), ratioTiming(idx300, series['510880'].P), '2026-01-01'),
  cyb_hfq: disagreeDates(ratioTiming(series['159915'].h, series['510880'].h), ratioTiming(series['159915'].P, series['510880'].P), '2026-01-01'),
  hs_qfq_shadow: disagreeDates(ratioTiming(series['510300'].q, series['510880'].q), ratioTiming(series['510300'].P, series['510880'].P), '2026-01-01'),
  cyb_qfq_shadow: disagreeDates(ratioTiming(series['159915'].q, series['510880'].q), ratioTiming(series['159915'].P, series['510880'].P), '2026-01-01'),
}
const perEtfShift = (key) => { const a = trainP.items.filter((x) => x.kind === 'etf').map((it) => { const o = trainRepro.items.find((y) => y.code === it.code); const p = it.results.all[key], h = o.results.all[key]; return p && h && p.cagr != null && h.cagr != null ? Math.abs(p.cagr - h.cagr) * 100 : null }).filter((x) => x != null); return { n: a.length, over1: a.filter((x) => x > 1).length, over3: a.filter((x) => x > 3).length, over5: a.filter((x) => x > 5).length, median: r6(med(a)) } }
const t3 = {
  ratioDisagree: trainRatioDisagree, perEtfShift: { hs: perEtfShift('hs'), cyb: perEtfShift('cyb'), macd: perEtfShift('macd') },
  reproCheck: trainReproCheck, hfqVsFresh,
  hfq: trainSummary(trainRepro), P: trainSummary(trainP), qfq: trainSummary(trainQ),
  coverage: { hfq: trainRepro.coverage, P: trainP.coverage, qfq: trainQ.coverage },
  t3b: { qfq: selQ, P: selP, hfq: selH, qfqVsP: { hs: diffSet(selQ.hs, selP.hs), cyb: diffSet(selQ.cyb, selP.cyb) }, hfqVsP: { hs: diffSet(selH.hs, selP.hs), cyb: diffSet(selH.cyb, selP.cyb) } },
  perEtfAll: trainP.items.filter((x) => x.kind === 'etf').map((it) => { const o = trainRepro.items.find((y) => y.code === it.code); const g = (r, k) => (r && r[k] != null ? r6(r[k] * 100) : null); return { code: it.code, name: it.name, hsP: g(it.results.all.hs, 'cagr'), hsH: g(o.results.all.hs, 'cagr'), holdP: g(it.results.all.hs, 'holdCagr'), holdH: g(o.results.all.hs, 'holdCagr'), ddP: g(it.results.all.hs, 'mdd'), ddH: g(o.results.all.hs, 'mdd') } }),
}

// =========================================================================== 6. T4 影子运行实时读数
const shadowDir = root + 'data-raw/etf-timing-shadow/'
const snaps = fs.readdirSync(shadowDir).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort()
const universe = readJson(P_IN.universe).items
const pickState = (r) => ({ holding: r.pos.at(-1) === 1, pending: r.pending ?? null, lastSignal: r.lastSignal ?? null })
const sameState = (a, b) => a.holding === b.holding && a.pending === b.pending && (a.lastSignal?.date ?? null) === (b.lastSignal?.date ?? null) && (a.lastSignal?.side ?? null) === (b.lastSignal?.side ?? null)
function shadowAt(asOf, which) {
  const cut = (c) => series[c][which].filter((b) => b.date <= asOf).filter((b) => b.date >= '2010-01-01')
  const hs = cut('510300'), dv = cut('510880'), cy = cut('159915')
  const tHs = ratioTiming(hs, dv), tCyb = ratioTiming(cy, dv)
  const items = {}
  for (const { code } of universe) {
    const b = cut(code); if (b.length < 150 || b.at(-1).date !== asOf) continue
    items[code] = { hs: pickState(timingGold(b, tHs)), cyb: pickState(timingGold(b, tCyb)) }
  }
  return { timing: { hs300Bull: [...tHs.values()].at(-1), cybBull: [...tCyb.values()].at(-1) }, items }
}
const t4 = { snapshots: [], history: t4History }
for (const f of snaps) {
  const s = readJson(shadowDir + f)
  const Q = shadowAt(s.asOf, 'q'), P = shadowAt(s.asOf, 'P')
  let qVsP = 0, qVsSnap = 0, pVsSnap = 0, n = 0
  const diffs = []
  for (const it of s.items) {
    const a = Q.items[it.code], b = P.items[it.code]; if (!a || !b) continue
    for (const k of ['hs', 'cyb']) {
      n++
      if (!sameState(a[k], b[k])) { qVsP++; diffs.push({ code: it.code, plan: k, Q: a[k], P: b[k], snapshot: it[k] }) }
      if (!sameState(a[k], it[k])) qVsSnap++
      if (!sameState(b[k], it[k])) pVsSnap++
    }
  }
  t4.snapshots.push({ asOf: s.asOf, snapshotTiming: s.timing, Qtiming: Q.timing, Ptiming: P.timing, compared: n, qVsP, qVsSnap, pVsSnap, diffs: diffs.slice(0, 20), holdingP: { hs: Object.values(P.items).filter((x) => x.hs.holding).length, cyb: Object.values(P.items).filter((x) => x.cyb.holding).length }, holdingSnap: s.summary })
}
// 76 只全历史信号（hs 口径）的买卖日期在 Q 与 P 下的差别
{
  const tq = ratioTiming(series['510300'].q, series['510880'].q), tp = ratioTiming(series['510300'].P, series['510880'].P)
  let total = 0, same = 0, since2021 = [0, 0]
  for (const { code } of universe) {
    if (!series[code]) continue
    const run = (bars, t) => { const res = []; const g = timingGold(bars, t); for (let i = 1; i < g.pos.length; i++) if (g.pos[i] !== g.pos[i - 1]) res.push(`${bars[i].date}:${g.pos[i]}`); return res }
    const a = new Set(run(series[code].q, tq)), b = new Set(run(series[code].P, tp))
    for (const x of new Set([...a, ...b])) { total++; if (a.has(x) && b.has(x)) same++; if (x >= '2021') { since2021[1]++; if (a.has(x) && b.has(x)) since2021[0]++ } }
  }
  t4.tradeDates = { total, same, share: r6(same / total), since2021: { total: since2021[1], same: since2021[0], share: r6(since2021[0] / since2021[1]) } }
}
// L-062 并行记录的逐日倍数误差：除息日当天 Q 倍数 C/(Cp−D) 与 P 倍数 (C+D)/Cp
{
  const errs = []
  for (const code of CODES) {
    const { raw, ev } = series[code]
    for (const d of ev.divs) { const C = raw[d.idx].close, Cp = raw[d.idx - 1].close; if (d.ex < '2021-01-01') continue; errs.push(Math.abs(C / (Cp - d.D) - (C + d.D) / Cp) * 1e4) }
  }
  t4.l062DailyErrorBp = { events: errs.length, median: r6(med(errs)), max: r6(Math.max(...errs)) }
}

// =========================================================================== 输出
const out = {
  study: 'L-095', kind: '描述性数据质量审计，0 次试验',
  inputs: Object.fromEntries(Object.entries(P_IN).map(([k, p]) => [k, { path: p.replace(root, ''), sha256: sha(p) }])),
  units: '年化、回撤、收益为百分数；β 为日收益回归斜率',
  eventCheck, K1, K2, K3, extremes, distortion, t1, t2, t3, t4,
}
fs.writeFileSync(here + 'results.json', JSON.stringify(out, null, 1) + '\n')
const f1 = (x) => (x == null ? '—' : (+x).toFixed(2))
console.log('事件核对：E1 不一致', eventCheck.filter((e) => e.e1.mismatches.length || e.e1.extra.length).map((e) => `${e.code}(${e.e1.mismatches.length}/${e.e1.extra.length})`).join(' '))
console.log('事件核对：E2 不一致', eventCheck.filter((e) => e.e2.mismatches.length || e.e2.extra.length).map((e) => `${e.code}(${e.e2.mismatches.length}/${e.e2.extra.length})`).join(' '))
console.log('E3 拆分不一致', eventCheck.flatMap((e) => e.splits.filter((s) => !s.e3ok).map((s) => `${e.code} ${s.date} k=${s.k} kHat=${s.kHat}`)).join('; '))
console.log('T1 复现', JSON.stringify(t1ReproCheck), '快照 vs 新取', JSON.stringify(snapVsFresh))
console.log('T3 复现', JSON.stringify(trainReproCheck), '后复权快照 vs 新取', JSON.stringify(hfqVsFresh))
for (const k of ['all', 'aShare', 'nonA', 'fullFiveYears']) { const a = t1.qfq.fiveYear[k], b = t1.P.fiveYear[k]; console.log(`T1 近五年 ${k} n ${a.n}/${b.n} 规则 ${f1(a.ruleAnnMed)}→${f1(b.ruleAnnMed)} 持有 ${f1(a.holdAnnMed)}→${f1(b.holdAnnMed)} 更高 ${a.higher}→${b.higher} 回撤 ${f1(a.ruleDdMed)}/${f1(a.holdDdMed)}→${f1(b.ruleDdMed)}/${f1(b.holdDdMed)} 更浅 ${a.shallower}→${b.shallower}`) }
for (let i = 0; i < t1.P.periods.length; i++) { const a = t1.qfq.periods[i], b = t1.P.periods[i]; console.log(`T1 ${a.label} n ${a.n}/${b.n} 规则 ${f1(a.ruleAnnMed)}→${f1(b.ruleAnnMed)} 持有 ${f1(a.holdAnnMed)}→${f1(b.holdAnnMed)} 更高 ${a.higher}→${b.higher} 回撤 ${f1(a.ruleDdMed)}/${f1(a.holdDdMed)}→${f1(b.ruleDdMed)}/${f1(b.holdDdMed)}`) }
for (const v of ['A', 'B', 'C', 'D']) for (const r of t2[v]) console.log(`T2 ${v} ${r.split} n${r.n} MACD入选 ${f1(r.macdSel.excess)}(${r.macdSel.beat}/${r.macdSel.n}) 未入选 ${f1(r.macdRest.excess)} 全部 ${f1(r.macdAll.excess)} MA20 ${f1(r.ma20All.excess)} 沪深300择时 ${f1(r.hsAll.excess)}(${r.hsAll.beat}/${r.hsAll.n}) 创业板 ${f1(r.cybAll.excess)}(${r.cybAll.beat}) 入选 ${f1(r.hsSel.excess)}(${r.hsSel.beat}/${r.hsSel.n}) 差 ${f1(r.hsMinusCybSel.diff)}(${r.hsMinusCybSel.better}/${r.hsMinusCybSel.n}) 回撤 ${f1(r.hsAll.dd)}/${f1(r.hsAll.holdDd)} MACD回撤 ${f1(r.macdAll.dd)} 迟起 ${r.oosStartLate}`)
for (const w of ['all', 'since2021', 'five', 'ten', 'recent', 'middle']) for (const k of ['hs', 'full_hs', 'cyb', 'macd']) { const a = t3.hfq[w][k], b = t3.P[w][k]; if (a) console.log(`T3 ${w} ${k} n ${a.n}/${b.n} 策略 ${f1(a.annual)}→${f1(b.annual)} 持有 ${f1(a.hold)}→${f1(b.hold)} 回撤 ${f1(a.dd)}/${f1(a.holdDd)}→${f1(b.dd)}/${f1(b.holdDd)} 同时 ${a.both}→${b.both}`) }
console.log('T3b', JSON.stringify(t3.t3b.qfqVsP), JSON.stringify(t3.t3b.hfqVsP))
for (const s of t4.snapshots) console.log(`T4 ${s.asOf} 快照 ${JSON.stringify(s.snapshotTiming)} Q ${JSON.stringify(s.Qtiming)} P ${JSON.stringify(s.Ptiming)} 比较 ${s.compared} Q≠P ${s.qVsP} Q≠快照 ${s.qVsSnap} P≠快照 ${s.pVsSnap}`)
console.log('T4 买卖日期', JSON.stringify(t4.tradeDates), 'L-062', JSON.stringify(t4.l062DailyErrorBp))
