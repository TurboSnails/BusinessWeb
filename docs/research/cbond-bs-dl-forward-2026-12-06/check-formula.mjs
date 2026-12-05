// L-139 前推口径核对第 2 步：用前推脚本同一份公式（scripts/lib/cbond-bsdl-forward.mjs 的 bsTerms / sigmaOf / bsValue / mixRank，
// 与 cbond-forward.mjs 的 ledger / stats / gates / ineligibleReason）在已用过的数据（2017-06-01 至 2026-11-27）上：
//   A. 原样复现 L-137 X4（L-093 资格、东财 SWAPPRICE 向前填充的转股价、完全相等才算没变）：条款、波动率、资格池、名单、日净值逐项对照；
//   B. 换成前推的转股价来源（正股收盘 × 100 / 转股价值还原，变动超过 0.1% 算变化日），其余不变：量化差别；
//   C. B 再换成前推资格口径（只用排序日能知道的公告日）：前推规则在历史上的近似读数；
//   D. 按前推判定规则（现金 1.5%）对 A、C 做滚动 36 / 60 个月回放，另报对 L-093 双低。
//   node docs/research/cbond-bs-dl-forward-2026-12-06/check-formula.mjs <fixture.json>  → 同目录 check-formula.json
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import {
  CASH_ANNUAL, DECISION_MONTHS, FINAL_MONTHS, N, couponSchedule, gates, ineligibleReason, ledger, monthCutoff, stats,
} from '../../../scripts/lib/cbond-forward.mjs'
import { CP_TOL, VOL_WINDOW, bsTerms, bsValue, convValue, impliedCp, mixRank, sigmaOf } from '../../../scripts/lib/cbond-bsdl-forward.mjs'

const HERE = path.dirname(new URL(import.meta.url).pathname)
const fx = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
const { days: allDays, months, bonds, i0, i1 } = fx
if (allDays.at(-1) > '2026-11-27') throw new Error('fixture 含 2026-11-27 以后的日期')
const posAll = new Map(allDays.map((d, i) => [d, i]))
const days = allDays.slice(i0, i1 + 1)
const termsRows = new Map(JSON.parse(fs.readFileSync(path.join(HERE, '../cn-select-frontier-2026-12-06/inputs-cb-terms.json'), 'utf8')).data.map((r) => [r.SECURITY_CODE, r]))
// 正股收盘（fetch_stocks.py 压缩格式：全局日期表 + 每只 [日期下标差分, 收盘（分）差分]）
const stockRaw = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(HERE, 'inputs-stock-closes.json.gz'))).toString())
const stockMap = new Map(Object.entries(stockRaw.stocks).map(([c, [di, ci]]) => {
  const m = new Map()
  let d = 0, x = 0
  di.forEach((dd, q) => { d += dd; x += ci[q]; m.set(stockRaw.dates[d], x / 100) })
  return [c, m]
}))
const r = (x, n = 6) => (x === null || x === undefined ? null : Math.round(x * 10 ** n) / 10 ** n)

// ---------- A1. 条款 ----------
const TERMS = new Map()
let termMismatch = 0
for (const [code, b] of Object.entries(bonds)) {
  const t = bsTerms(termsRows.get(code))
  TERMS.set(code, t)
  const py = b.pyTerms
  const same = t.maturity === py.maturity && (py.maturity === null || (Math.abs(t.redeem - py.redeem) < 1e-9 && Math.abs(t.trigger - py.trigger) < 1e-9 && t.years === py.years))
  if (!same) termMismatch += 1
}

// ---------- 公共：某个月的资格池与名单 ----------
const win = (arr, ti) => arr.slice(Math.max(0, ti - VOL_WINDOW), ti + 1)
function stockWindow(code, ti) {
  const m = stockMap.get(bonds[code].stock)
  return allDays.slice(Math.max(0, ti - VOL_WINDOW), ti + 1).map((d) => m?.get(d) ?? null)
}
function sigmaFor(mode, code, ti) {
  const b = bonds[code]
  const cvs = win(b.cval, ti)
  if (mode === 'A') return sigmaOf(cvs, win(b.cp, ti), 0)
  return sigmaOf(cvs, impliedCp(cvs, stockWindow(code, ti)), CP_TOL)
}
function poolFor(m, mode, eligibleCodes) {
  const ti = m.ti
  const pool = []
  for (const code of eligibleCodes) {
    const b = bonds[code]
    const close = b.close[ti], prem = b.prem[ti]
    const terms = TERMS.get(code)
    const cv = convValue(close, prem)
    if (cv === null || !(cv < terms.trigger)) continue
    const sigma = sigmaFor(mode, code, ti)
    const V = bsValue({ date: m.T, cv, sigma, r: fx.shibor[ti], terms })
    if (V === null) continue
    pool.push({ code, close, premium: prem, sigma, V, dev: close / V - 1 })
  }
  return pool
}
const picksOf = (pool) => mixRank(pool, N).map((c) => c.code)

// ---------- A2–A3. 波动率、资格池、名单（L-093 资格、原转股价） ----------
let sigmaChecked = 0, sigmaMismatch = 0, sigmaMaxRel = 0, poolMismatch = 0, devMaxAbs = 0, listMismatch = 0
const selsA = months.map((m) => {
  for (const code of m.eligible) {
    const py = m.sigma[code]
    const js = sigmaFor('A', code, m.ti)
    sigmaChecked += 1
    if ((py === null) !== (js === null)) { sigmaMismatch += 1; continue }
    if (py !== null) sigmaMaxRel = Math.max(sigmaMaxRel, Math.abs(js / py - 1))
  }
  const pool = poolFor(m, 'A', m.eligible)
  const pyDev = new Map(m.pool.map((c, q) => [c, m.dev[q]]))
  if (pool.length !== m.pool.length || pool.some((c) => !pyDev.has(c.code))) poolMismatch += 1
  for (const c of pool) if (pyDev.has(c.code)) devMaxAbs = Math.max(devMaxAbs, Math.abs(c.dev - pyDev.get(c.code)))
  const picks = picksOf(pool)
  if (JSON.stringify(picks) !== JSON.stringify(m.x4)) listMismatch += 1
  return picks
})

// ---------- A4. 日净值（前推 ledger；退出按 L-093 的事后最后交易日与终值，现金用 Shibor） ----------
function inputsFor(selList) {
  const pricesByDay = new Map(days.map((d) => [d, {}]))
  const need = new Set(selList.flat())
  const binfo = {}, ended = [], recoveries = []
  for (const code of need) {
    const b = bonds[code]
    for (let i = i0; i <= i1; i++) if (b.close[i] !== null) pricesByDay.get(allDays[i])[code] = b.close[i]
    binfo[code] = { listingDate: String(b.list.LISTING_DATE).slice(0, 10), valueDate: String(b.list.VALUE_DATE).slice(0, 10), rates: couponSchedule(b.list) }
    if (b.lb) {
      const next = days.find((d) => d > b.lb)
      if (next) {
        const credit = Math.abs(b.termAdj - 1) > 1e-12
        ended.push([code, b.lb, credit ? 'credit' : 'redeem', next])
        if (credit) recoveries.push([code, next, b.termAdj, 'L-093 终值'])
      }
    }
  }
  const rankings = months.map((m, p) => ({ rankDate: m.T, recordedAt: `${m.T}T10:00:00Z`, picks: selList[p].map((c) => [c, '', bonds[c].close[m.ti], 0, 0]) }))
  return { days, pricesByDay, indexByDay: new Map(days.map((d, q) => [d, fx.index[i0 + q]])), rankings, bonds: binfo, ended, recoveries, cashOf: (q) => fx.cash[i0 + q], strict: false }
}
const LA = ledger(inputsFor(selsA))
let navMax = 0
for (let q = 0; q < days.length; q++) navMax = Math.max(navMax, Math.abs(LA.nav[q] / LA.nav[0] - fx.x4Nav[q]))
const rfShibor = (m) => fx.rf[m] ?? 0
const sA = stats(days, LA.nav, rfShibor)
const fmt = (s) => ({ cagr: r(s.annual * 100, 4), mdd: r(s.maxDrawdown * 100, 4), sharpe: r(s.sharpe, 4) })

// ---------- B. 前推转股价来源（还原转股价） ----------
const overlap = (a, b) => a.reduce((s, x, p) => s + (x.length ? x.filter((c) => b[p].includes(c)).length / x.length : 1), 0) / a.length
const differ = (a, b) => a.filter((x, p) => x.filter((c) => b[p].includes(c)).length < x.length).length
let poolB = 0, poolA = 0
const selsB = months.map((m) => {
  const pb = poolFor(m, 'B', m.eligible)
  poolB += pb.length
  poolA += m.pool.length
  return picksOf(pb)
})
const LB = ledger(inputsFor(selsB))
const sB = stats(days, LB.nav, rfShibor)
// 还原转股价找出的变化日 vs 东财 SWAPPRICE 有值时的变化日（只在两者都有值的相邻日比较）
let cpBoth = 0, cpAgree = 0, cpDetected = 0, cpSnapChange = 0
for (const [code, b] of Object.entries(bonds)) {
  const m = stockMap.get(b.stock)
  if (!m) continue
  let prevImp = null, prevSnap = null
  for (let i = i0; i <= i1; i++) {
    const s = m.get(allDays[i]) ?? null
    const imp = b.cval[i] > 0 && s > 0 ? 100 * s / b.cval[i] : null
    const snap = b.cp[i]
    if (imp !== null && prevImp !== null && snap !== null && prevSnap !== null && b.close[i] !== null && i <= posAll.get(b.lb ?? '9999-12-31') ) {
      const a = Math.abs(imp / prevImp - 1) > CP_TOL
      const c = snap !== prevSnap
      cpBoth += 1
      if (a === c) cpAgree += 1
      if (a) cpDetected += 1
      if (c) cpSnapChange += 1
    }
    if (imp !== null) prevImp = imp
    prevSnap = snap
  }
}

// ---------- C. 再换成前推资格口径（历史近似） ----------
const reasonCount = {}
const selsC = months.map((m) => {
  const ti = m.ti
  const ok = new Set(m.eligible)
  const el = []
  for (const [code, b] of Object.entries(bonds)) {
    if (b.close[ti] === null) continue
    const closes6 = b.close.slice(ti - 5, ti + 1)
    const why = ineligibleReason(m.T, { code, name: '', close: b.close[ti], premium: b.prem[ti] }, b.live, closes6)
    if (why) { if (ok.has(code)) reasonCount[`前推剔除、L-093 可入选：${why}`] = (reasonCount[`前推剔除、L-093 可入选：${why}`] ?? 0) + 1; continue }
    if (!ok.has(code)) reasonCount['前推可入选、L-093 剔除'] = (reasonCount['前推可入选、L-093 剔除'] ?? 0) + 1
    el.push(code)
  }
  return picksOf(poolFor(m, 'B', el))
})
const LC = ledger(inputsFor(selsC))
const sC = stats(days, LC.nav, rfShibor)
const navDl = fx.dlNav
const sDl = stats(days, navDl, rfShibor)
const sH = stats(days, LA.hold, rfShibor)

// ---------- D. 判定规则回放（现金 1.5%，样本内，只定预期） ----------
const rf15 = () => CASH_ANNUAL / 12
function replay(nav) {
  const out = { starts: 0, first: {}, final: {}, combined: {}, vsDl: { first36: { ahead: 0, behind: 0 }, excessMedian: null }, detail: [] }
  const exs = []
  for (const m of months) {
    const s = days.indexOf(m.e)
    if (s < 0) continue
    const at = (mm) => {
      const cut = monthCutoff(m.T, mm)
      const q = days.findIndex((d) => d > cut)
      if (q < 0) return null
      const c = stats(days.slice(s, q + 1), nav.slice(s, q + 1), rf15)
      return { g: gates(c, stats(days.slice(s, q + 1), LA.hold.slice(s, q + 1), rf15)), d: gates(c, stats(days.slice(s, q + 1), navDl.slice(s, q + 1), rf15)) }
    }
    const a1 = at(DECISION_MONTHS)
    if (!a1) continue
    const g1 = a1.g
    out.starts += 1
    out.first[g1.verdict] = (out.first[g1.verdict] ?? 0) + 1
    exs.push(a1.d.excess)
    if (a1.d.excess > 0) out.vsDl.first36.ahead += 1
    else out.vsDl.first36.behind += 1
    let v = g1.verdict
    if (v === '不确定') {
      const a2 = at(FINAL_MONTHS)
      v = a2 ? (a2.g.verdict === '不确定' ? '前推部分成立' : a2.g.verdict) : '不确定（60 个月数据不足）'
      if (a2) out.final[a2.g.verdict] = (out.final[a2.g.verdict] ?? 0) + 1
    }
    out.combined[v] = (out.combined[v] ?? 0) + 1
    out.detail.push([m.T, g1.verdict, r(g1.excess * 100, 2), r(g1.ddDiff * 100, 2), r(g1.sharpeDiff, 2), v, r(a1.d.excess * 100, 2)])
  }
  exs.sort((a, b) => a - b)
  out.vsDl.excessMedian = exs.length ? r(exs[Math.floor(exs.length / 2)] * 100, 2) : null
  const ddFail = out.detail.filter((x) => x[3] < -3).length
  const exFail = out.detail.filter((x) => x[2] < 2).length
  out.reasons = { o2Fail: ddFail, o1Fail: exFail }
  return out
}
const fullGates = (nav) => Object.fromEntries(Object.entries(gates(stats(days, nav, rf15), stats(days, LA.hold, rf15))).map(([k, v]) => [k, typeof v === 'number' ? r(v, 4) : v]))
// 年度收益（C 对 H、L-093）
function yearly(nav) {
  const out = {}
  let prev = nav[0], prevY = days[0].slice(0, 4)
  for (let q = 1; q < days.length; q++) {
    const y = days[q].slice(0, 4)
    if (y !== prevY) { out[prevY] = r((nav[q - 1] / prev - 1) * 100, 2); prev = nav[q - 1]; prevY = y }
  }
  out[prevY] = r((nav.at(-1) / prev - 1) * 100, 2)
  return out
}
const sub = (nav, from) => { const q = days.findIndex((d) => d >= from); return fmt(stats(days.slice(q), nav.slice(q), rfShibor)) }

const out = {
  note: 'L-139 前推口径核对（scripts/lib/cbond-bsdl-forward.mjs 对 L-137 主实现 run.py 的 X4；数据 2017-06-01 至 2026-11-27，L-093 / L-137 已用过）',
  window: { from: days[0], to: days.at(-1), months: months.length, tradingDays: days.length },
  A_replicate: {
    note: 'L-093 资格 + 东财 SWAPPRICE 向前填充的转股价（完全相等算没变），与 L-137 X4 同口径',
    terms: { bonds: TERMS.size, mismatched: termMismatch },
    sigma: { checked: sigmaChecked, nullMismatch: sigmaMismatch, maxRelDiff: Number(sigmaMaxRel.toExponential(2)) },
    pools: { months: months.length, mismatchedMonths: poolMismatch, devMaxAbsDiff: Number(devMaxAbs.toExponential(2)) },
    lists: { months: months.length, mismatchedMonths: listMismatch },
    nav: { maxAbsDiff: Number(navMax.toExponential(2)), l137: fx.stats.X4, forward: fmt(sA) },
  },
  B_impliedCp: {
    note: `转股价改由「正股收盘 × 100 / 转股价值」还原，相对前一日变动超过 ${CP_TOL * 100}% 算变化日；资格仍用 L-093 的`,
    avgPool: { original: r(poolA / months.length, 1), implied: r(poolB / months.length, 1) },
    avgOverlapWithX4: r(overlap(selsA, selsB), 4), monthsDiffer: differ(selsA, selsB), stats: fmt(sB),
    cpChangeAgreement: { pairs: cpBoth, agree: cpAgree, impliedChanges: cpDetected, swappriceChanges: cpSnapChange, note: '只在东财 SWAPPRICE 与还原转股价相邻两天都有值时比较' },
  },
  C_forwardApprox: {
    note: 'B 再换成前推资格口径（只用排序日能知道的公告日；公告字段取 2026-12-06 的清单，简称含「退」历史上无法复现、不用）',
    avgOverlapWithX4: r(overlap(selsA, selsC), 4), avgOverlapWithB: r(overlap(selsB, selsC), 4), monthsDifferFromB: differ(selsB, selsC), reasons: reasonCount,
    stats: fmt(sC), from2020: sub(LC.nav, '2020-01-02'), from2023: sub(LC.nav, '2023-01-03'), years: yearly(LC.nav),
    l093: fmt(sDl), hold: fmt(sH), overlapWithDl: r(overlap(selsC, months.map((m) => m.dl)), 4), x4OverlapWithDl: r(overlap(selsA, months.map((m) => m.dl)), 4),
  },
  fullSampleGates: { note: '全样本按前推判定口径（无风险 1.5%）', A: fullGates(LA.nav), C: fullGates(LC.nav) },
  replay: {
    note: `从每个月末起算，满 ${DECISION_MONTHS} 个月判一次、不确定的满 ${FINAL_MONTHS} 个月再判（样本内，只定预期）；vsDl 为同窗口对 L-093 双低的年化差（只报告）`,
    A: replay(LA.nav), C: replay(LC.nav),
  },
}
// ---------- E. 实时接口 vs 历史快照（record 脚本 --dry-run 对已看过的月末用实时接口重排的结果，与 C 同口径比较） ----------
const dryDir = process.argv[3]
if (dryDir) {
  const live = []
  for (const f of fs.readdirSync(dryDir).filter((x) => /^dry-\d{4}-\d{2}-\d{2}\.json$/.test(x)).sort()) {
    const d = JSON.parse(fs.readFileSync(path.join(dryDir, f), 'utf8'))
    const p = months.findIndex((m) => m.T === d.rankDate)
    if (p < 0) continue
    const mine = d.picks.map((x) => x[0])
    const hist = selsC[p]
    live.push({ T: d.rankDate, poolLive: d.pool, overlap: mine.filter((c) => hist.includes(c)).length, n: mine.length, onlyLive: mine.filter((c) => !hist.includes(c)), onlyHist: hist.filter((c) => !mine.includes(c)) })
  }
  out.E_liveVsSnapshot = { note: '实时接口（东财数据中心逐日转债 + 个股估值表正股收盘 + 利率表 Shibor 3M）对已看过的月末重排，与 C（历史快照、同口径）的名单比较', months: live }
}
fs.writeFileSync(path.join(HERE, 'check-formula.json'), `${JSON.stringify(out, null, 1)}\n`)
const brief = JSON.parse(JSON.stringify(out))
delete brief.replay.A.detail
delete brief.replay.C.detail
console.log(JSON.stringify(brief, null, 1))
