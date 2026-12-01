// L-122 主实现：右侧 Train 规则（Y1 = 创业板÷红利 + B+KD10）对左侧影子运行规则（L = 沪深300÷红利 + 只认金叉）。口径见 SPEC.md。
// 用法：node docs/research/etf-y1-vs-l-2026-12-01/run.mjs → 同目录 results.json（确定性）。探索 / 描述，不判定；历史统计，不构成投资建议。
// L：scripts/research/etf-strategy-oos/strategies.mjs 原样；Y1 / Kb / Rh1 与 Q2 选法：train/notes-site 的 TS 原样（esbuild 打包，train-entry.ts）。
import fs from 'node:fs'
import zlib from 'node:zlib'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { ratioTiming, timingGold } from '../../../scripts/research/etf-strategy-oos/strategies.mjs'

const here = new URL('.', import.meta.url).pathname
const root = here + '../../../'
const gz = (p) => JSON.parse(zlib.gunzipSync(fs.readFileSync(p)).toString('utf8'))
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')
const med = (a) => { const s = a.filter((x) => x != null && Number.isFinite(x)).sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null }
const avg = (a) => { const s = a.filter((x) => x != null && Number.isFinite(x)); return s.length ? s.reduce((x, y) => x + y, 0) / s.length : null }
const r9 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 1e9) / 1e9)

// ---------------------------------------------------------------- 0. 输入与 SHA（SPEC 第 1 节）
const IN = {
  raw: [root + 'docs/research/etf-adjust-audit-2026-11-30/inputs-raw.json.gz', '4861241a8798840efdd5914c4ad7a3e2cf07c6ed1428e1dd550b056c3e8fa3da'],
  train: [root + 'docs/research/train-long-backtests/inputs.json.gz', 'e5262a575f7886345545bd841af47e5eccc4e252efeac684ca6e956c32da9fbb'],
  l108: [root + 'docs/research/execution-audit-cn-2026-11-30/inputs.json.gz', '5c552982f05df7bd0619bdb135d2dc562c316c4948c59b0665d66595921d2114'],
  strategies: [root + 'scripts/research/etf-strategy-oos/strategies.mjs', '9570a34bd55439245012b9b8bfb2a2143b8d92acb346a301704501bb9edbbb82'],
  kd10: [root + 'train/notes-site/src/lib/kd10-signals.ts', 'dac5741b7b29483381036c6f3e444739cf16548f99185b63488ca730cbb0c429'],
  macd: [root + 'train/notes-site/src/lib/macd-signals.ts', 'fb206f6e7692dda2905eb7a10adc97d0bb2e930b31e30d9bc4e72abb6e3fdd82'],
  plan: [root + 'train/notes-site/src/lib/plan-trades.ts', '510c1cff57433c1e402c53fd10060a374f348c51e2dbabd652a19389c8a7a172'],
  cybList: [root + 'train/src/data/etfMacdGood.json', 'c88e53af1b606a5b992fc87f708489ecf5beb7361962d827d0179e7de3f989e0'],
  hsList: [root + 'train/src/data/etfHs300Timing.json', '87ded7da91970d7ada5f1de5d1cc7ccaa144c44b41c8c8f253a4087ee9cda758'],
  watchList: [root + 'train/src/data/etfWatchPool.json', '7f6bc0da2a8af553cafa54c2fce0bfec5f49185c48b3a6271cc3fae5a05288c5'],
}
for (const [k, [p, h]] of Object.entries(IN)) if (sha(p) !== h) throw new Error(`${k} SHA 不符：${p}`)
const END = '2026-11-27'
const RAW = gz(IN.raw[0])
const TRAIN = gz(IN.train[0])
const L108 = gz(IN.l108[0])
const UNIVERSE = readJson(root + 'scripts/research/etf-strategy-oos/universe.json').items.map((x) => x.code)
const NAMES = Object.fromEntries([...TRAIN.entries.map((e) => [e.code, e.name]), ...readJson(root + 'scripts/research/etf-strategy-oos/universe.json').items.map((x) => [x.code, x.name])])
const LISTS = { cyb: readJson(IN.cybList[0]).items, hs: readJson(IN.hsList[0]).items, watch: readJson(IN.watchList[0]).items }
const BENCH = ['510300', '510880', '159915']
const US = ['159509', '159518', '159529', '159655', '159941', '513290']

// ---------------------------------------------------------------- 1. 比例复权 P（照抄 L-095 audit.mjs events / buildP；去掉只用于审计诊断的 kHat）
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
    const i = onOrAfter(s.date); if (i <= 0) continue
    let j = i, best = Infinity
    for (let x = i; x < Math.min(raw.length, i + 5); x++) { const e = Math.abs(Math.log(raw[x].open * k / raw[x - 1].close)); if (e < best) { best = e; j = x } }
    splits.push({ date: s.date, k, idx: j })
  }
  return { divs, splits }
}
function buildP(raw, ev) {
  const n = raw.length
  const D = new Array(n).fill(0), M = new Array(n).fill(1)
  for (const d of ev.divs) D[d.idx] += d.D
  for (const s of ev.splits) M[s.idx] *= s.k
  const g = new Array(n).fill(1)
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
const P = {}, RAWB = {}
for (const code of Object.keys(RAW.fhsp).sort()) {
  const raw = bars0(code, 0).filter((b) => b.date <= END)
  RAWB[code] = raw
  P[code] = buildP(raw, events(code, raw))
}
const idx300 = TRAIN.entries.find((e) => e.code === '000300').bars.map(([date, open, high, low, close]) => ({ date, open, high, low, close })).filter((b) => b.date <= END)

// ---------------------------------------------------------------- 2. Train 函数（原样打包）
const { outputFiles } = await build({ entryPoints: [fileURLToPath(new URL('./train-entry.ts', import.meta.url))], bundle: true, platform: 'node', format: 'esm', write: false, logLevel: 'silent' })
const TR = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString('base64')}`)

// ---------------------------------------------------------------- 3. 择时
const T = { hs: ratioTiming(P['510300'], P['510880']), cyb: ratioTiming(P['159915'], P['510880']), h1: ratioTiming(idx300, P['510880']) }
const toPoints = (m) => [...m].map(([date, bull]) => ({ date, bull }))
const BULL = Object.fromEntries(Object.entries(T).map(([k, m]) => [k, TR.bullLookup(toPoints(m))]))
// 断言：Train styleRatio 与 ratioTiming 逐日相同（SPEC 第 2 节）
const styleCheck = {}
for (const [k, [a, b]] of Object.entries({ hs: [P['510300'], P['510880']], cyb: [P['159915'], P['510880']], h1: [idx300, P['510880']] })) {
  const sr = TR.styleRatio(a, b).filter((p) => p.bull !== null)
  const m = T[k]; let diff = 0; const dates = []
  for (const p of sr) if (m.get(p.date) !== p.bull) { diff++; if (dates.length < 5) dates.push(p.date) }
  styleCheck[k] = { n: sr.length, nRatio: m.size, diff, dates }
}
const disagree = (a, b, from = '0000') => { let n = 0, d = 0; for (const [date, v] of a) if (date >= from && b.has(date)) { n++; if (b.get(date) !== v) d++ } return { n, differ: d, share: r9(d / n) } }
const timingAgreement = { hs_vs_cyb: disagree(T.hs, T.cyb), hs_vs_cyb_2020: disagree(T.hs, T.cyb, '2020-01-01'), hs_vs_h1: disagree(T.hs, T.h1), hs_vs_h1_2020: disagree(T.hs, T.h1, '2020-01-01'),
  bullShare: Object.fromEntries(Object.entries(T).map(([k, m]) => [k, r9([...m].filter(([d, v]) => d >= '2020-01-01' && v).length / [...m].filter(([d]) => d >= '2020-01-01').length)])) }

// ---------------------------------------------------------------- 4. 记账与成本
const COST = 0.001
// 现实成本（L-108 S1 写法）：佣金 max(0.025%·Q, 5)/Q + 0.001/不复权价/2 + σ20·√(Q/V20)，上限 10%
const sina = {}
for (const [code, rows] of Object.entries(L108.etf)) sina[code] = new Map(rows.filter((r) => r[0] <= END).map((r) => [r[0], { o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] }]))
const realCostStats = { n: 0, fallback: 0, sumBp: 0 }
function realCostFn(code, bars) {
  const s = sina[code]
  const ret = bars.map((b, i) => (i ? b.close / bars[i - 1].close - 1 : NaN))
  return (i, Q, at) => {
    const r = s?.get(bars[i].date)
    if (!r || !(Q > 0)) { realCostStats.n++; realCostStats.fallback++; realCostStats.sumBp += COST * 1e4; return COST }
    const px = at === 'open' ? r.o : r.c
    const prior = []; const amt = []
    for (let j = Math.max(1, i - 20); j < i; j++) { if (Number.isFinite(ret[j])) prior.push(ret[j]); const q = s.get(bars[j].date); if (q && q.v > 0) amt.push(q.v * (q.h + q.l + q.c) / 3) }
    const m = prior.length ? prior.reduce((a, b) => a + b, 0) / prior.length : 0
    const sigma = prior.length >= 2 ? Math.sqrt(prior.reduce((a, b) => a + (b - m) ** 2, 0) / (prior.length - 1)) : 0
    const adv = amt.length ? amt.reduce((a, b) => a + b, 0) / amt.length : 0
    const imp = adv > 0 ? Math.min(sigma * Math.sqrt(Q / adv), 0.1) : 0.1
    const c = Math.max(0.00025 * Q, 5) / Q + 0.5 * 0.001 / px + imp
    realCostStats.n++; realCostStats.sumBp += c * 1e4
    return c
  }
}
/** 信号列表 → 逐日权益（SPEC 第 2 节统一记账）。costFn(i, Q元, 'open'|'close') 返回单边成本比例；默认 0.1% */
function equityFromSignals(bars, signals, { cost = () => COST, size = 1e5 } = {}) {
  const at = new Map(bars.map((b, i) => [b.date, i]))
  const byI = new Map(); for (const s of signals) { const i = at.get(s.date); if (i == null) throw new Error('信号日期不在日线里'); if (!byI.has(i)) byI.set(i, []); byI.get(i).push(s) }
  let cash = 1, units = 0; const eq = new Array(bars.length), pos = new Array(bars.length), buys = []
  for (let i = 0; i < bars.length; i++) {
    for (const s of byI.get(i) ?? []) {
      const where = s.price === bars[i].open && !(s.side === 'sell' && s.signalDate === s.date) ? 'open' : 'close'
      if (s.side === 'buy' && !units) { const c = cost(i, cash * size, where); units = cash * (1 - c) / s.price; cash = 0; buys.push(i) }
      else if (s.side === 'sell' && units) { const c = cost(i, units * s.price * size, where); cash = units * s.price * (1 - c); units = 0 }
    }
    eq[i] = units ? units * bars[i].close : cash; pos[i] = units ? 1 : 0
  }
  return { eq, pos, buys }
}
/** S-next：当日收盘卖 → 下一根开盘卖（最后一根无下一根时保持原样） */
function sellNextOpen(bars, signals) {
  const at = new Map(bars.map((b, i) => [b.date, i]))
  return signals.map((s) => { if (s.side !== 'sell' || s.signalDate !== s.date) return s; const i = at.get(s.date); return i + 1 < bars.length ? { ...s, date: bars[i + 1].date, price: bars[i + 1].open } : s })
}
const sigL = (bars, bull) => TR.macdCloseSignals(bars, { bull }).signals
const sigK = (bars, bull) => TR.kd10Signals(bars, bull).signals
function runCell(code, cell, variant = 'base') {
  const bars = P[code]
  const isK = cell === 'Y1' || cell === 'Kb'
  const bull = { L: BULL.hs, La: BULL.cyb, Y1: BULL.cyb, Kb: BULL.hs, Rh1: BULL.h1 }[cell]
  if (variant === 'base' && (cell === 'L' || cell === 'La')) {
    const r = timingGold(bars, cell === 'L' ? T.hs : T.cyb)
    const buys = []; for (let i = 1; i < r.pos.length; i++) if (r.pos[i] && !r.pos[i - 1]) buys.push(i)
    return { eq: r.eq, pos: r.pos, buys }
  }
  let sig = isK ? sigK(bars, bull) : sigL(bars, bull)
  if (variant === 'next') sig = sellNextOpen(bars, sig)
  const opt = variant === 'cost2' ? { cost: () => 0.002 } : variant === 'real' ? { cost: realCostFn(code, bars) } : {}
  return equityFromSignals(bars, sig, opt)
}
const holdRun = (code) => ({ eq: P[code].map((b) => b.close), pos: P[code].map(() => 1), buys: [] })

// 一致性核对：macdCloseSignals 记账 = timingGold（同一条 L 规则）
const engineCheck = { codes: 0, maxRel: 0, worst: null, posDiff: 0 }
for (const code of UNIVERSE) {
  const a = timingGold(P[code], T.hs), b = equityFromSignals(P[code], sigL(P[code], BULL.hs))
  engineCheck.codes++
  for (let i = 0; i < a.eq.length; i++) { const d = Math.abs(a.eq[i] / b.eq[i] - 1); if (d > engineCheck.maxRel) { engineCheck.maxRel = d; engineCheck.worst = `${code} ${P[code][i].date}` } if (a.pos[i] !== b.pos[i]) engineCheck.posDiff++ }
}

// ---------------------------------------------------------------- 5. 统计
const years = (a, b) => (Date.parse(b) - Date.parse(a)) / (365.25 * 864e5)
function stats(bars, run, i0, i1) {
  const y = years(bars[i0].date, bars[i1].date)
  const ret = run.eq[i1] / run.eq[i0]
  let peak = -Infinity, dd = 0, inm = 0
  for (let i = i0; i <= i1; i++) { peak = Math.max(peak, run.eq[i]); dd = Math.min(dd, run.eq[i] / peak - 1); if (i > i0) inm += run.pos[i] }
  const annual = (ret ** (1 / y) - 1) * 100
  const nb = run.buys.filter((i) => i > i0 && i <= i1).length
  return { from: bars[i0].date, to: bars[i1].date, years: y, annual, dd: dd * 100, calmar: dd < 0 ? annual / (-dd * 100) : null, inMarket: inm / (i1 - i0), buysPerYear: nb / y }
}
/** 窗口下标：mode 'full' 从第 121 根；'complete' 要求第 121 根 ≤ 起点；'late' 后上市也计入。不足 244 根返回 null */
function bounds(code, start, mode) {
  const bars = P[code]; const i1 = bars.length - 1
  if (bars.length <= 120) return null
  let i0
  if (mode === 'full') i0 = 120
  else {
    const k = bars.findIndex((b) => b.date >= start); if (k < 0) return null
    if (mode === 'complete' && bars[120].date > start) return null
    i0 = Math.max(k, 120)
  }
  return i1 - i0 + 1 >= 244 ? [i0, i1] : null
}
const CELLS = ['H', 'L', 'Y1', 'La', 'Kb']
const runs = {}
const getRun = (code, cell, variant = 'base') => { const k = `${code}|${cell}|${variant}`; if (!runs[k]) runs[k] = cell === 'H' ? holdRun(code) : runCell(code, cell, variant); return runs[k] }

const WINDOWS = { W_full: [null, 'full'], W2020: ['2020-01-02', 'complete'], W2023: ['2023-01-03', 'complete'], W2020_late: ['2020-01-02', 'late'], W2023_late: ['2023-01-03', 'late'] }
function perEtf(codes, cells, window, variant = 'base') {
  const [start, mode] = WINDOWS[window] ?? window
  const out = {}
  for (const code of codes) {
    const b = bounds(code, start, mode); if (!b) continue
    out[code] = Object.fromEntries(cells.map((c) => [c, stats(P[code], getRun(code, c, c === 'H' ? 'base' : variant), b[0], b[1])]))
  }
  return out
}
const pairDiff = (rows, a, b) => {
  const xs = Object.values(rows)
  const dA = xs.map((r) => r[a].annual - r[b].annual), dD = xs.map((r) => r[a].dd - r[b].dd), dC = xs.map((r) => (r[a].calmar ?? 0) - (r[b].calmar ?? 0))
  return { n: xs.length, annualMed: r9(med(dA)), annualMean: r9(avg(dA)), ddMed: r9(med(dD)), ddMean: r9(avg(dD)), calmarMed: r9(med(dC)), annualHigher: dA.filter((x) => x > 0).length, ddShallower: dD.filter((x) => x > 0).length }
}
const summarize = (rows, cells) => Object.fromEntries(cells.map((c) => {
  const xs = Object.values(rows).map((r) => r[c]); const h = Object.values(rows).map((r) => r.H)
  const pick = (k) => xs.map((x) => x[k])
  return [c, { n: xs.length, annualMed: r9(med(pick('annual'))), annualMean: r9(avg(pick('annual'))), ddMed: r9(med(pick('dd'))), ddMean: r9(avg(pick('dd'))), calmarMed: r9(med(pick('calmar'))), inMarketMed: r9(med(pick('inMarket'))), inMarketMean: r9(avg(pick('inMarket'))), buysPerYearMed: r9(med(pick('buysPerYear'))), buysPerYearMean: r9(avg(pick('buysPerYear'))),
    beatHold: h ? xs.filter((x, i) => x.annual > h[i].annual).length : null, ddBetterThanHold: h ? xs.filter((x, i) => x.dd > h[i].dd).length : null }]
}))
// 组合：fixed = 期初等额、不再平衡；dynamic = 逐日等权（已过窗口起点下标的成员），minMembers 起算
function portfolio(codes, cell, window, { kind = 'fixed', variant = 'base', minMembers = 1, cellOf = null } = {}) {
  const [start, mode] = WINDOWS[window] ?? window
  const mem = codes.map((code) => ({ code, b: bounds(code, start, mode), cell: cellOf ? cellOf(code) : cell })).filter((m) => m.b)
  if (!mem.length) return null
  for (const m of mem) { m.run = getRun(m.code, m.cell, m.cell === 'H' ? 'base' : variant); m.at = new Map(P[m.code].map((b, i) => [b.date, i])) }
  const dates = [...new Set(mem.flatMap((m) => P[m.code].slice(m.b[0], m.b[1] + 1).map((b) => b.date)))].sort()
  const nav = []
  if (kind === 'fixed') {
    const last = mem.map((m) => 1)
    for (const d of dates) { mem.forEach((m, k) => { const i = m.at.get(d); if (i != null && i >= m.b[0]) last[k] = m.run.eq[i] / m.run.eq[m.b[0]] }); nav.push(avg(last)) }
  } else {
    let v = 1; let started = false
    for (const d of dates) {
      const rs = []
      for (const m of mem) { const i = m.at.get(d); if (i != null && i > m.b[0] && i <= m.b[1]) rs.push(m.run.eq[i] / m.run.eq[i - 1] - 1) }
      const active = mem.filter((m) => { const i = m.at.get(d); return i != null && i >= m.b[0] }).length
      if (!started) { if (active >= minMembers) { started = true; nav.push({ d, v }) } continue }
      v *= 1 + (rs.length ? avg(rs) : 0); nav.push({ d, v })
    }
  }
  const pts = kind === 'fixed' ? dates.map((d, k) => ({ d, v: nav[k] })) : nav
  if (pts.length < 2) return null
  let peak = -Infinity, dd = 0; for (const p of pts) { peak = Math.max(peak, p.v); dd = Math.min(dd, p.v / peak - 1) }
  const y = years(pts[0].d, pts.at(-1).d); const annual = ((pts.at(-1).v / pts[0].v) ** (1 / y) - 1) * 100
  // 补充报告项（CLARIFY-1）：组合逐自然年收益（上年末 → 本年末；起始年从首日起）
  const yearly = {}; let base = pts[0].v
  for (let k = 0; k < pts.length; k++) { const yr = pts[k].d.slice(0, 4); if (k === pts.length - 1 || pts[k + 1].d.slice(0, 4) !== yr) { yearly[yr] = r9((pts[k].v / base - 1) * 100); base = pts[k].v } }
  return { members: mem.length, from: pts[0].d, to: pts.at(-1).d, annual: r9(annual), dd: r9(dd * 100), calmar: r9(dd < 0 ? annual / (-dd * 100) : null), yearly }
}
const verdictOf = (d) => {
  if (d.annualMed >= 1 && d.ddMed >= -2 && d.annualHigher >= 0.6 * d.n) return 'Y1 更好'
  if (d.annualMed <= -1 || (d.ddMed <= -3 && d.annualMed < 1)) return 'Y1 更差'
  return '无实质差别'
}

// ---------------------------------------------------------------- 6. Q1
const PAIRS = [['Y1', 'L'], ['La', 'L'], ['Kb', 'L'], ['Y1', 'La'], ['Y1', 'Kb'], ['L', 'H'], ['Y1', 'H']]
const q1 = {}
const rnd = (o) => JSON.parse(JSON.stringify(o, (k, v) => (typeof v === 'number' ? r9(v) : v)))
for (const w of Object.keys(WINDOWS)) {
  const rows = perEtf(UNIVERSE, CELLS, w)
  const ptf = Object.fromEntries(CELLS.map((c) => [c, w === 'W_full' ? portfolio(UNIVERSE, c, w, { kind: 'dynamic', minMembers: 10 }) : w.endsWith('_late') ? portfolio(UNIVERSE, c, w, { kind: 'dynamic' }) : portfolio(UNIVERSE, c, w, { kind: 'fixed' })]))
  const diffs = Object.fromEntries(PAIRS.map(([a, b]) => [`${a}-${b}`, pairDiff(rows, a, b)]))
  q1[w] = { n: Object.keys(rows).length, summary: summarize(rows, CELLS), diffs, portfolio: ptf, verdict: w.endsWith('_late') ? null : verdictOf(diffs['Y1-L']), perEtf: rnd(rows) }
}
const vs = ['W_full', 'W2020', 'W2023'].map((w) => q1[w].verdict)
const overall = (() => { for (const v of ['Y1 更好', 'Y1 更差', '无实质差别']) { const k = vs.filter((x) => x === v).length; const opp = v === 'Y1 更好' ? 'Y1 更差' : v === 'Y1 更差' ? 'Y1 更好' : null; if (k >= 2 && !vs.includes(opp)) return v } return '无实质差别（随时段变化）' })()
// 敏感性（L 与 Y1）
const sens = {}
for (const variant of ['next', 'cost2', 'real']) {
  sens[variant] = {}
  for (const w of ['W_full', 'W2020', 'W2023']) {
    const rows = perEtf(UNIVERSE, ['H', 'L', 'Y1'], w, variant)
    sens[variant][w] = { n: Object.keys(rows).length, summary: summarize(rows, ['L', 'Y1']), diffs: { 'Y1-L': pairDiff(rows, 'Y1', 'L') }, verdict: verdictOf(pairDiff(rows, 'Y1', 'L')),
      portfolio: Object.fromEntries(['L', 'Y1'].map((c) => [c, w === 'W_full' ? portfolio(UNIVERSE, c, w, { kind: 'dynamic', minMembers: 10, variant }) : portfolio(UNIVERSE, c, w, { kind: 'fixed', variant })])),
      perEtf: Object.fromEntries(Object.entries(rows).map(([c, r]) => [c, { L: { annual: r9(r.L.annual), dd: r9(r.L.dd) }, Y1: { annual: r9(r.Y1.annual), dd: r9(r.Y1.dd) } }])) }
  }
}
sens.realCost = { trades: realCostStats.n, fallback: realCostStats.fallback, avgBp: r9(realCostStats.sumBp / realCostStats.n) }

// ---------------------------------------------------------------- 7. Q2
const POOL = Object.keys(RAW.fhsp).filter((c) => !BENCH.includes(c) && !US.includes(c)).sort()
const planBull = { cyb: BULL.cyb, hs: BULL.h1 }
const ruleOfPlan = { cyb: 'Y1', hs: 'Rh1' }
const getRun2 = (code, cell) => { const k = `${code}|${cell}|base`; if (!runs[k]) runs[k] = cell === 'H' ? holdRun(code) : runCell(code, cell, 'base'); return runs[k] }
/** 名单 json 选法（SPEC 第 4 节 (b)），只用 cut 之前（不含）的日线 */
function select(cut, inclusive = false) {
  const rows = []
  for (const code of POOL) {
    const bars = P[code].filter((b) => (inclusive ? b.date <= cut : b.date < cut))
    if (bars.length < 121) continue
    const ev = {}
    for (const key of ['cyb', 'hs']) {
      const yr = TR.backtestPlanYearly(key, bars, planBull[key], { closedOnly: true })
      const full = TR.backtestPlan(key, bars, planBull[key], undefined, { closedOnly: true })
      const ys = yr.map((y) => y.result.total * 100)
      const n = ys.length, a = n ? avg(ys) : null, pos = n ? ys.filter((x) => x > 0).length / n : null, worst = n ? Math.min(...ys) : null
      const sd = n ? Math.sqrt(ys.reduce((s, x) => s + (x - a) ** 2, 0) / n) : null
      const calmar = full?.calmar ?? null, cagr = full?.cagr != null ? full.cagr * 100 : null, mdd = full ? full.mdd * 100 : null
      const c = [n >= 3, a != null && a >= 10, pos != null && pos >= 0.75, worst != null && worst >= -10, calmar != null && calmar >= 0.5]
      const main = c.every(Boolean), supp = !main && c.filter(Boolean).length === 4 && c[1] && calmar >= 0.7
      ev[key] = { n, avg: a, pos, worst, sd, calmar, cagr, mdd, main, supp, selected: n > 0 && (main || supp), triple: c[1] && c[3] && c[4] }
    }
    const { cyb, hs } = ev
    let plan = null, why = null
    if (cyb.selected && !hs.selected) { plan = 'cyb'; why = 'only' } else if (hs.selected && !cyb.selected) { plan = 'hs'; why = 'only' }
    else if (cyb.selected && hs.selected) {
      const cmp = () => {
        if (Math.abs(cyb.avg - hs.avg) >= 1) return [cyb.avg > hs.avg ? 'cyb' : 'hs', '①']
        if (cyb.cagr != null && hs.cagr != null && Math.abs(cyb.cagr - hs.cagr) >= 1) return [cyb.cagr > hs.cagr ? 'cyb' : 'hs', '②']
        if (cyb.pos !== hs.pos) return [cyb.pos > hs.pos ? 'cyb' : 'hs', '③']
        if (Math.abs(cyb.sd - hs.sd) >= 1) return [cyb.sd < hs.sd ? 'cyb' : 'hs', '③σ']
        return [cyb.mdd >= hs.mdd ? 'cyb' : 'hs', '④']
      }
      if (cyb.triple && hs.triple) [plan, why] = cmp()
      else if (cyb.main !== hs.main) [plan, why] = [cyb.main ? 'cyb' : 'hs', 'main']
      else [plan, why] = cmp()
    }
    if (plan) rows.push({ code, name: NAMES[code], plan, why, cyb: rnd(cyb), hs: rnd(hs) })
  }
  return rows
}
function systemStats(list, window, cellOf) {
  const codes = list.map((x) => x.code)
  const per = {}
  const [start] = window
  for (const code of codes) { const b = bounds(code, start, start ? 'late' : 'full'); if (!b) continue; per[code] = stats(P[code], getRun2(code, cellOf(code)), b[0], b[1]); per[code].H = stats(P[code], getRun2(code, 'H'), b[0], b[1]) }
  const xs = Object.values(per)
  return { n: xs.length, annualMean: r9(avg(xs.map((x) => x.annual))), annualMed: r9(med(xs.map((x) => x.annual))), excessMean: r9(avg(xs.map((x) => x.annual - x.H.annual))), excessMed: r9(med(xs.map((x) => x.annual - x.H.annual))), beatHold: xs.filter((x) => x.annual > x.H.annual).length,
    ddMean: r9(avg(xs.map((x) => x.dd))), ddMed: r9(med(xs.map((x) => x.dd))), calmarMed: r9(med(xs.map((x) => x.calmar))), holdAnnualMean: r9(avg(xs.map((x) => x.H.annual))), holdDdMean: r9(avg(xs.map((x) => x.H.dd))),
    portfolio: portfolio(codes, null, [start, start ? 'late' : 'full'], { kind: 'dynamic', cellOf }), perEtf: Object.fromEntries(Object.entries(per).map(([c, x]) => [c, { annual: r9(x.annual), dd: r9(x.dd), hold: r9(x.H.annual) }])) }
}
const Q2W = { W2023: ['2023-01-03'], W2024: ['2024-01-02'], W2024H2: ['2024-07-01'], W2020: ['2020-01-02'], W_full: [null] }
const deployed = [...LISTS.cyb.map((x) => ({ code: x.code, plan: 'cyb', group: 'cyb' })), ...LISTS.hs.map((x) => ({ code: x.code, plan: 'hs', group: 'hs' })), ...LISTS.watch.map((x) => ({ code: x.code, plan: x.plan, group: 'watch' }))]
const deployed24 = deployed.filter((x) => x.group !== 'watch')
const planOf = (list) => { const m = new Map(list.map((x) => [x.code, x.plan])); return (c) => ruleOfPlan[m.get(c)] }
const left = UNIVERSE.map((code) => ({ code }))
const q2a = {}
for (const [w, win] of Object.entries(Q2W)) {
  q2a[w] = {
    left_L: systemStats(left, win, () => 'L'), left_H: systemStats(left, win, () => 'H'),
    right36: systemStats(deployed, win, planOf(deployed)), right24: systemStats(deployed24, win, planOf(deployed24)),
    cur36_L: systemStats(deployed, win, () => 'L'), cur36_Y1: systemStats(deployed, win, () => 'Y1'), cur36_H: systemStats(deployed, win, () => 'H'),
    cur24_L: systemStats(deployed24, win, () => 'L'), cur24_Y1: systemStats(deployed24, win, () => 'Y1'), cur24_H: systemStats(deployed24, win, () => 'H'),
  }
}
// 选法实现核对：2026-11-18 及以前重跑，与朋友名单重合
const reSel = select('2026-11-18', true)
const friendSet = { cyb: LISTS.cyb.map((x) => x.code), hs: LISTS.hs.map((x) => x.code) }
const reproCheck = { selected: reSel.length, cyb: reSel.filter((x) => x.plan === 'cyb').map((x) => x.code), hs: reSel.filter((x) => x.plan === 'hs').map((x) => x.code) }
reproCheck.overlap = { cyb: reproCheck.cyb.filter((c) => friendSet.cyb.includes(c)).length, hs: reproCheck.hs.filter((c) => friendSet.hs.includes(c)).length, anyGroup: reSel.filter((x) => friendSet.cyb.includes(x.code) || friendSet.hs.includes(x.code)).length, friendTotal: 24, friendInPool: [...friendSet.cyb, ...friendSet.hs].filter((c) => POOL.includes(c)).length }
reproCheck.friendMissed = [...friendSet.cyb, ...friendSet.hs].filter((c) => !reSel.some((x) => x.code === c))
reproCheck.groupMatch = reSel.filter((x) => (x.plan === 'cyb' && friendSet.cyb.includes(x.code)) || (x.plan === 'hs' && friendSet.hs.includes(x.code))).length
const q2b = {}
for (const [S, w] of [['2023-01-01', 'W2023'], ['2024-01-01', 'W2024'], ['2024-07-01', 'W2024H2']]) {
  const sel = select(S); const win = Q2W[w]
  q2b[S] = { list: sel.map(({ code, name, plan, why }) => ({ code, name, plan, why })), nCyb: sel.filter((x) => x.plan === 'cyb').length, nHs: sel.filter((x) => x.plan === 'hs').length,
    right: sel.length ? systemStats(sel, win, planOf(sel)) : null, sel_L: sel.length ? systemStats(sel, win, () => 'L') : null, sel_Y1: sel.length ? systemStats(sel, win, () => 'Y1') : null, sel_H: sel.length ? systemStats(sel, win, () => 'H') : null,
    left_L: systemStats(left, win, () => 'L'), left_H: systemStats(left, win, () => 'H'), detail: sel }
}

// ---------------------------------------------------------------- 8. 输出
const out = {
  study: 'L-122', kind: '探索，不判定', end: END, freeze: '52e4acbde',
  inputs: Object.fromEntries(Object.entries(IN).map(([k, [p, h]]) => [k, { path: p.replace(root, ''), sha256: h }])),
  checks: { styleRatio: styleCheck, engineCheck: { ...engineCheck, maxRel: engineCheck.maxRel }, timingAgreement, universe: UNIVERSE.length, pool: POOL.length },
  q1: Object.fromEntries(Object.entries(q1).map(([w, v]) => [w, rnd(v)])), q1Overall: overall, q1Verdicts: vs, sens: rnd(sens),
  q2: { deployed: rnd(q2a), reproCheck, oos: rnd(q2b) },
}
fs.writeFileSync(here + 'results.json', JSON.stringify(out) + '\n')
const f = (x) => (x == null ? '—' : x.toFixed(2))
for (const w of Object.keys(WINDOWS)) {
  const s = q1[w].summary, d = q1[w].diffs['Y1-L']
  console.log(w, 'n', q1[w].n, CELLS.map((c) => `${c} ${f(s[c].annualMed)}/${f(s[c].ddMed)}`).join(' | '), '| Y1-L', f(d.annualMed), f(d.ddMed), `${d.annualHigher}/${d.n}`, q1[w].verdict ?? '')
  console.log('   ptf', CELLS.map((c) => `${c} ${f(q1[w].portfolio[c]?.annual)}/${f(q1[w].portfolio[c]?.dd)}`).join(' | '))
}
console.log('overall', overall, vs, 'engineCheck', engineCheck, 'styleCheck', JSON.stringify(styleCheck))
console.log('repro', JSON.stringify(reproCheck))
