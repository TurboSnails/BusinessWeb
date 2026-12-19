// companyfacts 事实匹配（design 第 4.1 节「通用规则」）：
// - 每条事实按（科目、单位、起始日、结束日）区分；同一键多条时定期报告类表格优先，再按 compareFactPriority 取第一条（filed → /A → accession）；
// - 期间按天数分类（季度 / 半年累计 / 九个月累计 / 年度，含 52 / 53 周），fy / fp 只作提示；
// - TTM = 上一财年年度值 + 本年累计 − 上年同期累计，三个分量同科目同单位；累计起点必须对齐财年起点（±7 天）；
//   某科目凑不齐时整组换下一个优先科目，不跨科目拼；最近一期为年报时取年报值。
import { FY_START_TOLERANCE_DAYS, PERIOD_DAYS, TRANSITION_FORMS, compareFactPriority, isReportForm } from './fields.mjs'

const DAY = 864e5
export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY)
export const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10)
/** 同月同日早 / 晚 n 年（2 月 29 日落到 28 日） */
export const shiftYears = (d, n) => {
  const y = Number(d.slice(0, 4)) + n
  const md = d.slice(5) === '02-29' ? '02-28' : d.slice(5)
  return `${y}-${md}`
}
const near = (a, b, tol = FY_START_TOLERANCE_DAYS) => Math.abs(daysBetween(a, b)) <= tol

export function periodClass(start, end) {
  if (!start) return 'instant'
  const d = daysBetween(start, end)
  for (const [k, [lo, hi]] of Object.entries(PERIOD_DAYS)) if (d >= lo && d <= hi) return k
  return null
}

const baseForm = form => String(form ?? '').replace(/\/A$/, '')

/**
 * 一个命名空间（us-gaap / ifrs-full / dei）的事实索引：tag → unit → 去重后的事实（按结束日降序、同结束日按起始日降序）。
 * 每条附 cls（期间分类）。
 */
export function indexNamespace(ns) {
  const out = new Map()
  for (const [tag, fact] of Object.entries(ns ?? {})) {
    const units = new Map()
    for (const [unit, rows] of Object.entries(fact?.units ?? {})) {
      const best = new Map()
      for (const r of rows ?? []) {
        if (!r || typeof r.end !== 'string' || !Number.isFinite(r.val) || typeof r.filed !== 'string') continue
        const key = `${r.start ?? ''}|${r.end}`
        const prev = best.get(key)
        // 定期报告（10-K / 10-Q / 20-F / 40-F / 6-K 及过渡期、修正）里的事实优先；委托书（DEF 14A 的薪酬与业绩表把净利润
        // 四舍五入到亿）、注册说明书等只在没有定期报告值时补位（新上市公司的上年数只在 S-1 里）
        const rank = x => (isReportForm(x.form) ? 0 : 1)
        if (!prev || rank(r) < rank(prev) || (rank(r) === rank(prev) && compareFactPriority(r, prev) < 0)) best.set(key, r)
      }
      const list = [...best.values()].map(r => ({ ...r, cls: periodClass(r.start, r.end) }))
        .sort((a, b) => (a.end === b.end ? String(b.start ?? '').localeCompare(String(a.start ?? '')) : a.end < b.end ? 1 : -1))
      units.set(unit, list)
    }
    out.set(tag, units)
  }
  return out
}

export const factsOf = (index, tag, unit) => index.get(tag)?.get(unit) ?? []

/**
 * 财务事实（us-gaap、ifrs-full）里出现过的 accession：判断某次申报是否已入账 companyfacts。
 * 只有封面（dei）事实不算入账——TSM 2025 年 20-F 的封面已进 companyfacts，财务事实却没有。
 */
export function accessionSet(companyfacts) {
  const out = new Set()
  for (const [name, ns] of Object.entries(companyfacts?.facts ?? {})) {
    if (name !== 'us-gaap' && name !== 'ifrs-full') continue
    for (const fact of Object.values(ns ?? {})) for (const rows of Object.values(fact?.units ?? {})) for (const r of rows ?? []) if (r?.accn) out.add(r.accn)
  }
  return out
}

/** 某个结束日的年度值（年度期间；多条时取起始日最晚的一条，即恰好一年） */
const annualAt = (list, end) => list.find(f => f.end === end && f.cls === 'annual') ?? null

/**
 * 某科目、某单位在截止日 end 的 TTM。返回 { value, kind: 'annual' | 'ytd', parts } 或 { value: null, misaligned }。
 * misaligned：截止日有累计值，但起点对不上任何财年起点（财年变更过渡期）。
 */
export function ttmForTag(list, end) {
  const annual = annualAt(list, end)
  if (annual) return { value: annual.val, kind: 'annual', parts: [annual] }
  let misaligned = false
  const ytds = list.filter(f => f.end === end && (f.cls === 'quarter' || f.cls === 'half' || f.cls === 'nineMonths'))
    .sort((a, b) => daysBetween(b.start, b.end) - daysBetween(a.start, a.end))
  for (const ytd of ytds) {
    // 上一财年：年度事实的结束日 = 本累计起点前一天（±7 天）
    const prior = list.filter(f => f.cls === 'annual' && near(addDays(f.end, 1), ytd.start)).sort((a, b) => Math.abs(daysBetween(addDays(a.end, 1), ytd.start)) - Math.abs(daysBetween(addDays(b.end, 1), ytd.start)))[0]
    // 对不上财年起点：只有之前确有年度期间（财年改过）才算错位；新上市、还没有年报的公司只是历史不够
    // 单季期间分不清是第一季度累计还是后面的单季，不作错位证据；只看半年、九个月累计
    if (!prior) { if (ytd.cls !== 'quarter' && list.some(f => f.cls === 'annual' && f.end < ytd.start)) misaligned = true; continue }
    const priorYtd = list.filter(f => f.cls === ytd.cls && near(f.end, shiftYears(end, -1)) && near(f.start, prior.start))
      .sort((a, b) => Math.abs(daysBetween(a.end, shiftYears(end, -1))) - Math.abs(daysBetween(b.end, shiftYears(end, -1))))[0]
    if (!priorYtd) return { value: null, misaligned: false }
    return { value: prior.val + ytd.val - priorYtd.val, kind: 'ytd', parts: [prior, ytd, priorYtd] }
  }
  return { value: null, misaligned: misaligned && ytds.length > 0 }
}

/** 按科目优先级逐个尝试：第一个能算出 TTM 的科目胜出（不跨科目拼） */
export function ttmByPriority(index, tags, unit, end) {
  let misaligned = false
  for (const tag of tags) {
    const r = ttmForTag(factsOf(index, tag, unit), end)
    if (r.value != null) return { ...r, tag }
    misaligned ||= r.misaligned
  }
  return { value: null, misaligned }
}

/** 期末值（瞬时事实），按科目优先级取第一个在 end 有值的 */
export function instantAt(index, tags, unit, end, tol = 0) {
  for (const tag of tags) {
    const f = factsOf(index, tag, unit).find(x => x.cls === 'instant' && (tol ? near(x.end, end, tol) : x.end === end))
    if (f) return { value: f.val, tag, fact: f }
  }
  return null
}

/** 年报年度值序列（结束日降序），按科目优先级逐年取第一个有值的科目；只收年报类表格里的年度期间 */
export function annualSeries(index, tags, unit, annualForms) {
  const byEnd = new Map()
  for (const tag of tags) {
    for (const f of factsOf(index, tag, unit)) {
      if (f.cls !== 'annual' || !annualForms.includes(baseForm(f.form))) continue
      if (!byEnd.has(f.end)) byEnd.set(f.end, f)
    }
  }
  return [...byEnd.values()].sort((a, b) => (a.end < b.end ? 1 : -1))
}

/** 由年度序列取连续财年 FY0..FYn（相邻相隔一年 ±7 天；出现断档即停止） */
export function consecutiveYears(series, fy0End, n) {
  const out = []
  let end = fy0End
  for (let i = 0; i <= n; i++) {
    const f = series.find(x => near(x.end, end))
    if (!f) break
    out.push(f)
    end = shiftYears(f.end, -1)
  }
  return out
}

/**
 * 过渡期报告（10-KT / 10-QT）里有结束日晚于 since 的期间事实 → 视为财年变更期。读原始事实（去重前）：
 * 过渡期之后的年报会重报同一期间并在去重时胜出，只看去重结果会漏掉。
 */
export function hasTransitionSince(rawNamespace, tags, since) {
  for (const tag of tags) {
    for (const rows of Object.values(rawNamespace?.[tag]?.units ?? {})) {
      if ((rows ?? []).some(r => r?.start && TRANSITION_FORMS.includes(baseForm(r.form)) && r.end > since)) return true
    }
  }
  return false
}
