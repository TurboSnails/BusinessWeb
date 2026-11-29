// L-062 主实现：「择时 + 只认金叉」空仓时改持红利低波（H20269）——探索性描述。严格按冻结的 SPEC.md（68e2ca1c）；
// SPEC 没写死的读法见 CLARIFY-1.md（算数之前写下）。**探索，不产生「通过 / 不通过」。**
// 信号与成交引擎直接 import 自 scripts/research/etf-strategy-oos/strategies.mjs（L-056 用的同一份，运行时校验 SHA-256），不复制、不改写。
// 输入三份（均校验 SHA-256）：L-056 inputs-clean.json、L-018 inputs.json、本目录 inputs-extra.json（H20269 全史 + 2026-11 尾段，fetch.mjs 生成）。
// 用法（仓库根目录）：node docs/research/etf-timing-lowvol-2026-11-29/run.mjs  → 写出同目录 results.json（确定性，无随机数、无时间戳）
import fs from 'node:fs'
import crypto from 'node:crypto'
import path from 'node:path'

const HERE = path.dirname(new URL(import.meta.url).pathname)
const ROOT = path.resolve(HERE, '../../..')
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex')
const fail = (m) => { throw new Error('断言失败：' + m) }

// ---------- 输入与校验 ----------
const FILES = {
  strategies: ['scripts/research/etf-strategy-oos/strategies.mjs', '9570a34bd55439245012b9b8bfb2a2143b8d92acb346a301704501bb9edbbb82'],
  l056InputsClean: ['docs/research/etf-timing-confirm-2005-2026-11-28/inputs-clean.json', '353b80a5b6f2b8c0091608b89149b2abfa5a53a70eb94054a8ed06a8fbd34cb0'],
  l018Inputs: ['docs/research/etf-volume-2026-11-25/inputs.json', '3f1836349d6a1566e58c85f9d5c987514db71c9ea2f83d7b909bbbf83294e8e5'],
  inputsExtra: ['docs/research/etf-timing-lowvol-2026-11-29/inputs-extra.json', '8d8b98b0ea89092ae82bcde88d8db2d2b0d785b0756b30af057c93afc841a4df'],
}
const inputs = {}, bufs = {}
for (const [k, [file, want]] of Object.entries(FILES)) {
  bufs[k] = fs.readFileSync(path.join(ROOT, file))
  const got = sha256(bufs[k])
  if (got !== want) fail(`${file} SHA-256 不符：${got}`)
  inputs[k] = { file, sha256: got }
}
const { ratioTiming, timingGold, windowStats, COST } = await import(path.join(ROOT, FILES.strategies[0]))
if (COST !== 0.001) fail('COST')

const TARGETS = ['H00300', 'H00905', 'H00852', 'H00016', 'H00922', 'H00986', 'H00987', 'H00988', 'H00989', 'H00990', 'H00991', 'H00992', 'H00993', 'H00994', 'H00995']
const TIMING = ['000300', '000922']
const WINDOWS = { A: ['2006-01-04', '2010-12-31'], B: ['2011-01-04', '2026-11-27'], ALL: ['2006-01-04', '2026-11-27'] }
const CRASHES = { 2008: ['2007-10-16', '2008-11-04'], 2015: ['2015-06-08', '2016-01-28'], 2018: ['2018-01-24', '2019-01-03'], '2021-24': ['2021-02-10', '2024-02-02'] }
const CRASH_KEYS = ['2008', '2015', '2018', '2021-24']
const FAKE = new Set(['2012-01-01', '2016-01-01', '2020-01-01', '2024-01-01']) // L-018 分段取数的假行（非交易日、收盘复制下一交易日）
const A_END = '2010-12-31', L018_END = '2026-11-25', END = '2026-11-27'

// ---------- 拼接 2004-12-31 至 2026-11-27 的连续序列（CLARIFY 第 1 条） ----------
const CLEAN = JSON.parse(bufs.l056InputsClean).series
const L018 = JSON.parse(bufs.l018Inputs)
const EXTRA = JSON.parse(bufs.inputsExtra)
const closes = {}
for (const code of [...TIMING, ...TARGETS]) {
  const src = (L018.targets[code] ?? L018.timing[code]).rows
  // 断言：L-018 在 2004-12-31..2010-12-31 与 L-056 inputs-clean 逐值相同
  const a = CLEAN[code], b = src.filter(([d]) => d >= '2004-12-31' && d <= A_END && d !== '2008-01-01')
  if (a.length !== b.length || a.some(([d, c], i) => d !== b[i][0] || c !== b[i][1])) fail(`${code} L-018 与 inputs-clean 在 2010 年以前不一致`)
  const mid = src.filter(([d]) => d > A_END && d <= L018_END && !FAKE.has(d)).map(([d, c]) => [d, c])
  // 断言：尾段与 L-018 重叠的日子逐值相同
  const tail = EXTRA.tail.series[code], midMap = new Map(mid)
  for (const [d, c] of tail) if (d <= L018_END && midMap.get(d) !== c) fail(`${code} 尾段 ${d} 与 L-018 不一致`)
  const rows = [...a, ...mid, ...tail.filter(([d]) => d > L018_END && d <= END)]
  for (let i = 1; i < rows.length; i++) if (!(rows[i][0] > rows[i - 1][0])) fail(`${code} 日期不递增 ${rows[i][0]}`)
  if (rows.at(-1)[0] !== END) fail(`${code} 末日不是 ${END}`)
  closes[code] = rows
}
const toBars = (rows) => rows.map(([date, close]) => ({ date, open: close, high: close, low: close, close }))
const BARS = Object.fromEntries(Object.entries(closes).map(([c, rows]) => [c, toBars(rows)]))
const cal = BARS.H00300.map((b) => b.date)
for (const c of [...TARGETS, '000922']) if (BARS[c].map((b) => b.date).join() !== cal.join()) fail(`${c} 交易日历不同`)
{ // 000300 价格版只少 2018-06-18（CLARIFY 第 2 条）
  const s = new Set(BARS['000300'].map((b) => b.date)); const miss = cal.filter((d) => !s.has(d))
  if (miss.join() !== '2018-06-18' || BARS['000300'].length !== cal.length - 1) fail('000300 缺日与预期不符：' + miss.join())
}
// 红利低波：日历必须与标的在 2005-12-30 之后完全相同
const LV_ROWS = EXTRA.lowvol.rows
const LV0 = cal.indexOf(LV_ROWS[0][0]) // 2005-12-30
if (LV_ROWS[0][0] !== '2005-12-30' || LV0 < 0) fail('H20269 首日')
if (LV_ROWS.map((r) => r[0]).join() !== cal.slice(LV0).join()) fail('H20269 交易日历与标的不同')
const N = cal.length
const idx = (d) => { const i = cal.indexOf(d); if (i < 0) fail(`日期 ${d} 不是交易日`); return i }
for (const w of [...Object.values(WINDOWS), ...Object.values(CRASHES)]) { idx(w[0]); idx(w[1]) } // CLARIFY 第 3 条
if (cal[120] !== '2005-07-06') fail('预热结束日')

// ---------- 工具（统计口径取自 L-056 run.mjs，CLARIFY 第 9、12 条） ----------
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length
const median = (a) => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2 }
function volOf(eq, i0, i1) { const x = []; for (let i = i0 + 1; i <= i1; i++) x.push(eq[i] / eq[i - 1] - 1); const mu = mean(x); return Math.sqrt(x.reduce((a, b) => a + (b - mu) ** 2, 0) / (x.length - 1)) * Math.sqrt(252) * 100 }
const kOf = (pos, i0, i1) => { let s = 0; for (let i = i0 + 1; i <= i1; i++) s += pos[i - 1]; return s / (i1 - i0) }
const BAR_DATES = cal.map((date) => ({ date }))
const ws = (eq, [a, b]) => windowStats(BAR_DATES, eq, a, b)
const stat = (eq, w) => { const s = ws(eq, w); return { annual: s.annual, dd: s.dd, vol: volOf(eq, idx(w[0]), idx(w[1])) } }
const within = (c, w) => c[0] >= w[0] && c[1] <= w[1]

/** 红利低波点位（i < LV0 为 null）；fee = 每年持有成本，按交易日扣 fee/252（CLARIFY 第 17 条） */
function lowvolLevels(fee) {
  const lv = new Array(N).fill(null); lv[LV0] = LV_ROWS[0][1]
  for (let i = LV0 + 1; i < N; i++) lv[i] = lv[i - 1] * (LV_ROWS[i - LV0][1] / LV_ROWS[i - LV0 - 1][1] - fee / 252)
  if (fee === 0) for (let i = LV0; i < N; i++) lv[i] = LV_ROWS[i - LV0][1] // 不扣费时直接用原点位，避免累乘误差
  return lv
}
/** R-LV 净值：由 R0 的持仓序列重建（CLARIFY 第 5–7 条）。c = 每一侧的成本。 */
function rlvEq(hold, pos, lv, c) {
  const eq = new Array(N).fill(1)
  for (let i = 1; i < N; i++) {
    let v = eq[i - 1]
    if (pos[i - 1]) v *= hold[i] / hold[i - 1]
    else if (i > LV0) v *= lv[i] / lv[i - 1]
    if (pos[i] !== pos[i - 1]) v *= i > LV0 ? (1 - c) ** 2 : 1 - c // 2005-12-30 及以前：对手方是现金，只计一侧
    if (i === LV0 && !pos[i]) v *= 1 - c // 2005-12-30 收盘建仓红利低波
    eq[i] = v
  }
  return eq
}
/** R0 由持仓重建（现金 0），只用于自检 timingGold 的净值 */
function r0FromPos(hold, pos) { const eq = new Array(N).fill(1); for (let i = 1; i < N; i++) { let v = eq[i - 1] * (pos[i - 1] ? hold[i] / hold[i - 1] : 1); if (pos[i] !== pos[i - 1]) v *= 1 - COST; eq[i] = v } return eq }
/** 同仓位静态混合 S：窗口首日收盘 k : (1−k)，每个自然月第一个交易日收盘调回，不计成本（CLARIFY 第 13 条）。窗口外为 null。 */
function staticMix(hold, lv, k, i0, i1) {
  const eq = new Array(N).fill(null); let a = k, b = 1 - k; eq[i0] = 1
  for (let i = i0 + 1; i <= i1; i++) {
    a *= hold[i] / hold[i - 1]; b *= lv[i] / lv[i - 1]
    const v = a + b; eq[i] = v
    if (cal[i].slice(0, 7) !== cal[i - 1].slice(0, 7)) { a = k * v; b = (1 - k) * v }
  }
  return eq
}

// ---------- 信号（L-056 主口径：000300 ÷ 000922 比值高于 20 日线为牛） ----------
const bull = ratioTiming(BARS['000300'], BARS['000922'])
const runs = Object.fromEntries(TARGETS.map((code) => {
  const bars = BARS[code], g = timingGold(bars, bull, { fill: 'close' })
  return [code, { hold: bars.map((b) => b.close), pos: g.pos, r0: g.eq }]
}))

// ---------- 自检：R0 在 L-056 的窗口 W / C 上复现 L-056 results.json（CLARIFY 第 20 条） ----------
const L056 = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/research/etf-timing-confirm-2005-2026-11-28/results.json'), 'utf8'))
const selfCheck = { l056Window: L056.windows.W, l056Crash: L056.windows.C, maxAbsDiff: 0, r0FromPosMaxRelDiff: 0, perIndex: {} }
for (const code of TARGETS) {
  const { hold, pos, r0 } = runs[code], ref = L056.main.perIndex[code], W = L056.windows.W, C = L056.windows.C
  const mine = { annual: ws(r0, W).annual, dd: ws(r0, W).dd, vol: volOf(r0, idx(W[0]), idx(W[1])), crashDd: ws(r0, C).dd, k: kOf(pos, idx(W[0]), idx(W[1])), holdAnnual: ws(hold, W).annual, holdDd: ws(hold, W).dd, holdCrashDd: ws(hold, C).dd }
  const theirs = { annual: ref.W.rule.annual, dd: ref.W.rule.dd, vol: ref.W.vol.rule, crashDd: ref.C.rule.dd, k: ref.k, holdAnnual: ref.W.hold.annual, holdDd: ref.W.hold.dd, holdCrashDd: ref.C.hold.dd }
  const d = Math.max(...Object.keys(mine).map((k) => Math.abs(mine[k] - theirs[k])))
  selfCheck.perIndex[code] = { mine, l056: theirs, maxAbsDiff: d }
  selfCheck.maxAbsDiff = Math.max(selfCheck.maxAbsDiff, d)
  const re = r0FromPos(hold, pos)
  for (let i = 0; i < N; i++) selfCheck.r0FromPosMaxRelDiff = Math.max(selfCheck.r0FromPosMaxRelDiff, Math.abs(re[i] / r0[i] - 1))
}
if (!(selfCheck.maxAbsDiff < 1e-9)) fail('R0 未能复现 L-056：最大差 ' + selfCheck.maxAbsDiff)
if (!(selfCheck.r0FromPosMaxRelDiff < 1e-10)) fail('由持仓重建的 R0 与 timingGold 不一致 ' + selfCheck.r0FromPosMaxRelDiff)
selfCheck.ok = true

// ---------- 主计算 ----------
/** fee：红利低波每年持有成本；c：R-LV 每一侧切换成本 */
function compute(fee, c) {
  const lv = lowvolLevels(fee), per = {}
  for (const code of TARGETS) {
    const { hold, pos, r0 } = runs[code], rlv = rlvEq(hold, pos, lv, c)
    per[code] = {}
    for (const [wk, w] of Object.entries(WINDOWS)) {
      const i0 = idx(w[0]), i1 = idx(w[1]), k = kOf(pos, i0, i1), S = staticMix(hold, lv, k, i0, i1)
      const curves = { R0: r0, RLV: rlv, hold, lowvol: lv, S }
      const o = { k }
      for (const [name, eq] of Object.entries(curves)) o[name] = stat(eq, w)
      o.crash = {}; o.crashRet = {}
      for (const ck of CRASH_KEYS) {
        if (!within(CRASHES[ck], w)) continue
        o.crash[ck] = Object.fromEntries(Object.entries(curves).map(([name, eq]) => [name, ws(eq, CRASHES[ck]).dd]))
        o.crashRet[ck] = Object.fromEntries(Object.entries(curves).map(([name, eq]) => [name, ws(eq, CRASHES[ck]).total]))
      }
      per[code][wk] = o
    }
  }
  const summary = {}, extra = {}
  for (const wk of Object.keys(WINDOWS)) {
    const rows = TARGETS.map((c2) => per[c2][wk]), cks = CRASH_KEYS.filter((ck) => within(CRASHES[ck], WINDOWS[wk]))
    const cnt = (f) => rows.filter(f).length
    const has2008 = cks.includes('2008')
    const annOk = (x) => x.RLV.annual >= x.hold.annual - 1
    const c08 = (x) => x.crash['2008'].RLV >= 0.7 * x.crash['2008'].hold
    summary[wk] = {
      rlvMinusR0: { annualMedian: median(rows.map((x) => x.RLV.annual - x.R0.annual)), ddMedian: median(rows.map((x) => x.RLV.dd - x.R0.dd)) },
      vsHold: { annOk: cnt(annOk), crash2008Ok: has2008 ? cnt(c08) : null, both: has2008 ? cnt((x) => annOk(x) && c08(x)) : null },
      vsS: { ok: cnt((x) => x.RLV.annual >= x.S.annual && cks.every((ck) => x.crash[ck].RLV >= x.crash[ck].S)) },
    }
    extra[wk] = {
      rlvMinusR0: {
        annualHigher: cnt((x) => x.RLV.annual > x.R0.annual), ddDeeper: cnt((x) => x.RLV.dd < x.R0.dd),
        volMedian: median(rows.map((x) => x.RLV.vol - x.R0.vol)),
        crashMedian: Object.fromEntries(cks.map((ck) => [ck, median(rows.map((x) => x.crash[ck].RLV - x.crash[ck].R0))])),
        crashDeeper: Object.fromEntries(cks.map((ck) => [ck, cnt((x) => x.crash[ck].RLV < x.crash[ck].R0)])),
        crashRetMedian: Object.fromEntries(cks.map((ck) => [ck, median(rows.map((x) => x.crashRet[ck].RLV - x.crashRet[ck].R0))])),
        crashRetHigher: Object.fromEntries(cks.map((ck) => [ck, cnt((x) => x.crashRet[ck].RLV > x.crashRet[ck].R0)])),
        perIndex: Object.fromEntries(TARGETS.map((c2) => { const x = per[c2][wk]; return [c2, { annual: x.RLV.annual - x.R0.annual, dd: x.RLV.dd - x.R0.dd, crash: Object.fromEntries(cks.map((ck) => [ck, x.crash[ck].RLV - x.crash[ck].R0])) }] })),
      },
      medians: Object.fromEntries(['R0', 'RLV', 'hold', 'S'].map((n) => [n, { annual: median(rows.map((x) => x[n].annual)), dd: median(rows.map((x) => x[n].dd)), vol: median(rows.map((x) => x[n].vol)), crash: Object.fromEntries(cks.map((ck) => [ck, median(rows.map((x) => x.crash[ck][n]))])), crashRet: Object.fromEntries(cks.map((ck) => [ck, median(rows.map((x) => x.crashRet[ck][n]))])) }])),
      lowvol: { ...rows[0].lowvol, crash: Object.fromEntries(cks.map((ck) => [ck, rows[0].crash[ck].lowvol])), crashRet: Object.fromEntries(cks.map((ck) => [ck, rows[0].crashRet[ck].lowvol])) },
      vsS: { annOk: cnt((x) => x.RLV.annual >= x.S.annual), crashOk: Object.fromEntries(cks.map((ck) => [ck, cnt((x) => x.crash[ck].RLV >= x.crash[ck].S)])) },
      kRange: [Math.min(...rows.map((x) => x.k)), Math.max(...rows.map((x) => x.k))],
    }
  }
  return { per, summary, extra }
}

const main = compute(0, COST)
const sensFee = compute(0.005, COST)
const sensCost = compute(0, 2 * COST)

// perIndex 只保留约定结构里的字段；段内首尾收益放 extra
const perIndex = Object.fromEntries(TARGETS.map((code) => [code, Object.fromEntries(Object.entries(main.per[code]).map(([wk, o]) => { const { crashRet, ...rest } = o; void crashRet; return [wk, rest] }))]))
const trades = Object.fromEntries(TARGETS.map((code) => {
  const { pos } = runs[code]
  return [code, Object.fromEntries(Object.entries(WINDOWS).map(([wk, w]) => { let n = 0; for (let i = idx(w[0]) + 1; i <= idx(w[1]); i++) if (pos[i] !== pos[i - 1]) n++; return [wk, n] }))]
}))

const results = {
  inputs,
  windows: WINDOWS,
  crashes: CRASHES,
  perIndex,
  summary: main.summary,
  sensitivity: { lowvolFee05: sensFee.summary, switchCost2x: sensCost.summary },
  selfCheck,
  extra: {
    note: '本键不参与双实现比对。crashRet = 大跌段首尾两点的涨跌幅（%）；switches = 窗口内持仓变化次数（每次 R-LV 付两侧成本）。',
    calendar: { bars: N, first: cal[0], last: cal.at(-1), warmupEnds: cal[120], lowvolFirst: cal[LV0], windowBars: Object.fromEntries(Object.entries(WINDOWS).map(([k, w]) => [k, idx(w[1]) - idx(w[0]) + 1])) },
    summary: main.extra,
    crashRet: Object.fromEntries(TARGETS.map((code) => [code, Object.fromEntries(Object.entries(main.per[code]).map(([wk, o]) => [wk, o.crashRet]))])),
    switches: trades,
    sensitivity: { lowvolFee05: sensFee.extra, switchCost2x: sensCost.extra },
  },
}
fs.writeFileSync(path.join(HERE, 'results.json'), JSON.stringify(results, null, 1) + '\n')
console.log(JSON.stringify({ selfCheck: { maxAbsDiff: selfCheck.maxAbsDiff, r0FromPosMaxRelDiff: selfCheck.r0FromPosMaxRelDiff }, calendar: results.extra.calendar, summary: results.summary, sensitivity: results.sensitivity }, null, 1))
