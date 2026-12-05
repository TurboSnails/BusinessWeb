// L-140 核对第 2 步：用前推库（scripts/lib/erp-rsrs-forward.mjs）在 L-135 的同一份历史数据上逐日重算 RSRS 值、状态、ERP 便宜、目标仓位与净值，
// 与 check_formula.py 导出的 Python 参照（直接 import L-135 run.py 得到）逐日对照；再把「预热快照 + 逐日追加」的记账路径
// （buildRecord）在 2024-07-01 至 2026-12-04 的历史上整段走一遍。只读仓库内文件，不联网。
//   node docs/research/erp-rsrs-forward-2026-12-06/check-formula.mjs   → 同目录 check-formula.json
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { addDays } from '../../../scripts/lib/trading-calendar.mjs'
import * as L from '../../../scripts/lib/erp-rsrs-forward.mjs'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const SRC = fileURLToPath(new URL('../cn-timing-frontier-2026-12-06/inputs/', import.meta.url))
const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const read = (p) => JSON.parse(readFileSync(p, 'utf8'))

// ---------------------------------------------------------------- 1. L-135 输入 → JS 全历史
const sina = read(`${SRC}sina-000300.json`).filter((r) => r.day >= '2005-01-04')
const dates = sina.map((r) => r.day)
const high = sina.map((r) => +r.high), low = sina.map((r) => +r.low)
const hMap = new Map(read(`${SRC}csindex-H00300.json`).rows.map((r) => [r[0], r[1]]))
let lastH = null
const hClose = dates.map((d) => (lastH = hMap.get(d) ?? lastH))
const rates = read(`${SRC}cash-rates.json`).oneYearDeposit

// ERP：东财 10 年国债按（国债日期 ∪ 交易日历）前值填充后取交易日，月内最后一个交易日；乐咕 PE 月行（与 run.py 相同）
const yRows = read(`${SRC}em-cgb10y.json`)
const yMap = new Map(yRows.map((r) => [r[0], r[1]]))
const union = [...new Set([...yRows.map((r) => r[0]), ...dates])].sort()
const yFill = new Map(); let ly = null
for (const d of union) { if (yMap.has(d)) ly = yMap.get(d); yFill.set(d, ly) }
const yMonth = new Map()
for (const d of dates) yMonth.set(L.ym(d), yFill.get(d))
const peRows = read(`${SRC}lg-pe-csi300.json`)
const erpRows = peRows.map(([d, pe]) => [L.ym(d), yMonth.get(L.ym(d)) == null ? null : 100 / pe - yMonth.get(L.ym(d))]).filter((r) => r[1] !== null)
const erpM = new Map(L.erpMonthly(erpRows).map((e) => [e.month, e]))
// 月末 = 当月最后一个数据日（与 run.py month_ends 相同；2026-12 只到 12-04）
const monthEndIdx = new Set(dates.map((d, i) => (i === dates.length - 1 || L.ym(dates[i + 1]) !== L.ym(d) ? i : -1)).filter((i) => i >= 0))

const { score } = L.rsrsSeries(high, low)
const state = L.hysteresis(score)
let cheapNow = 0
const cheap = dates.map((d, i) => { if (monthEndIdx.has(i)) cheapNow = erpM.get(L.ym(d))?.cheap ?? 0; return cheapNow })
const signal = state.map((s, i) => Math.max(s, cheap[i]))
const shift2 = (a) => a.map((_, i) => (i < 2 ? 0 : a[i - 2]))
const w9 = shift2(signal), wr = shift2(state)
const nav9 = L.navOf(dates, hClose, w9, { rates }), navr = L.navOf(dates, hClose, wr, { rates })

// ---------------------------------------------------------------- 2. 与 Python 参照逐日对照
const ref = read(`${HERE}check-reference.json`)
const refRows = ref.rows
if (refRows.length !== dates.length || refRows.some((r, i) => r[0] !== dates[i])) throw new Error('日历与参照不一致')
let scoreMax = 0, stateDiff = [], cheapDiff = [], sigDiff = [], navRel9 = 0, navRelR = 0, scoreNull = 0
for (let i = 0; i < dates.length; i++) {
  const [d, rs, rst, rch, rsig, rn9, rnr] = refRows[i]
  if ((rs === null) !== (score[i] === null)) scoreNull++
  else if (rs !== null) scoreMax = Math.max(scoreMax, Math.abs(rs - score[i]))
  if (rst !== state[i]) stateDiff.push(d)
  if (rch !== cheap[i]) cheapDiff.push(d)
  if (rsig !== signal[i]) sigDiff.push(d)
  navRel9 = Math.max(navRel9, Math.abs(nav9[i] / (rn9 / refRows[0][5]) - 1))
  navRelR = Math.max(navRelR, Math.abs(navr[i] / (rnr / refRows[0][6]) - 1))
}
let zMax = 0, cheapMonthDiff = 0
for (const [m, , z, ch] of ref.erpMonths) {
  const e = erpM.get(m)
  if (!e) continue
  if (z !== null && e.z !== null) zMax = Math.max(zMax, Math.abs(z - e.z))
  if (ch !== e.cheap) cheapMonthDiff++
}

// 主窗口指标（与 L-135 results.json E9 相同口径：窗口内净值从 1 起，年化按首末日期）
function windowStats(nav, a, b) {
  const i0 = dates.findIndex((d) => d >= a), i1 = dates.findLastIndex((d) => d <= b)
  const base = nav[i0 - 1]
  const seg = nav.slice(i0, i1 + 1).map((x) => x / base)
  const years = (Date.parse(`${dates[i1]}T00:00:00Z`) - Date.parse(`${dates[i0]}T00:00:00Z`)) / 864e5 / 365.25
  let peak = 1, mdd = 0
  for (const x of seg) { peak = Math.max(peak, x); mdd = Math.min(mdd, x / peak - 1) }
  return { cagr: (seg.at(-1) ** (1 / years) - 1) * 100, mdd: mdd * 100 }
}
const py = read(`${HERE}check-python.json`)
const main9 = windowStats(nav9, '2008-01-02', '2026-12-04')
const mainR = windowStats(navr, '2008-01-02', '2026-12-04')

// ---------------------------------------------------------------- 3. 预热快照 + 逐日追加（buildRecord）在历史上走一遍
// 中证接口每段查询起始日（各 4 年段的 1 月 1 日）有假行，fetch_hl.py 原样保存；这里按交易日历（新浪日期）丢掉。
// 前推脚本的 parseCsindexBars 同样丢掉查询起始日那一行；冻结预热快照（2024-04-17 起）里没有假行。
const calSet = new Set(dates)
const cs = read(`${HERE}inputs/csindex-000300-ohlc.json`).rows.filter((r) => calSet.has(r[0]))
const csIdx = new Map(cs.map((r, i) => [r[0], i]))
const SIM_END_WARM = '2024-06-28'
const wi = csIdx.get(SIM_END_WARM)
const refAt = new Map(refRows.map((r) => [r[0], r]))
const erpPrev = [...erpM.values()].filter((e) => e.month <= '2024-06')
const peByMonth = new Map(peRows.map(([d, pe]) => [L.ym(d), [d, pe]]))
const simWarmup = {
  bars: cs.slice(wi - 639, wi + 1).map((r) => [r[0], r[2], r[3], r[4]]),
  erp: erpPrev.slice(-72).map((e) => [e.month, peByMonth.get(e.month)[0], peByMonth.get(e.month)[1], null, yMonth.get(e.month)]),
  state: { date: SIM_END_WARM, rsrsScore: refAt.get(SIM_END_WARM)[1], rsrs: refAt.get(SIM_END_WARM)[2], cheapMonth: '2024-06', cheap: erpM.get('2024-06').cheap, erpZ: erpM.get('2024-06').z, signal: refAt.get(SIM_END_WARM)[4] },
}
// 假的 L-057 行：月末交易日按时写入，乐咕 PE 与 10 年国债取 L-135 输入的月末值
const simDates = cs.map((r) => r[0]).filter((d) => d > SIM_END_WARM)
const dataNext = (d) => { const i = csIdx.get(d); return i !== undefined && i + 1 < cs.length ? cs[i + 1][0] : addDays(d, 3) }
const simCal = { nextTradingDay: dataNext, isMonthEnd: (d) => { const i = csIdx.get(d); return i !== undefined && i + 1 < cs.length && L.ym(cs[i + 1][0]) !== L.ym(d) } }
const fakeL057 = new Map()
for (const d of simDates) {
  if (!simCal.isMonthEnd(d)) continue
  const m = L.ym(d)
  fakeL057.set(m, { decision_date: d, written_at: `${d}T12:00:00Z`, pe_lg: peByMonth.get(m)?.[1] ?? null, y10: yMonth.get(m), pe_source: 'legulegu', y10_source: 'eastmoney' })
}
const bars = new Map(cs.map((r) => [r[0], { high: r[2], low: r[3], close: r[4] }]))
let rec = null
const simBase = simDates[0]
for (const d of simDates) {
  const barsUpTo = new Map([...bars].filter(([k]) => k > SIM_END_WARM && k <= d))
  const out = L.buildRecord({
    previous: rec, warmup: simWarmup, bars: barsUpTo, h00300: hMap, l057: fakeL057, closedDay: d,
    nowMs: Date.parse(`${d}T12:00:00Z`), cal: simCal, base: simBase, warmupEnd: SIM_END_WARM,
  })
  if (out.deferred) throw new Error(`模拟 ${d} 被推迟：${out.deferred}`)
  const broken = L.frozenViolations(rec, out.record)
  if (broken.length) throw new Error(`模拟 ${d} 冻结检查失败：${broken.join('、')}`)
  rec = out.record
}
let simState = [], simCheap = [], simSig = [], simScore = 0
for (const r of rec.days) {
  const x = refAt.get(r[0])
  if (L.col(r, 'rsrs') !== x[2]) simState.push(r[0])
  if (L.col(r, 'cheap') !== x[3]) simCheap.push(r[0])
  if (L.col(r, 'signal') !== x[4]) simSig.push(r[0])
  simScore = Math.max(simScore, Math.abs(L.col(r, 'score') - x[1]))
}
// 期望净值：同一记账口径（基点建仓、第 j 个收益日用 G_{j−2}）直接用 Python 参照的目标仓位算
const sd = rec.days.map((r) => r[0])
const sh = rec.days.map((r) => L.col(r, 'h00300'))
const refSig = sd.map((d) => refAt.get(d)[4])
const wExp = [0, ...sd.slice(1).map((_, k) => (k === 0 ? simWarmup.state.signal : refSig[k - 1]))]
const navExp = L.navOf(sd, sh, wExp)
const simNavRel = Math.max(...rec.nav.E9.map((x, i) => Math.abs(x / navExp[i] - 1)))

const out = {
  study: 'L-140',
  note: 'JS 前推库对 Python 参照（L-135 run.py 的 E9）逐日核对；第 3 段为「预热快照 + 逐日追加」记账路径在历史上的整段回放',
  history: {
    days: dates.length, from: dates[0], to: dates.at(-1),
    rsrsScoreMaxAbsDiff: scoreMax, rsrsScoreNullMismatch: scoreNull,
    rsrsStateDiffDays: stateDiff.length, cheapDiffDays: cheapDiff.length, signalDiffDays: sigDiff.length,
    erpZMaxAbsDiff: zMax, erpCheapMonthDiff: cheapMonthDiff,
    navMaxRelDiff: { E9: navRel9, RSRS: navRelR },
    mainWindow: { E9: main9, RSRS: mainR, pythonE9: { cagr: py.e9.cagr, mdd: py.e9.mdd }, l135ResultsE9: py.e9ResultsJson },
  },
  appendPath: {
    warmupEnd: SIM_END_WARM, base: simBase, through: sd.at(-1), rows: rec.days.length, erpMonths: rec.erp.length,
    source: '中证官网 000300 开高低（前推数据源）；ERP 用 L-135 月末值冒充 L-057 行',
    rsrsScoreMaxAbsDiffVsSinaReference: simScore,
    rsrsStateDiffDays: simState.length, cheapDiffDays: simCheap.length, signalDiffDays: simSig.length,
    signalDiffDates: simSig.slice(0, 10),
    navMaxRelDiffVsReferenceSignals: simNavRel,
    navNote: '记录里的净值保留 8 位小数，相对差 < 2e-8 即一致',
    summary: rec.summary, current: rec.current,
  },
  pass: scoreMax < 1e-8 && scoreNull === 0 && !stateDiff.length && !cheapDiff.length && !sigDiff.length && navRel9 < 1e-10 && navRelR < 1e-10
    && Math.abs(main9.cagr - py.e9.cagr) < 1e-8 && Math.abs(main9.mdd - py.e9.mdd) < 1e-8
    && !simState.length && !simCheap.length && !simSig.length && simNavRel < 2e-8,
}
writeFileSync(`${HERE}check-formula.json`, `${JSON.stringify(out, null, 1)}\n`)
console.log(JSON.stringify({ history: out.history, appendPath: { ...out.appendPath, summary: undefined, current: undefined }, pass: out.pass }, null, 1))
if (!out.pass) process.exitCode = 1
void ROOT
