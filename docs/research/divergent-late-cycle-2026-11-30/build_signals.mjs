#!/usr/bin/env node
// L-072 发散再研究：只整理信号（不计算任何收益），写出 signals.json。
// 五道裂缝 C1–C5 的代码逐行照搬 late-cycle-warning-2026-11-26/run.mjs（L-023），输入用其冻结文件；
// 复现核对：W1（宏观非防守 + 偏热 + 裂缝 ≥ 3）的 20 个预警月必须与 L-023 README 列出的完全一致，否则停止。
// 其余信号（热度、10 个月均线、实际 M2、净流动性、金银比、行业宽度）只读仓库内已冻结的文件。
// 用法：node docs/research/divergent-late-cycle-2026-11-30/build_signals.mjs
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const here = p => fileURLToPath(new URL(p, import.meta.url))
const FILES = {
  ro: '../return-objective-2026-11-28/inputs.json',
  daily: '../late-cycle-warning-2026-11-26/inputs/spx-daily.json',
  heat: '../late-cycle-warning-2026-11-26/inputs/heat.json',
  baa: '../late-cycle-warning-2026-11-26/inputs-baa.json',
  vix: '../late-cycle-warning-2026-11-26/inputs/vix.json',
  industryTrend: '../late-cycle-warning-2026-11-26/inputs/industry-trend.json',
  industry: '../trend-overlay-2026-11-25/inputs-industry.json',
  gsr: '../gsr-vix-bottom-2026-11-29/inputs.json',
  m2: '../liquidity-2026-11-26/inputs/M2SL.csv',
  cpi: '../liquidity-2026-11-26/inputs/CPIAUCSL.csv',
  walcl: '../liquidity-2026-11-26/inputs/WALCL.csv',
  tga: '../liquidity-2026-11-26/inputs/WTREGEN.csv',
  rrp: '../liquidity-2026-11-26/inputs/RRPONTSYD.csv',
}
const raw = Object.fromEntries(Object.entries(FILES).map(([k, p]) => [k, readFileSync(here(p), 'utf8')]))
const sha = s => createHash('sha256').update(s).digest('hex')

const mean = xs => xs.reduce((s, x) => s + x, 0) / xs.length
const sampleVar = xs => { const m = mean(xs); return xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1) }
const monthAfter = (d, k) => {
  const [y, m] = d.split('-').map(Number)
  const t = y * 12 + (m - 1) + k
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`
}

const ro = JSON.parse(raw.ro)
const tierOf = new Map(ro.monthly.timeline)
const heatOf = new Map(JSON.parse(raw.heat).timeline.map(r => [r.d, r.heat]))
const daily = JSON.parse(raw.daily).rows
const dates = daily.map(([d]) => d)
const closes = daily.map(([, c]) => c)

// ---------- 五道裂缝（照搬 L-023 run.mjs） ----------
const lastClose = new Map()
for (let k = 0; k < dates.length; k += 1) lastClose.set(dates[k].slice(0, 7), closes[k])
const baaOf = new Map(JSON.parse(raw.baa).baaChange)
const monthlyMean = rows => { const g = new Map(); for (const [d, v] of rows) if (Number.isFinite(v)) { const m = d.slice(0, 7); if (!g.has(m)) g.set(m, []); g.get(m).push(v) } return new Map([...g].map(([m, a]) => [m, mean(a)])) }
const VIX = monthlyMean(JSON.parse(raw.vix))
const rvDaily = []
for (let i = 20; i < closes.length; i += 1) {
  const r = []; for (let k = i - 19; k <= i; k += 1) r.push(Math.log(closes[k] / closes[k - 1]))
  rvDaily.push([dates[i], Math.sqrt(sampleVar(r)) * Math.sqrt(252) * 100])
}
const RV = monthlyMean(rvDaily)
const trendIn = (S, t) => { const prior = [1, 2, 3, 4, 5, 6].map(k => S.get(monthAfter(t, -k))); return S.has(t) && prior.every(x => x != null) ? S.get(t) / mean(prior) - 1 : null }
const volTrend = t => (t >= '1990-07' ? trendIn(VIX, t) : trendIn(RV, t))
const itRows = JSON.parse(raw.industryTrend)
const highsOf = new Map(itRows.map(([d, , h]) => [d.slice(0, 7), h]))
const posOf = new Map(itRows.map(([d, p]) => [d.slice(0, 7), p]))
const ind = JSON.parse(raw.industry)
const DEF = ['Food', 'Soda', 'Beer', 'Smoke', 'Hshld', 'Hlth', 'MedEq', 'Drugs', 'Util'].map(n => ind.industries.indexOf(n))
if (DEF.some(i => i < 0)) throw new Error('防守篮子行业名不匹配')
const indRet = new Map(ind.returns)
const ewRet = (m, idx) => { const r = indRet.get(m); if (!r) return null; const xs = (idx ?? r.map((_, i) => i)).map(i => r[i]).filter(v => v != null); return xs.length ? mean(xs) / 100 : null }
const cum3 = (t, idx) => { let w = 1; for (let k = 2; k <= 4; k += 1) { const r = ewRet(monthAfter(t, -k), idx); if (r == null) return null; w *= 1 + r } return w - 1 }
function cracks(t) {
  const c = {}
  const baa = baaOf.get(t); c.C1 = baa == null ? null : baa >= 0.10
  const v = volTrend(t); c.C2 = v == null ? null : v >= 0.10
  const close = lastClose.get(t)
  const past12 = Array.from({ length: 12 }, (_, k) => lastClose.get(monthAfter(t, -k)))
  const hs = Array.from({ length: 12 }, (_, k) => highsOf.get(monthAfter(t, -2 - k)))
  c.C3 = past12.some(x => x == null) || hs.some(x => x == null) ? null : close >= 0.95 * Math.max(...past12) && hs[0] <= 0.5 * Math.max(...hs)
  const dRel = cum3(t, DEF); const all = cum3(t)
  c.C4 = dRel == null || all == null ? null : dRel - all >= 0.03
  const c6 = lastClose.get(monthAfter(t, -6)); c.C5 = c6 == null ? null : close / c6 - 1 <= 0.02
  const n = ['C1', 'C2', 'C3', 'C4', 'C5'].filter(id => c[id] === true).length
  const missing = Object.values(c).filter(x => x == null).length
  return { c, n, missing, baa, vol: v, past12 }
}

// ---------- 价格趋势：与 v2.2 第六章同一口径（当月月均价 vs 含当月的 10 个月均价） ----------
const avgP = new Map(ro.monthly.price)
const ma10 = t => { const xs = Array.from({ length: 10 }, (_, k) => avgP.get(monthAfter(t, -k))); return xs.some(x => x == null) ? null : mean(xs) }

// ---------- 实际 M2：观测月 m 在 m+1 月末可得 → 信号月 t 用 m = t−1 ----------
const csv = s => s.trim().split('\n').slice(1).map(l => l.split(',')).filter(([, v]) => v !== '' && v !== '.').map(([d, v]) => [d, Number(v)])
const m2 = new Map(csv(raw.m2).map(([d, v]) => [d.slice(0, 7), v]))
const cpi = new Map(csv(raw.cpi).map(([d, v]) => [d.slice(0, 7), v]))
const realM2 = t => {
  const m = monthAfter(t, -1); const m0 = monthAfter(m, -12)
  if (![m2.get(m), m2.get(m0), cpi.get(m), cpi.get(m0)].every(Number.isFinite)) return null
  return (m2.get(m) / m2.get(m0) - 1) - (cpi.get(m) / cpi.get(m0) - 1)
}

// ---------- 美联储净流动性 13 周变化（L-033 Q2 口径：信号月最后一个周三） ----------
const walcl = csv(raw.walcl); const tga = new Map(csv(raw.tga)); const rrpDaily = csv(raw.rrp)
const rrpOn = d => { let v = 0; for (const [x, y] of rrpDaily) { if (x > d) break; v = y } return v }
const netLiq = walcl.filter(([d]) => tga.has(d)).map(([d, w]) => [d, w - tga.get(d) - rrpOn(d) * 1000])
const netLiq13 = t => {
  let idx = -1
  for (let i = 0; i < netLiq.length; i += 1) if (netLiq[i][0].slice(0, 7) === t) idx = i
  if (idx < 13) return null
  return netLiq[idx][1] / netLiq[idx - 13][1] - 1
}

// ---------- 金银比（世界银行月均价，L-060 口径：t 月可用于 t+2 月） ----------
const gsr = new Map(JSON.parse(raw.gsr).monthly.wb.filter(([, g, s]) => g > 0 && s > 0).map(([d, g, s]) => [d, g / s]))
const gsr6 = t => (gsr.has(t) && gsr.has(monthAfter(t, -6)) ? gsr.get(t) / gsr.get(monthAfter(t, -6)) - 1 : null)

// ---------- 汇总 ----------
const months = ro.monthly.timeline.map(([d]) => d)
const rows = months.map(t => {
  const k = cracks(t)
  const close = lastClose.get(t)
  const hi12 = k.past12.some(x => x == null) ? null : Math.max(...k.past12)
  const ma = ma10(t)
  const pos = posOf.get(monthAfter(t, -2)); const pos3 = posOf.get(monthAfter(t, -5))
  return {
    d: t,
    tier: tierOf.get(t),
    heat: heatOf.get(t) ?? null,
    c: k.c,
    n: k.n,
    missing: k.missing,
    baa: k.baa,
    vol: k.vol,
    trendUp: ma == null ? null : avgP.get(t) >= ma,
    dd12: hi12 == null ? null : close / hi12 - 1,
    realM2: realM2(t),
    netLiq13: netLiq13(t),
    gsr6: gsr6(t),
    pos: pos ?? null,
    posChg3: pos != null && pos3 != null ? pos - pos3 : null,
  }
})

// ---------- 复现核对：L-023 W1 预警月 ----------
const W1_EXPECTED = ['1994-11', '1998-09', '1998-11', '2000-06', '2000-07', '2000-08', '2005-05', '2005-06', '2005-07', '2005-08', '2015-11', '2018-06', '2018-07', '2018-10', '2018-12', '2019-01', '2019-02', '2019-03', '2025-04', '2025-05']
// L-023 用 macro-significance 的档位；本处 G 用同一来源复核，只为核对裂缝代码
const msTier = new Map(JSON.parse(readFileSync(here('../macro-significance-2026-11-25/inputs.json'), 'utf8')).tiers)
const w1 = rows.filter(r => r.d >= '1973-01' && r.d <= '2026-08' && ['offense', 'lean-offense', 'neutral'].includes(msTier.get(r.d)) && r.heat === 'hot' && r.n >= 3).map(r => r.d)
if (JSON.stringify(w1) !== JSON.stringify(W1_EXPECTED)) { console.error('裂缝复现失败', w1); process.exit(1) }
const missing = rows.filter(r => r.d >= '1973-01' && r.d <= '2026-08' && (r.missing || r.trendUp == null || r.dd12 == null)).map(r => r.d)
if (missing.length) { console.error('信号缺失', missing); process.exit(1) }

const out = {
  note: 'L-072 信号表（不含任何收益）。c = L-023 五道裂缝；trendUp = 当月月均价 ≥ 含当月 10 个月均价；dd12 = 月末收盘 ÷ 近 12 个月月末收盘最高 − 1；realM2 = t−1 月实际 M2 同比；netLiq13 = t 月最后一个周三净流动性 13 周变化；gsr6 = 金银比 6 个月变化；pos = t−2 月行业 12 个月正收益占比（%），posChg3 = 其 3 个月变化（百分点）。',
  sources: Object.fromEntries(Object.entries(FILES).map(([k, p]) => [k, { path: p, sha256: sha(raw[k]) }])),
  reproduction: { w1Months: w1.length, matchesL023: true },
  rows,
}
writeFileSync(here('./signals.json'), JSON.stringify(out) + '\n')
console.log('signals.json:', rows.length, 'months; W1 复现', w1.length, '个月一致')
