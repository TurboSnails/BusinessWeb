// companyfacts 事实匹配（design 第 4.1 节「通用规则」）：
// - 每条事实按（科目、单位、起始日、结束日）区分；同一键多条时定期报告类表格优先，再按 compareFactPriority 取第一条（filed → /A → accession）；
// - 期间按天数分类（季度 / 半年累计 / 九个月累计 / 年度，含 52 / 53 周），fy / fp 只作提示；
// - TTM = 上一财年年度值 + 本年累计 − 上年同期累计，三个分量同科目同单位；累计起点必须对齐财年起点（±7 天）；
//   某科目凑不齐时整组换下一个优先科目，不跨科目拼；最近一期为年报时取年报值。
import { ANNUAL_FORMS, FY_START_TOLERANCE_DAYS, PERIOD_DAYS, TRANSITION_FORMS, compareFactPriority, isReportForm } from './fields.mjs'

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
const annualForm = form => {
  const base = String(form ?? '').replace(/\/A$/, '')
  return ANNUAL_FORMS.includes(base) || base === '10-KT'
}
const pickBetter = (prev, r) => {
  // 定期报告（10-K / 10-Q / 20-F / 40-F / 6-K 及过渡期、修正）里的事实优先；委托书（DEF 14A 的薪酬与业绩表把净利润
  // 四舍五入到亿）、注册说明书等只在没有定期报告值时补位（新上市公司的上年数只在 S-1 里）
  const rank = x => (isReportForm(x.form) ? 0 : 1)
  return !prev || rank(r) < rank(prev) || (rank(r) === rank(prev) && compareFactPriority(r, prev) < 0)
}
const sortFacts = best => [...best.values()].map(r => ({ ...r, cls: periodClass(r.start, r.end) }))
  .sort((a, b) => (a.end === b.end ? String(b.start ?? '').localeCompare(String(a.start ?? '')) : a.end < b.end ? 1 : -1))

export function indexNamespace(ns) {
  const out = new Map()
  const annual = new Map()
  const annualByPeriod = new Map()
  for (const [tag, fact] of Object.entries(ns ?? {})) {
    const units = new Map()
    const annualUnits = new Map()
    for (const [unit, rows] of Object.entries(fact?.units ?? {})) {
      const best = new Map()
      const bestAnnual = new Map()
      for (const r of rows ?? []) {
        if (!r || typeof r.end !== 'string' || !Number.isFinite(r.val) || typeof r.filed !== 'string') continue
        const key = `${r.start ?? ''}|${r.end}`
        if (pickBetter(best.get(key), r)) best.set(key, r)
        if (!annualForm(r.form)) continue
        if (pickBetter(bestAnnual.get(key), r)) bestAnnual.set(key, r)
        const pk = `${unit}|${key}`
        const bucket = annualByPeriod.get(pk) ?? new Map()
        const prev = bucket.get(tag)
        if (!prev || compareFactPriority(r, prev) < 0) bucket.set(tag, { tag, unit, start: r.start ?? '', end: r.end, accn: r.accn ?? '', filed: r.filed, form: r.form ?? '' })
        annualByPeriod.set(pk, bucket)
      }
      units.set(unit, sortFacts(best))
      annualUnits.set(unit, sortFacts(bestAnnual))
    }
    out.set(tag, units)
    annual.set(tag, annualUnits)
  }
  Object.defineProperty(out, 'annual', { value: annual })
  Object.defineProperty(out, 'annualByPeriod', { value: annualByPeriod })
  return out
}

export const factsOf = (index, tag, unit) => index.get(tag)?.get(unit) ?? []
export const annualFactsOf = (index, tag, unit) => index.annual?.get(tag)?.get(unit) ?? []
/** 营收 TTM：该期已有年报营收时，年度分量只用年报表格事实；没有年报时（S-1、6-K）仍用最新事实。累计分量用最新事实。 */
const ttmFacts = (index, tag, unit, check) => {
  if (!check) return factsOf(index, tag, unit)
  const latest = factsOf(index, tag, unit)
  const yearly = annualFactsOf(index, tag, unit)
  const covered = f => check.totals.some(t => annualFactsOf(index, t, unit).some(a => a.start === f.start && a.end === f.end))
  const keys = new Set(yearly.map(f => `${f.start ?? ''}|${f.end}`))
  return [...latest.filter(f => f.cls !== 'annual' || (!keys.has(`${f.start ?? ''}|${f.end}`) && !covered(f))), ...yearly]
}
const annualPart = f => f?.cls === 'annual' && annualForm(f?.form)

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

/** 合并口径校验的容差：同期两个数相差不到 0.05% 视为同一数（四舍五入精度不同） */
export const TOTAL_TOLERANCE = 5e-4
const differs = (a, b) => Math.abs(a - b) > Math.max(Math.abs(a), Math.abs(b)) * TOTAL_TOLERANCE

const samePeriod = (index, tag, unit, f) => factsOf(index, tag, unit).find(x => x.start === f.start && x.end === f.end) ?? null
const sameAnnualPeriod = (index, tag, unit, f) => annualFactsOf(index, tag, unit).find(x => x.start === f.start && x.end === f.end) ?? null
const periodBucket = (index, unit, f) => index.annualByPeriod?.get(`${unit}|${f.start ?? ''}|${f.end}`)
/** 该期总额科目里最晚的一份年报。后来的 10-Q 比较栏不改变年报范围。 */
function latestAnnualTotal(index, totals, unit, f) {
  const bucket = periodBucket(index, unit, f)
  if (!bucket) return null
  let best = null
  for (const tag of totals) {
    const row = bucket.get(tag)
    if (row && (!best || compareFactPriority(row, best) < 0)) best = row
  }
  return best
}
/** 旧科目只有在更晚的年报重述了该期、且该年报不再包含这个科目时，才算离开同一次申报的范围。同日 /A 按 compareFactPriority 算更晚。 */
const inScope = (index, totals, tag, unit, f) => {
  if (f?.cls !== 'annual' && periodClass(f?.start, f?.end) !== 'annual') return true
  const latest = latestAnnualTotal(index, totals, unit, f)
  if (!latest || !f?.filed || compareFactPriority(f, latest) <= 0) return true
  return periodBucket(index, unit, f)?.get(tag)?.accn === latest.accn
}
const scopedPeriod = (index, totals, tag, unit, f, annual = false) => {
  const o = (annual ? sameAnnualPeriod : samePeriod)(index, tag, unit, f)
  return o && inScope(index, totals, tag, unit, o) ? o : null
}
/** 总额科目先丢掉离开最新年报范围的事实，再做勾稽和取大。离开范围不等于被勾稽否决。年报序列用年报表格事实，不被后来的 10-Q 比较栏盖掉。 */
const scopedFacts = (index, totals, tag, unit, annual = false) => {
  const list = annual ? annualFactsOf(index, tag, unit) : factsOf(index, tag, unit)
  return totals?.includes(tag) ? list.filter(f => inScope(index, totals, tag, unit, f)) : list
}
/** 同期与 f 不一致、且仍属于该期最新申报范围的其他总额科目事实 */
const conflicting = (index, totals, tag, unit, f, annual = false) => totals.filter(t => t !== tag).map(t => scopedPeriod(index, totals, t, unit, f, annual)).filter(o => o && differs(o.val, f.val))

/**
 * 同一期间损益表勾稽出的营收，返回 [{ value, strong }]。ties = { income, totalCosts, opex, gross, cost }。
 * 强证据只来自能独立闭合的报表关系（复审第 3 轮）；只凭某个营收候选恰好对得上，不能确认费用是否含营业成本：
 *  - 弱：毛利 + 营业成本（每个有值的营业成本科目各一项）；只否决比它小的候选。
 *  - 强（毛利与营业成本都在）：营业利润 + 费用 = 毛利 + 营业成本（费用含营业成本，整表闭合），或营业利润 + 费用 = 毛利
 *    （费用在毛利线以下，与营业成本不重叠；营业成本只有一个值时）→ 毛利 + 营业成本是强证据。成本费用合计（CostsAndExpenses）
 *    与局部营业费用（OperatingExpenses）都只能这样闭合才算。
 *  - 强（单步式：没有毛利小计；营业成本若有，是成本费用合计里的一行）：只认成本费用合计，营收 − CostsAndExpenses = 营业利润，
 *    营收 = 营业利润 + CostsAndExpenses；局部营业费用不算。
 *  - 有毛利却没有营业成本、或有毛利与营业成本但闭合不了：没有强证据。
 *  - 多组强证据指向不同的值时全部作废（证据冲突，按没有证据处理：取同期总额候选的最大值，见 totalStatus）。
 */
export function tieValues(index, ties, unit, f, annual = false) {
  if (!ties || Array.isArray(ties)) return []
  const at = tag => (tag ? (annual ? sameAnnualPeriod : samePeriod)(index, tag, unit, f)?.val ?? null : null)
  const gp = at(ties.gross), oi = at(ties.income)
  const costs = [...new Set((ties.cost ?? []).map(at).filter(v => v != null))]
  const out = gp == null ? [] : costs.map(c => ({ value: gp + c, strong: false }))
  if (oi == null) return out
  const totalCosts = (ties.totalCosts ?? []).map(at).filter(x => x != null)
  const opex = (ties.opex ?? []).map(at).filter(x => x != null)
  const strong = []
  if (gp != null && costs.length) {
    for (const x of [...totalCosts, ...opex]) {
      const v = oi + x
      const c = costs.find(c => !differs(v, gp + c))
      if (c != null) strong.push(gp + c)
      else if (!differs(v, gp) && costs.length === 1) strong.push(gp + costs[0])
    }
  } else if (gp == null) {
    for (const x of totalCosts) strong.push(oi + x)
  }
  const distinct = strong.filter((v, i) => strong.findIndex(w => !differs(v, w)) === i)
  if (distinct.length === 1) out.push({ value: distinct[0], strong: true })
  return out
}

/**
 * 合并口径校验（营收）：某总额科目在期间 f 的值，与同期其他总额科目（totals）不一致时，用损益表勾稽判断哪个是合并总额。
 * 强勾稽（见 tieValues：能独立闭合的报表关系）能确认合计；弱勾稽（毛利 + 营业成本）只能确认
 * 「算毛利用的那行」——它可能是不含其他收入的净销售额（Dollar Tree），所以只用来否决比它小的值（分部、口径更窄）。
 *  - 'ok'：同期没有不一致的总额科目，或本值强勾稽得上；弱勾稽只在本值等于勾稽值、且没有更大的冲突候选时，
 *    才确认「更小的候选已被否决、本值是剩下的最大候选」（NetApp 式）。弱勾稽命中较小值时，更大候选仍在，不算确认；
 *  - 'rejected'：另一个不一致的总额科目强勾稽得上，或它弱勾稽得上且比本值大（本值是分部或口径更窄的值）；
 *  - 'ambiguous'：没有勾稽证据。复审第 4 轮起不再按冻结的科目优先级取值，改取同期总额候选（未被否决的）中的最大值——
 *    合并总额不会小于它的组成部分（合同收入、分部栏）；行置 REVENUE_UNVERIFIED（营收口径待核）。第 3 轮后只有局部营业
 *    费用的报表（资管、Kopin 式）按优先级会取到较窄的值，进了排序、筛选与增长率。
 */
export function totalStatus(index, { totals, ties }, tag, unit, f, annual = false) {
  if (!inScope(index, totals, tag, unit, f)) return 'rejected'
  const others = conflicting(index, totals, tag, unit, f, annual)
  if (!others.length) return 'ok'
  const tv = tieValues(index, ties, unit, f, annual)
  const tied = (v, strong) => tv.some(t => (!strong || t.strong) && !differs(t.value, v))
  if (tied(f.val, true)) return 'ok'
  if (others.some(o => tied(o.val, true))) return 'rejected'
  if (others.some(o => o.val > f.val && tied(o.val, false))) return 'rejected'
  // 弱勾稽只否决更小的候选。本值对得上且没有更大冲突时，剩下的就是这一个最大候选。
  if (tied(f.val, false) && !others.some(o => o.val > f.val)) return 'ok'
  return 'ambiguous'
}

/** 这一期的总额冲突有没有被独立确认。后备科目发布时要把未确认的冲突带上，不能标 plain。 */
function periodConflictCarried(index, check, unit, f, annual = false) {
  const found = []
  for (const tag of check.totals) {
    const o = scopedPeriod(index, check.totals, tag, unit, f, annual)
    if (o) found.push({ tag, f: o })
  }
  if (found.length < 2 || !found.some((a, i) => found.slice(i + 1).some(b => differs(a.f.val, b.f.val)))) return false
  const statuses = found.map(x => totalStatus(index, check, x.tag, unit, x.f, annual))
  if (statuses.includes('ambiguous')) return true
  const confirmed = found.filter((_, i) => statuses[i] === 'ok')
  return !(confirmed.length === 1 && !differs(confirmed[0].f.val, f.val))
}

/**
 * 按科目优先级逐个尝试：第一个能算出 TTM 的科目胜出（不跨科目拼）。
 * check（营收的合并口径校验，{ totals, ties }）：totals 里的科目，任一分量被判为 rejected 时换下一个 totals 科目；
 * 一旦有科目被否决，之后只看 totals 里排在后面的科目（跳过中间不在 totals 里的后备科目，继续遍历——复审第 2 轮：
 * 原实现在第一个非总额科目处退出，漏掉排在后面的 SalesRevenueNet），且替代科目的每个分量都必须是 'ok'（有勾稽证据
 * 或与同期其他总额科目一致）；找不到这样的替代时 TTM 留空（范围无法确认），不落到后备科目。
 * 没有被否决时，选中科目任一分量是 'ambiguous'（候选冲突、没有证据）→ 复审第 4 轮：在每个能凑齐三个分量、且没有分量
 * 被否决的总额科目里取 TTM 最大的那个（同一科目内相减，不跨科目拼），返回 unverified: true；被否决又没有替代而留空
 * 时也返回 unverified: true（营收口径待核）。
 * 返回值带 basis（同比、CAGR 判断两端是否可比用）：'plain' 同期没有不一致的总额科目；'evidence' 有冲突、由勾稽证据确认
 * （含被否决后的替代）；'max' 冲突又没有证据、取最大值。
 */
export function ttmByPriority(index, tags, unit, end, { check = null } = {}) {
  let misaligned = false, rejected = false
  for (const tag of tags) {
    const isTotal = !!check?.totals.includes(tag)
    if (rejected && !isTotal) continue
    const r = ttmForTag(ttmFacts(index, tag, unit, check), end)
    // 被排除的年度值仍用原来的日期判断累计起点是否对齐财年；只是不参加 TTM 计算。
    if (check && r.misaligned && !ttmForTag(factsOf(index, tag, unit), end).misaligned) r.misaligned = false
    if (isTotal && r.value != null && r.parts.some(p => !inScope(index, check.totals, tag, unit, p))) { misaligned ||= r.misaligned; continue }
    if (r.value != null) {
      if (isTotal) {
        const status = r.parts.map(p => totalStatus(index, check, tag, unit, p, annualPart(p)))
        if (status.includes('rejected')) { rejected = true; continue }
        if (rejected && status.some(x => x !== 'ok')) continue
        if (status.includes('ambiguous')) return { ...maxTotalTtm(index, check, unit, end), misaligned, basis: 'max', unverified: true }
        const conflict = rejected || r.parts.some(p => conflicting(index, check.totals, tag, unit, p, annualPart(p)).length)
        return { ...r, tag, basis: conflict ? 'evidence' : 'plain' }
      }
      const carried = check && r.parts.some(p => periodConflictCarried(index, check, unit, p, annualPart(p)))
      return carried ? { ...r, tag, basis: 'max', unverified: true } : { ...r, tag, basis: 'plain' }
    }
    misaligned ||= r.misaligned
  }
  return { value: null, misaligned, rejected, unverified: rejected }
}

/** 冲突又没有证据时：各总额科目各自的 TTM（三个分量同科目、都没有被否决）里取最大的 */
function maxTotalTtm(index, check, unit, end) {
  let best = null
  for (const tag of check.totals) {
    const r = ttmForTag(ttmFacts(index, tag, unit, check), end)
    if (r.value == null || r.parts.some(p => !inScope(index, check.totals, tag, unit, p) || totalStatus(index, check, tag, unit, p, annualPart(p)) === 'rejected')) continue
    if (!best || r.value > best.value) best = { ...r, tag }
  }
  return best
}

/** 期末值（瞬时事实），按科目优先级取第一个在 end 有值的 */
export function instantAt(index, tags, unit, end, tol = 0) {
  for (const tag of tags) {
    const f = factsOf(index, tag, unit).find(x => x.cls === 'instant' && (tol ? near(x.end, end, tol) : x.end === end))
    if (f) return { value: f.val, tag, fact: f }
  }
  return null
}

/**
 * 年报年度值序列（结束日降序），按科目优先级逐年取第一个有值的科目；只收年报类表格里的年度期间。
 * check（营收的合并口径校验）：选中的 totals 科目被判 rejected 时改用同期勾稽得上的另一个总额科目（没有就这一年为空）。
 * 'ambiguous'（候选冲突、没有证据，复审第 4 轮）：取同期未被否决的年报类总额候选里的最大值，带 unverified: true。
 * 被否决又没有替代：留成占位 { end, val: null, unverified: true, stop: true }，连续财年到这一年为止（与此前把这一年从
 * 序列里去掉的结果相同）。离开最新年报范围的旧总额科目先排除，不走否决替代路径。序列里每项带 tag 与 basis（含义同 ttmByPriority）。
 */
export function annualSeries(index, tags, unit, annualForms, { check = null } = {}) {
  const ok = f => f.cls === 'annual' && annualForms.includes(baseForm(f.form))
  const byEnd = new Map()
  for (const tag of tags) {
    for (const f of (check ? scopedFacts(index, check.totals, tag, unit, true) : annualFactsOf(index, tag, unit))) if (ok(f) && !byEnd.has(f.end)) byEnd.set(f.end, { f, tag })
  }
  const out = []
  for (const { f, tag } of byEnd.values()) {
    if (!check?.totals.includes(tag)) {
      const carried = !!check && periodConflictCarried(index, check, unit, f, true)
      out.push(carried ? { ...f, tag, basis: 'max', unverified: true } : { ...f, tag, basis: 'plain' })
      continue
    }
    const status = totalStatus(index, check, tag, unit, f, true)
    if (status === 'ok') { out.push({ ...f, tag, basis: conflicting(index, check.totals, tag, unit, f, true).length ? 'evidence' : 'plain' }); continue }
    if (status === 'ambiguous') {
      const [t, best] = check.totals.map(t => [t, t === tag ? f : scopedPeriod(index, check.totals, t, unit, f, true)])
        .filter(([t, o]) => o && ok(o) && totalStatus(index, check, t, unit, o, true) !== 'rejected')
        .reduce((a, b) => (b[1].val > a[1].val ? b : a))
      out.push({ ...best, tag: t, basis: 'max', unverified: true })
      continue
    }
    const alt = check.totals.filter(t => t !== tag).map(t => [t, scopedPeriod(index, check.totals, t, unit, f, true)]).find(([t, o]) => o && ok(o) && totalStatus(index, check, t, unit, o, true) === 'ok')
    out.push(alt ? { ...alt[1], tag: alt[0], basis: 'evidence' } : { start: f.start, end: f.end, cls: f.cls, val: null, unverified: true, stop: true })
  }
  return out.sort((a, b) => (a.end < b.end ? 1 : -1))
}

/** 由年度序列取连续财年 FY0..FYn（相邻相隔一年 ±7 天；出现断档或 stop 占位即停止，stop 占位本身计入） */
export function consecutiveYears(series, fy0End, n) {
  const out = []
  let end = fy0End
  for (let i = 0; i <= n; i++) {
    const f = series.find(x => near(x.end, end))
    if (!f) break
    out.push(f)
    if (f.stop) break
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
