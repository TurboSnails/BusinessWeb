// L-093 前推口径核对第 2 步：用前推脚本同一份公式（scripts/lib/cbond-forward.mjs 的 rank / ledger / stats / couponSchedule /
// ineligibleReason / gates）在 L-093 已用过的数据（2018-01-02 至 2026-11-27）上重排 C1 月度名单、重算日净值，与 L-093 主实现逐月、逐日对照；
// 另用「前推资格口径」（只用排序日能知道的公告日，不用事后的最后交易日）重排一遍，量化口径差别；最后按前推判定规则回放滚动窗口。
//   node docs/research/cbond-forward-2026-11-30/check-formula.mjs <fixture.json>  → 同目录 check-formula.json
import fs from 'node:fs'
import path from 'node:path'
import {
  CASH_ANNUAL, DECISION_MONTHS, FINAL_MONTHS, N, couponDates, couponSchedule, gates, ineligibleReason, ledger, monthCutoff, rank, stats,
} from '../../../scripts/lib/cbond-forward.mjs'

const HERE = path.dirname(new URL(import.meta.url).pathname)
const fx = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))
const { days, months, bonds } = fx
if (days.at(-1) > '2026-11-27') throw new Error('fixture 含 L-093 数据末（2026-11-27）以后的日期')
const pos = new Map(days.map((d, i) => [d, i]))

// ---------- 1. 名单：L-093 资格 + 前推排序 ----------
let listMismatch = 0
const sels = months.map((m) => {
  const ok = m.rows.filter((r) => r[3] === 1 && r[2] !== null).map((r) => ({ code: r[0], close: r[1], premium: r[2] }))
  const picks = rank(ok, N).map((c) => c.code)
  if (JSON.stringify(picks) !== JSON.stringify(m.c1)) listMismatch += 1
  return picks
})

// ---------- 2. 票息：前推公式 vs L-093 票息表 ----------
let couponMismatch = 0, couponChecked = 0
for (const [code, b] of Object.entries(bonds)) {
  const rates = couponSchedule(b.list)
  const mine = {}
  const il = days.findIndex((d) => d >= String(b.list.LISTING_DATE).slice(0, 10))
  for (const [anniv, amt] of couponDates(b.list.VALUE_DATE, rates)) {
    const ip = days.findIndex((d) => d >= anniv)
    if (ip > 0 && ip > il && (!b.lb || days[ip] <= b.lb)) mine[days[ip]] = (mine[days[ip]] ?? 0) + amt
  }
  const keys = new Set([...Object.keys(mine), ...Object.keys(b.coupons)])
  for (const k of keys) { couponChecked += 1; if (Math.abs((mine[k] ?? 0) - (b.coupons[k] ?? 0)) > 1e-9) couponMismatch += 1 }
}

// ---------- 3. 日净值：前推 ledger（历史核对：退出按 L-093 的事后最后交易日与终值，现金用 L-093 的 Shibor） ----------
function inputsFor(selList) {
  const pricesByDay = new Map(days.map((d) => [d, {}]))
  const need = new Set(selList.flat())
  const binfo = {}, ended = [], recoveries = []
  for (const code of need) {
    const b = bonds[code]
    if (!b) throw new Error(`fixture 缺 ${code} 的逐日收盘`)
    b.closes.forEach((c, i) => { if (c !== null) pricesByDay.get(days[i])[code] = c })
    binfo[code] = { listingDate: String(b.list.LISTING_DATE).slice(0, 10), valueDate: String(b.list.VALUE_DATE).slice(0, 10), rates: couponSchedule(b.list) }
    // L-093 对「数据末仍在交易」的券（最后 6 个交易日内收盘还在变）也在最后一次收盘变化之后按现金记账，这里照样处理（只影响最后两天）
    if (b.lb) {
      const next = days.find((d) => d > b.lb)
      if (next) {
        const credit = Math.abs(b.termAdj - 1) > 1e-12
        ended.push([code, b.lb, credit ? 'credit' : 'redeem', next])
        if (credit) recoveries.push([code, next, b.termAdj, 'L-093 终值'])
      }
    }
  }
  const rankings = months.map((m, p) => ({ rankDate: m.T, recordedAt: `${m.T}T10:00:00Z`, picks: selList[p].map((c) => [c, '', bonds[c].closes[pos.get(m.T)] ?? null, 0, 0]) }))
  return { days, pricesByDay, indexByDay: new Map(days.map((d, i) => [d, fx.index[i]])), rankings, bonds: binfo, ended, recoveries, cashOf: (i) => fx.cash[i], strict: false }
}
const L = ledger(inputsFor(sels))
let navMax = 0
// L-093 的净值从首个成交日扣完首次买入成本后归一（= 1）；前推账本首日是 1 − 0.15%，比较时同样归一（年化、回撤、夏普不受影响）
for (let i = 0; i < days.length; i++) navMax = Math.max(navMax, Math.abs(L.nav[i] / L.nav[0] - fx.c1Nav[i]))
const rfShibor = (m) => fx.rf[m] ?? 0
const sc = stats(days, L.nav, rfShibor)
const sh = stats(days, L.hold, rfShibor)
const statDiff = {
  cagr: Math.abs(sc.annual * 100 - fx.c1Stats.cagr), mdd: Math.abs(sc.maxDrawdown * 100 - fx.c1Stats.mdd), sharpe: Math.abs(sc.sharpe - fx.c1Stats.sharpe),
  hCagr: Math.abs(sh.annual * 100 - fx.hStats.cagr), hMdd: Math.abs(sh.maxDrawdown * 100 - fx.hStats.mdd), hSharpe: Math.abs(sh.sharpe - fx.hStats.sharpe),
}

// ---------- 4. 前推资格口径（历史近似）重排 ----------
const reasonCount = {}
let overlapSum = 0, differMonths = 0
const proxySels = months.map((m, p) => {
  const ti = pos.get(m.T)
  const cands = m.rows.filter((r) => r[2] !== null).sort((a, b) => (a[1] + a[2]) - (b[1] + b[2]) || (a[0] < b[0] ? -1 : 1))
  const ok = []
  let scanned = 0
  for (const r of cands) {
    if (ok.length >= N) break
    scanned += 1
    const b = bonds[r[0]]
    if (!b) throw new Error(`${m.T} 前推资格重排超出导出范围（第 ${scanned} 只 ${r[0]}）`)
    const why = ineligibleReason(m.T, { code: r[0], name: '', close: r[1], premium: r[2] }, b.live, r[4])
    if (why) {
      if (r[3] === 1) reasonCount[`前推剔除、L-093 可入选：${why}`] = (reasonCount[`前推剔除、L-093 可入选：${why}`] ?? 0) + 1
      continue
    }
    if (r[3] !== 1) reasonCount['前推可入选、L-093 剔除'] = (reasonCount['前推可入选、L-093 剔除'] ?? 0) + 1
    ok.push({ code: r[0], close: r[1], premium: r[2] })
  }
  void ti
  const picks = rank(ok, N).map((c) => c.code)
  const common = picks.filter((c) => sels[p].includes(c)).length
  overlapSum += common / N
  if (common < N) differMonths += 1
  return picks
})
const LP = ledger(inputsFor(proxySels))
const sp = stats(days, LP.nav, rfShibor)

// ---------- 5. 判定规则回放（前推口径：现金 1.5%，L-093 名单与净值；样本内，只定预期） ----------
const rf15 = () => CASH_ANNUAL / 12
const full = gates(stats(days, L.nav, rf15), stats(days, L.hold, rf15))
const replay = { first: {}, final: {}, combined: {}, starts: 0, detail: [] }
for (const m of months) {
  const s = pos.get(m.e)
  const evalAt = (mm) => {
    const cut = monthCutoff(m.T, mm)
    const q = days.findIndex((d) => d > cut)
    if (q < 0) return null
    return gates(stats(days.slice(s, q + 1), L.nav.slice(s, q + 1), rf15), stats(days.slice(s, q + 1), L.hold.slice(s, q + 1), rf15))
  }
  const g1 = evalAt(DECISION_MONTHS)
  if (!g1) continue
  replay.starts += 1
  replay.first[g1.verdict] = (replay.first[g1.verdict] ?? 0) + 1
  let v = g1.verdict
  if (v === '不确定') {
    const g2 = evalAt(FINAL_MONTHS)
    v = g2 ? (g2.verdict === '不确定' ? '前推部分成立' : g2.verdict) : '不确定（60 个月数据不足）'
    if (g2) replay.final[g2.verdict] = (replay.final[g2.verdict] ?? 0) + 1
  }
  replay.combined[v] = (replay.combined[v] ?? 0) + 1
  replay.detail.push([m.T, g1.verdict, Math.round(g1.excess * 10000) / 100, Math.round(g1.ddDiff * 10000) / 100, Math.round(g1.sharpeDiff * 100) / 100, v])
}

const r = (x, n = 6) => Math.round(x * 10 ** n) / 10 ** n
const out = {
  note: 'L-093 前推口径核对（scripts/lib/cbond-forward.mjs 对 L-093 主实现 run.py；数据 2018-01-02 至 2026-11-27，L-093 已用过）',
  window: { from: days[0], to: days.at(-1), months: months.length, tradingDays: days.length },
  lists: { months: months.length, mismatchedMonths: listMismatch },
  coupons: { checked: couponChecked, mismatched: couponMismatch },
  nav: { maxAbsDiff: navMax, l093: fx.c1Stats, forward: { cagr: r(sc.annual * 100, 4), mdd: r(sc.maxDrawdown * 100, 4), sharpe: r(sc.sharpe, 4) }, statAbsDiff: Object.fromEntries(Object.entries(statDiff).map(([k, v]) => [k, Number(v.toExponential(2))])) },
  proxyEligibility: {
    note: '前推资格只用排序日能知道的信息：已公告的到期日、强赎登记日（公告日 ≤ 排序日）、摘牌日在 13 个工作日内即剔除，另剔除简称含「退」与连续 6 日收盘不变的。历史近似用当前清单里的公告字段（公告时点按当前记录），简称规则历史上无法复现（当前简称含事后的「退」），不用。',
    avgOverlap: r(overlapSum / months.length, 4), monthsDiffer: differMonths, reasons: reasonCount,
    c1: { cagr: r(sp.annual * 100, 2), mdd: r(sp.maxDrawdown * 100, 2), sharpe: r(sp.sharpe, 3) },
    l093C1: { cagr: r(sc.annual * 100, 2), mdd: r(sc.maxDrawdown * 100, 2), sharpe: r(sc.sharpe, 3) },
  },
  fullSampleGates: { note: '全样本按前推判定口径（无风险 1.5%）', ...Object.fromEntries(Object.entries(full).map(([k, v]) => [k, typeof v === 'number' ? r(v, 4) : v])) },
  replay: { note: `从每个月末起算，满 ${DECISION_MONTHS} 个月判一次、不确定的满 ${FINAL_MONTHS} 个月再判（L-093 名单与净值、样本内，只定预期）`, starts: replay.starts, first: replay.first, final: replay.final, combined: replay.combined, detail: replay.detail },
}
fs.writeFileSync(path.join(HERE, 'check-formula.json'), `${JSON.stringify(out, null, 1)}\n`)
console.log(JSON.stringify({ lists: out.lists, coupons: out.coupons, nav: out.nav, proxy: { ...out.proxyEligibility, note: undefined }, full: out.fullSampleGates, replay: { ...out.replay, detail: undefined } }, null, 1))
