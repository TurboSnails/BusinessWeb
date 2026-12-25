// 粗算便宜价：还没按最新财报细看过的公司，用同一把尺子先量一量。只拿这家公司自己过去的贵贱比，不和同行比。
// 口径：最近十二个月每股盈利 × 它自己 2022–2025 年底的市盈率。A 股用去掉一次性的主业利润，美股用财报账面摊薄每股盈利。
// 系数是 2026-12-25 拿当时逐家细看过的 171 家（A 股 91、美股 80）对出来的：没有明显偏高偏低，一半的误差在两成内，约七成在三成内。
// 不够准到能当买点，用处是：先告诉人大概要跌多少，再把真正接近的挑出来细看。
export const ROUGH_RULES = Object.freeze({
  minYears: 3, // 至少三个年底倍数能用
  maxPe: 120, // 倍数高过这个没有意义（利润太薄）
  slumpShare: 0.6, // 那年利润不到前后两年较高者的六成，年底倍数不算数
  cap: 1.2, capPower: 0.7, // 最近一年利润高过前三年平均 1.2 倍以上的部分打折
  spike: 1.6, slump: 0.4, // 高过前三年平均 1.6 倍、或不到四成：不粗算
  slumpFive: 0.5, // 不到前五年中间值的一半也不粗算：细看过的五家对照（中海外、海螺两地、铁建、五粮液），粗算全都偏低 12%–48%
  peKnee: 20, peSlope: 0.5, // 往年倍数高过 20 倍的部分只算一半
  baseShare: 0.92, bearShare: 0.92, bearCap: 0.75,
  dropMin: 0.12, dropMax: 0.45, dropShare: 0.75, // 坏年份：过去最差一年跌幅的四分之三，限 12%–45%
})

const median = list => { const a = [...list].sort((x, y) => x - y), n = a.length; return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2 }
const mean = list => list.reduce((s, x) => s + x, 0) / list.length

/** 最近四季里有一季特别离谱（其余三季很齐，它差出七成半以上）：用其余三季的中位数顶替，挡掉一次性的钱 */
export function steadyTtm(quarters) {
  const v = quarters.map(Number)
  const sum = v.reduce((s, x) => s + x, 0)
  if (v.length !== 4) return { ttm: sum, replaced: false }
  for (let i = 0; i < 4; i++) {
    const rest = v.filter((_, j) => j !== i), m = median(rest)
    if (m > 0 && (Math.max(...rest) - Math.min(...rest)) / m <= 0.45 && Math.abs(v[i] - m) / m > 0.75) return { ttm: sum - v[i] + m, replaced: true }
  }
  return { ttm: sum, replaced: false }
}

/**
 * ttm 最近十二个月每股；annual {年: 每股}；yearEndPe {年: 年底市盈率}。
 * 返回 { gate, bear, base, med, min, years } 或 { why }（loss 亏损 / years 往年倍数不够 / spike 利润突然太高 / slump 利润塌了）
 */
export function roughPrice({ ttm, annual, yearEndPe }, rules = ROUGH_RULES) {
  if (!(ttm > 0)) return { why: 'loss' }
  const years = Object.keys(annual).map(Number).filter(y => y >= 2018).sort((a, b) => a - b)
  const recent = years.slice(-3).map(y => annual[y])
  const good = Object.entries(yearEndPe).filter(([y, pe]) => {
    if (!(pe > 0) || pe > rules.maxPe) return false
    const near = [Number(y) - 1, Number(y) + 1].map(k => annual[k]).filter(x => x > 0)
    return !near.length || annual[y] >= rules.slumpShare * Math.max(...near)
  }).map(([, pe]) => pe)
  if (good.length < rules.minYears || recent.length < 3) return { why: 'years' }
  const avg = mean(recent)
  if (!(avg > 0)) return { why: 'years' }
  const heat = ttm / avg
  if (heat > rules.spike) return { why: 'spike' }
  const five = years.slice(-5).map(y => annual[y])
  if (heat < rules.slump || (five.length >= 4 && ttm < rules.slumpFive * median(five))) return { why: 'slump' }
  const drops = years.slice(1).map((y, i) => [annual[years[i]], annual[y]]).filter(([a]) => a > 0).map(([a, b]) => Math.max(-1, b / a - 1))
  const drop = Math.min(rules.dropMax, Math.max(rules.dropMin, -Math.min(...drops) * rules.dropShare))
  const squeeze = m => m <= rules.peKnee ? m : rules.peKnee + (m - rules.peKnee) * rules.peSlope
  const eps = heat <= rules.cap ? ttm : ttm * (rules.cap / heat) ** rules.capPower
  const med = median(good), min = Math.min(...good)
  const base = eps * squeeze(med) * rules.baseShare
  const bear = Math.min(eps * (1 - drop) * squeeze(min) * rules.bearShare, base * rules.bearCap)
  return { gate: (base + 2 * bear) / 3, bear, base, med, min, years: good.length }
}

// ---------- 美股：SEC companyconcept 的每股盈利 ----------
const DAY = 86400e3
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY)

/** 披露日在拆股之前的旧数按比例换算；同一期间取最晚披露的一条。splits: [{ date, ratio }] */
export function epsPeriods(facts, splits = []) {
  const latest = new Map()
  for (const f of facts) {
    if (!f.start || !Number.isFinite(f.val)) continue
    const n = days(f.start, f.end), kind = n >= 75 && n <= 125 ? 'q' : n >= 340 && n <= 385 ? 'y' : null
    if (!kind) continue
    const id = `${kind}|${f.end}`, old = latest.get(id)
    if (!old || f.filed > old.filed) latest.set(id, { kind, start: f.start, end: f.end, filed: f.filed, val: f.val / splits.filter(s => f.filed < s.date).reduce((r, s) => r * s.ratio, 1) })
  }
  const all = [...latest.values()]
  return { quarters: all.filter(x => x.kind === 'q').sort((a, b) => a.end.localeCompare(b.end)), years: all.filter(x => x.kind === 'y').sort((a, b) => a.end.localeCompare(b.end)) }
}

/** 最近四季。年报那一季多半不单列，用全年减其余三季补；补不出或断档返回 null */
export function lastFourQuarters({ quarters, years }) {
  const list = [...quarters]
  for (const y of years) {
    if (list.some(q => Math.abs(days(q.end, y.end)) <= 10)) continue
    const parts = quarters.filter(q => days(y.start, q.start) >= -10 && days(q.end, y.end) > 0)
    if (parts.length === 3) list.push({ kind: 'q', start: parts.at(-1).end, end: y.end, val: y.val - parts.reduce((s, q) => s + q.val, 0), derived: true })
  }
  const last = list.sort((a, b) => a.end.localeCompare(b.end)).slice(-4)
  const span = last.length === 4 ? days(last[0].end, last[3].end) : 0
  return span >= 240 && span <= 290 ? last : null
}

/** 财年归到日历年：6 月及以后结束算当年，之前结束算上一年 */
export const fiscalYearOf = end => Number(end.slice(0, 4)) - (Number(end.slice(5, 7)) < 6 ? 1 : 0)

// ---------- 东财 F10：按累计报告期给的每股盈利 ----------
/**
 * rows: [{ end, kind: 'q1'|'h1'|'q3'|'fy', eps }]，新的在前；报告期在拆股之前的按比例换算。
 * 最近十二个月 = 上个全年 + 今年累计 − 去年同期。四季都拆得出来时另给 quarters（挡一次性的钱要用）；半年报公司没有。
 */
export function cumulativeEps(rows, splits = []) {
  const list = rows.map(r => ({ ...r, eps: r.eps / splits.filter(s => r.end < s.date).reduce((x, s) => x * s.ratio, 1) }))
  const last = list[0]
  if (!last) return null
  const annual = {}
  for (const r of list) if (r.kind === 'fy') annual[fiscalYearOf(r.end)] ??= r.eps
  const kinds = ['q1', 'h1', 'q3', 'fy'], gone = { q1: 91, h1: 183, q3: 274, fy: 365 } // 累计到这一期，离财年开始多少天
  const near = (kind, end, back) => list.find(r => r.kind === kind && Math.abs(days(r.end, end) - back) <= 20)
  /** 到 end 这一期为止、本财年逐季的每股盈利；缺一期就没有 */
  const split = (kind, end) => {
    const sums = kinds.slice(0, kinds.indexOf(kind) + 1).map(k => near(k, end, gone[kind] - gone[k])?.eps)
    return sums.includes(undefined) ? null : sums.map((v, i) => v - (sums[i - 1] ?? 0))
  }
  if (last.kind === 'fy') return { period: last.end, ttm: last.eps, annual, quarters: split('fy', last.end) ?? undefined }
  const prior = near(last.kind, last.end, 365), fy = near('fy', last.end, gone[last.kind])
  if (!prior || !fy) return null
  const before = split('fy', fy.end), done = split(last.kind, last.end)
  return { period: last.end, ttm: fy.eps + last.eps - prior.eps, annual, quarters: before && done ? [...before.slice(done.length), ...done] : undefined }
}
