// 策略 K 线公共库 · 对账：从净值序列独立计算期末财富、CAGR、峰谷回撤，与冻结研究值比较，超差抛错（调用方不写文件）。
const DAY_MS = 86_400_000
const dayNo = d => Date.parse(`${d}T00:00:00Z`) / DAY_MS

export class ReconcileError extends Error {
  constructor(message, detail) {
    super(message)
    this.name = 'ReconcileError'
    this.detail = detail
  }
}

/**
 * 净值序列的独立统计。
 * @param {Array<[string, number]>} nav  [[YYYY-MM-DD, 净值]]，按日期升序；首点是起算点
 * @param {{yearDays?: number, basis?: 'calendar'|'periods'}} [o]
 *   basis 'calendar'（默认）：年数 = 首末日历日差 / yearDays（yearDays 默认 365.25，ETF 研究口径）；
 *   basis 'periods'：年数 = (点数 − 1) / yearDays（L-039 口径：365 日 / 年，按收益期数）
 * @returns {{finalWealth:number, cagr:number, mdd:number, firstDay:string, lastDay:string, years:number, peakDay:string, troughDay:string}}
 */
export function navStats(nav, { yearDays = 365.25, basis = 'calendar' } = {}) {
  if (!Array.isArray(nav) || nav.length < 2) throw new ReconcileError('净值序列少于两点')
  let peak = nav[0][1], peakDay = nav[0][0], dd = 0, ddPeakDay = peakDay, troughDay = peakDay
  let prev = null
  for (const [day, v] of nav) {
    if (!(Number.isFinite(v) && v > 0)) throw new ReconcileError(`净值非正或非有限：${day} ${v}`)
    if (prev !== null && !(day > prev)) throw new ReconcileError(`净值日期未升序：${prev} → ${day}`)
    prev = day
    if (v > peak) { peak = v; peakDay = day }
    const d = v / peak - 1
    if (d < dd) { dd = d; ddPeakDay = peakDay; troughDay = day }
  }
  const [firstDay, first] = nav[0]
  const [lastDay, last] = nav[nav.length - 1]
  const years = basis === 'periods' ? (nav.length - 1) / yearDays : (dayNo(lastDay) - dayNo(firstDay)) / yearDays
  const finalWealth = last / first
  return { finalWealth, cagr: finalWealth ** (1 / years) - 1, mdd: dd, firstDay, lastDay, years, peakDay: ddPeakDay, troughDay }
}

/**
 * 与冻结值对账，返回 StrategyTrack.reconcile；任何超差（年化、回撤、首末日）都抛 ReconcileError。
 * @param {object} o
 * @param {string} o.ref  冻结值出处：文件 + JSON 字段
 * @param {{cagr:number, mdd:number, firstDay:string, lastDay:string}} o.expected  小数（0.0681 = 6.81%），回撤为负
 * @param {Array<[string, number]>} o.nav
 * @param {number} [o.tol=0.0005]  年化、回撤的允许误差（小数）
 * @param {string} o.basis  回撤频率与费用口径
 * @param {Array<{name:string, ok:boolean, detail?:string}>} [o.checks]  其他逐期核对项；ok=false 同样抛错
 * @param {{yearDays?:number, basis?:'calendar'|'periods'}} [o.stats]
 */
export function reconcileNav({ ref, expected, nav, tol = 0.0005, basis, checks = [], stats: statOpts }) {
  const s = navStats(nav, statOpts)
  const recomputed = { cagr: s.cagr, mdd: s.mdd, firstDay: s.firstDay, lastDay: s.lastDay }
  const problems = []
  if (!(Math.abs(recomputed.cagr - expected.cagr) <= tol)) problems.push(`年化 ${pct(recomputed.cagr)} ≠ 冻结值 ${pct(expected.cagr)}（容差 ${tol * 100} 个百分点）`)
  if (!(Math.abs(recomputed.mdd - expected.mdd) <= tol)) problems.push(`回撤 ${pct(recomputed.mdd)} ≠ 冻结值 ${pct(expected.mdd)}`)
  if (recomputed.firstDay !== expected.firstDay) problems.push(`首日 ${recomputed.firstDay} ≠ ${expected.firstDay}`)
  if (recomputed.lastDay !== expected.lastDay) problems.push(`末日 ${recomputed.lastDay} ≠ ${expected.lastDay}`)
  for (const c of checks) if (!c.ok) problems.push(`核对失败：${c.name}${c.detail ? `（${c.detail}）` : ''}`)
  if (problems.length) throw new ReconcileError(`对账失败 [${ref}]：${problems.join('；')}`, { expected, recomputed, checks })
  return { mode: 'performance', ref, expected, recomputed, tol, checks, basis }
}

export const pct = x => (x === null ? 'null' : `${(x * 100).toFixed(4)}%`)

/** 一行对账输出（expected vs recomputed），供导出脚本打印 */
export function reconcileLine(name, r) {
  const e = r.expected, c = r.recomputed
  return `${name}: 年化 expected ${pct(e.cagr)} / recomputed ${pct(c.cagr)}；回撤 expected ${pct(e.mdd)} / recomputed ${pct(c.mdd)}；${c.firstDay}→${c.lastDay}；tol ${r.tol}`
}

/**
 * 收盘一致性闸：两个来源按日期对齐，相对差 > rel 的日数计数。
 * @param {Array<[string, number]>} a
 * @param {Array<[string, number]>} b
 * @returns {{common:number, onlyA:number, onlyB:number, bad:number, maxRel:number}}
 */
export function closeConsistency(a, b, rel = 0.001) {
  const mb = new Map(b)
  let common = 0, bad = 0, maxRel = 0
  for (const [d, v] of a) {
    const w = mb.get(d)
    if (w === undefined) continue
    common++
    const r = Math.abs(v / w - 1)
    if (r > rel) bad++
    if (r > maxRel) maxRel = r
  }
  return { common, onlyA: a.length - common, onlyB: b.length - common, bad, maxRel }
}

/** 展示用净值取 8 位有效数字 */
export const sig8 = v => Number(v.toPrecision(8))
export const sigNav = nav => nav.map(([d, v]) => [d, sig8(v)])

/**
 * 「序列化后重读」的展示闸：把将要落盘的净值按 JSON 往返一次，重算年化、回撤，与原引擎未舍入值比较。
 * 原引擎闸门（reconcileNav，用未舍入净值）与这道闸分开：前者证明引擎对，后者证明公开文件里的净值读者重算也对。
 * @returns {{name:string, ok:boolean, detail:string}}
 */
export function roundtripCheck(label, publicNav, engine, { tol = 1e-6, stats } = {}) {
  const back = navStats(JSON.parse(JSON.stringify(publicNav)), stats)
  const dc = back.cagr - engine.cagr, dm = back.mdd - engine.mdd
  return {
    name: `落盘净值重读（${label}）：年化、回撤与原引擎未舍入值相差不超过 ${tol}（小数）`,
    ok: Math.abs(dc) <= tol && Math.abs(dm) <= tol,
    detail: `年化差 ${dc.toExponential(2)}、回撤差 ${dm.toExponential(2)}；净值取 8 位有效数字`,
  }
}

/**
 * 只有读数、还没有收益的前推条目：不写 0 绩效，cagr / mdd 为 null，只核对读数条数与日期。
 */
export function reconcileReadings({ ref, firstDay, lastDay, checks = [], basis }) {
  const bad = checks.filter(c => !c.ok)
  if (bad.length) throw new ReconcileError(`读数核对失败 [${ref}]：${bad.map(c => `${c.name}${c.detail ? `（${c.detail}）` : ''}`).join('；')}`, { checks })
  const side = { cagr: null, mdd: null, firstDay, lastDay }
  return { mode: 'readings-only', ref, expected: { ...side }, recomputed: { ...side }, tol: 0, checks, basis }
}
