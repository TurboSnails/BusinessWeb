// 由一家发行人的 companyfacts（+ submissions 的 SIC、财年末）算出选股器一行（口径见 fields.mjs 冻结表）。
// 纯函数、不联网；结果只由输入决定（同一输入逐字节相同）。
import { sicFinancialKind, isShellSic } from '../sec-facts.mjs'
import { ANNUAL_FORMS, FLAG, MVP_FIELDS, MVP_METRIC_KEYS, compareFactPriority, isReportForm, sicSector } from './fields.mjs'
import { annualSeries, consecutiveYears, daysBetween, factsOf, hasTransitionSince, indexNamespace, instantAt, shiftYears, ttmByPriority } from './facts.mjs'

const FIELD = Object.fromEntries(MVP_FIELDS.map(f => [f.key, f]))
const TTM_KEYS = MVP_FIELDS.filter(f => f.kind === 'ttm').map(f => f.key)
const INSTANT_KEYS = ['totalAssets', 'totalLiabilities', 'equity', 'preferred', 'minority']
const FLOW_FOR_END = ['revenue', 'netIncome', 'ocf']
const ANNUAL_WITH_T = [...ANNUAL_FORMS, '10-KT']
export const FINANCIAL_NAMESPACES = Object.freeze(['us-gaap', 'ifrs-full'])

const tagsOf = (spec, ifrs) => (ifrs ? spec.ifrs : spec.gaap)
const round = v => (v == null || !Number.isFinite(v) ? null : Math.abs(v) >= 1000 ? Math.round(v) : Number(v.toPrecision(10)))
const ratio = v => (v == null || !Number.isFinite(v) ? null : Number(v.toFixed(6)))

/** 选命名空间：us-gaap 与 ifrs-full 都有时取最近一期（总资产或净利润）更新的那个 */
function pickNamespace(facts) {
  const latest = (ns, tags) => {
    let best = ''
    for (const tag of tags) for (const rows of Object.values(facts?.[ns]?.[tag]?.units ?? {})) for (const r of rows ?? []) if (r?.end > best) best = r.end
    return best
  }
  const gaap = latest('us-gaap', ['Assets', 'NetIncomeLoss', 'Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax'])
  const ifrs = latest('ifrs-full', ['Assets', 'ProfitLossAttributableToOwnersOfParent', 'Revenue'])
  if (!gaap && !ifrs) return null
  return ifrs > gaap ? 'ifrs-full' : 'us-gaap'
}

/** 报告币种：总资产、净利润、营收事实里最新一条的三位币种单位 */
function reportCurrency(index, ifrs) {
  let best = null
  for (const key of ['totalAssets', 'netIncome', 'revenue']) {
    for (const tag of tagsOf(FIELD[key].tags, ifrs)) {
      for (const [unit, list] of index.get(tag) ?? []) {
        if (!/^[A-Z]{3}$/.test(unit) || !list.length) continue
        const f = list[0]
        if (!best || f.end > best.end || (f.end === best.end && compareFactPriority(f, best.f) < 0)) best = { unit, end: f.end, f }
      }
    }
  }
  return best?.unit ?? null
}

/** 封面股数（companyfacts dei，只有不分类别的值）：最近一次申报、最近口径日；同一口径日多个值说明是多类股 */
export function deiShares(dei, periodEnd) {
  const rows = Object.values(dei?.EntityCommonStockSharesOutstanding?.units ?? {}).flat().filter(r => Number.isFinite(r?.val) && r.end && r.filed)
  if (!rows.length) return null
  const filed = rows.map(r => r.filed).sort().at(-1)
  const latest = rows.filter(r => r.filed === filed)
  const end = latest.map(r => r.end).sort().at(-1)
  const at = latest.filter(r => r.end === end)
  // 口径日早于最近资产负债表日一年以上：多类股改按维度申报后，companyfacts 只剩多年前的旧值（伯克希尔停在 2011 年）
  if (periodEnd && daysBetween(end, periodEnd) > 400) return { stale: true, asOf: end }
  return { value: at.reduce((s, r) => s + r.val, 0), asOf: end, accn: at[0].accn ?? null, classes: at.length }
}

/** 公众流通市值（美元，年报封面）；口径日早于最近资产负债表日两年以上视为过期 */
function publicFloat(dei, periodEnd) {
  const rows = (dei?.EntityPublicFloat?.units?.USD ?? []).filter(r => Number.isFinite(r?.val) && r.end && r.filed)
  if (!rows.length) return null
  const best = [...rows].sort((a, b) => (a.end === b.end ? compareFactPriority(a, b) : a.end < b.end ? 1 : -1))[0]
  if (periodEnd && daysBetween(best.end, periodEnd) > 730) return null
  return best.val
}

/**
 * 营收同比、CAGR 的两端是否可比（复审第 4 轮）：两端都没有总额科目冲突（basis 'plain'）时照常；任一端有冲突时，
 * 两端须是同一总额科目，且不能一端是无证据冲突期取的最大值（'max'）、另一端是证据确认值（'evidence'）。
 */
export function comparable(a, b) {
  if (!a || !b) return true
  if (a.basis === 'plain' && b.basis === 'plain') return true
  if (a.tag !== b.tag) return false
  return !((a.basis === 'max' && b.basis === 'evidence') || (a.basis === 'evidence' && b.basis === 'max'))
}

/**
 * companyfacts + submissions → 行（对象形式，metrics 在 v 里）。cover：buildSecurities 的结果（股数、旗标）。
 * 返回 { issuer, reportCcy, fyEnd, lastForm, filed, periodEnd, ttmEnd, sharesAsOf, flags, sector, sic, annualForm, v }。
 */
export function computeIssuerRow({ cik, companyfacts, submissions, structure = null }) {
  const v = Object.fromEntries(MVP_METRIC_KEYS.map(k => [k, null]))
  const sic = Number(submissions?.sic) || null
  let flags = structure?.flags ?? 0
  if (sicFinancialKind(sic)) flags |= FLAG.FINANCIAL
  if (isShellSic(sic)) flags |= FLAG.SHELL
  const fyEndRaw = String(submissions?.fiscalYearEnd ?? '')
  const fyEnd = /^\d{4}$/.test(fyEndRaw) ? `${fyEndRaw.slice(0, 2)}-${fyEndRaw.slice(2)}` : null
  const base = { issuer: cik, reportCcy: 'USD', fyEnd, lastForm: null, filed: null, periodEnd: null, ttmEnd: null, sharesAsOf: structure?.sharesAsOf ?? null, sic, sector: sicSector(sic), annualForm: null, hasFinancials: false }
  const facts = companyfacts?.facts
  const nsName = facts ? pickNamespace(facts) : null
  if (!nsName) {
    v.sharesOut = structure?.sharesOut ?? null
    return { ...base, flags, v }
  }
  const ifrs = nsName === 'ifrs-full'
  if (ifrs) flags |= FLAG.IFRS
  const index = indexNamespace(facts[nsName])
  const ccy = reportCurrency(index, ifrs) ?? 'USD'

  // 最近一次财报申报（表格类型与申报日）
  let last = null
  // 只看财务命名空间：封面（dei）事实先于财务事实入账时（TSM 2025 年 20-F），不能据此认为财报已更新
  for (const [ns, nsFacts] of Object.entries(facts)) if (FINANCIAL_NAMESPACES.includes(ns)) for (const fact of Object.values(nsFacts ?? {})) for (const rows of Object.values(fact?.units ?? {})) {
    for (const r of rows ?? []) if (r?.filed && isReportForm(r.form) && (!last || compareFactPriority(r, last) < 0)) last = r
  }
  // 最近年报类表格（决定 20-F / 40-F 封面规则）
  let annual = null
  for (const rows of Object.values(facts.dei ?? {}).flatMap(f => Object.values(f?.units ?? {}))) for (const r of rows ?? []) {
    if (ANNUAL_FORMS.includes(String(r?.form ?? '').replace(/\/A$/, '')) && (!annual || r.filed > annual.filed)) annual = r
  }
  if (!annual) for (const list of index.values()) for (const rows of list.values()) for (const r of rows) if (ANNUAL_FORMS.includes(String(r.form ?? '').replace(/\/A$/, '')) && (!annual || r.filed > annual.filed)) annual = r

  // 资产负债表日：总资产（否则负债、权益）最新的期末
  const instantList = key => tagsOf(FIELD[key].tags, ifrs).flatMap(tag => factsOf(index, tag, ccy).filter(f => f.cls === 'instant'))
  const periodEnd = ['totalAssets', 'totalLiabilities', 'equity'].map(k => instantList(k).map(f => f.end).sort().at(-1)).find(Boolean) ?? null
  if (periodEnd) {
    for (const key of INSTANT_KEYS) v[key] = instantAt(index, tagsOf(FIELD[key].tags, ifrs), ccy, periodEnd)?.value ?? null
    v.equityPrior = instantAt(index, tagsOf(FIELD.equity.tags, ifrs), ccy, shiftYears(periodEnd, -1), 7)?.value ?? null
    v.totalAssetsPrior = instantAt(index, tagsOf(FIELD.totalAssets.tags, ifrs), ccy, shiftYears(periodEnd, -1), 7)?.value ?? null
    // 现金与短期投资：合并科目优先；否则 现金 + 短期投资（没有短期投资科目按 0）
    const parts = FIELD.cashAndSti.parts
    const combined = instantAt(index, tagsOf(FIELD.cashAndSti.tags, ifrs), ccy, periodEnd)
    const cash = instantAt(index, tagsOf(parts.cash, ifrs), ccy, periodEnd)
    const sti = instantAt(index, tagsOf(parts.sti, ifrs), ccy, periodEnd)
    v.cashAndSti = combined ? combined.value : cash ? cash.value + (sti?.value ?? 0) : null
    // 有息负债
    const d = FIELD.totalDebt.parts
    const at = t => instantAt(index, tagsOf(t, ifrs), ccy, periodEnd)?.value ?? null
    let longTerm = at(d.longTerm), partial = false
    if (longTerm == null) {
      const [nc, cur] = d.longTermSplit.map(at)
      if (nc != null || cur != null) { longTerm = (nc ?? 0) + (cur ?? 0); partial = nc == null || cur == null }
    }
    let lease = at(d.financeLease)
    if (lease == null) { const [nc, cur] = d.financeLeaseSplit.map(at); if (nc != null || cur != null) lease = (nc ?? 0) + (cur ?? 0) }
    const items = [longTerm, at(d.shortTerm), at(d.commercialPaper), lease]
    v.totalDebt = items.every(x => x == null) ? null : items.reduce((s, x) => s + (x ?? 0), 0)
    if (v.totalDebt != null && partial) flags |= FLAG.PARTIAL
  }

  // TTM：截止日取营收 / 净利润 / 经营现金流期间事实里最新的结束日
  const flowEnds = FLOW_FOR_END.flatMap(k => tagsOf(FIELD[k].tags, ifrs).flatMap(tag => factsOf(index, tag, ccy).filter(f => f.cls && f.cls !== 'instant').map(f => f.end)))
  const ttmEnd = flowEnds.sort().at(-1) ?? null
  const flowTags = TTM_KEYS.flatMap(k => tagsOf(FIELD[k].tags, ifrs))
  const fyChange = ttmEnd != null && hasTransitionSince(facts[nsName], flowTags, shiftYears(ttmEnd, -1))
  let misaligned = false
  // 营收口径待核（复审第 4 轮）：各截止日 TTM 营收的来源（科目、basis）与是否待核（无证据冲突取最大值，或被否决又没有替代而留空）
  const unverifiedAt = new Set(), sourceAt = new Map()
  const src = x => (x ? { tag: x.tag, basis: x.basis } : null)
  /** 营收各端的来源（只供核对，不进发布文件） */
  const revenueSource = { ttm: null, prior: null, fy0: null, fy3: null }
  const ttmAt = end => {
    const out = {}
    for (const key of TTM_KEYS) {
      const r = ttmByPriority(index, tagsOf(FIELD[key].tags, ifrs), ccy, end, { check: FIELD[key].totals ? { totals: tagsOf(FIELD[key].totals, ifrs), ties: tagsOf(FIELD[key].ties, ifrs) } : null })
      if (key === 'revenue') {
        if (r.unverified) unverifiedAt.add(end)
        if (r.value != null) sourceAt.set(end, { tag: r.tag, basis: r.basis })
      }
      misaligned ||= r.misaligned && end === ttmEnd
      out[key] = r.value == null ? null : FIELD[key].absolute ? Math.abs(r.value) : r.value
    }
    // 毛利：没有毛利科目时用同期 营收 − 营业成本
    if (out.grossProfit == null && out.revenue != null) {
      const cost = ttmByPriority(index, ifrs ? ['CostOfSales'] : ['CostOfRevenue', 'CostOfGoodsAndServicesSold'], ccy, end).value
      if (cost != null) out.grossProfit = out.revenue - cost
    }
    return out
  }
  let ttm = ttmEnd ? ttmAt(ttmEnd) : {}
  if (misaligned && Object.values(ttm).every(x => x == null)) flags |= FLAG.FY_CHANGE
  if (fyChange) { flags |= FLAG.FY_CHANGE; ttm = {} }
  let revenueUnverified = !fyChange && unverifiedAt.has(ttmEnd)
  for (const key of TTM_KEYS) v[key] = ttm[key] ?? null
  const hasTtm = TTM_KEYS.some(k => v[k] != null)

  // 一年前同截止日的 TTM（同比）
  if (hasTtm && !(flags & FLAG.FY_CHANGE)) {
    const target = shiftYears(ttmEnd, -1)
    const priorEnd = [...new Set(flowEnds)].filter(e => Math.abs(daysBetween(e, target)) <= 7).sort((a, b) => Math.abs(daysBetween(a, target)) - Math.abs(daysBetween(b, target)))[0]
    if (priorEnd) {
      const prior = ttmAt(priorEnd)
      if (unverifiedAt.has(priorEnd)) revenueUnverified = true
      const yoy = (a, b) => (a != null && b != null && b > 0 ? a / b - 1 : null)
      Object.assign(revenueSource, { ttm: src(sourceAt.get(ttmEnd)), prior: src(sourceAt.get(priorEnd)) })
      v.revenueYoY = comparable(sourceAt.get(ttmEnd), sourceAt.get(priorEnd)) ? yoy(v.revenue, prior.revenue) : null
      v.netIncomeYoY = yoy(v.netIncome, prior.netIncome)
    }
  }

  // 年报值：营收、净利润、稀释 EPS
  const revSeries = annualSeries(index, tagsOf(FIELD.revenue.tags, ifrs), ccy, ANNUAL_WITH_T, { check: { totals: tagsOf(FIELD.revenue.totals, ifrs), ties: tagsOf(FIELD.revenue.ties, ifrs) } })
  const niSeries = annualSeries(index, tagsOf(FIELD.netIncome.tags, ifrs), ccy, ANNUAL_WITH_T)
  const epsSeries = annualSeries(index, tagsOf(FIELD.epsDilutedFy.tags, ifrs), `${ccy}/shares`, ANNUAL_WITH_T)
  // FY0 的结束日：被否决又没有替代的年度（stop 占位）不算营收有值，与此前把它从序列里去掉一致
  const fy0End = [revSeries.find(f => !f.stop)?.end, niSeries[0]?.end].filter(Boolean).sort().at(-1) ?? null
  if (fy0End) {
    const revYears = consecutiveYears(revSeries, fy0End, 3), niYears = consecutiveYears(niSeries, fy0End, 3)
    for (let i = 0; i < 4; i++) { v[`revenueFy${i}`] = revYears[i]?.val ?? null; v[`netIncomeFy${i}`] = niYears[i]?.val ?? null }
    if (revYears.some(f => f.unverified)) revenueUnverified = true
    Object.assign(revenueSource, { fy0: src(revYears[0]), fy3: src(revYears[3]) })
    const epsYears = consecutiveYears(epsSeries, fy0End, 3)
    v.epsDilutedFy = epsYears[0]?.val ?? null
    const fyChanged = (flags & FLAG.FY_CHANGE) !== 0
    if (!fyChanged) {
      if (epsYears[1] && v.epsDilutedFy != null && epsYears[1].val > 0) v.epsYoY = v.epsDilutedFy / epsYears[1].val - 1
      const cagr = (a, b) => (a != null && b != null && a > 0 && b > 0 ? (a / b) ** (1 / 3) - 1 : null)
      v.revenueCagr3y = comparable(revYears[0], revYears[3]) ? cagr(revYears[0]?.val, revYears[3]?.val) : null
      v.epsCagr3y = cagr(epsYears[0]?.val, epsYears[3]?.val)
    }
  }

  // 封面：股数（按类别结构）与公众流通市值
  const dei = deiShares(facts.dei, periodEnd)
  v.sharesOut = structure ? structure.sharesOut : dei && !dei.stale && dei.classes === 1 ? dei.value : null
  v.publicFloat = publicFloat(facts.dei, periodEnd)

  // 派生比率
  const rev = v.revenue
  const margin = x => (x != null && rev != null && rev > 0 ? x / rev : null)
  v.grossMargin = margin(v.grossProfit)
  v.opMargin = margin(v.operatingIncome)
  v.netMargin = margin(v.netIncome)
  const avg = (a, b) => (a != null && b != null ? (a + b) / 2 : null)
  const eqAvg = avg(v.equity, v.equityPrior), taAvg = avg(v.totalAssets, v.totalAssetsPrior)
  v.roe = v.netIncome != null && eqAvg != null && eqAvg > 0 ? v.netIncome / eqAvg : null
  v.roa = v.netIncome != null && taAvg != null && taAvg > 0 ? v.netIncome / taAvg : null
  v.debtRatio = v.totalLiabilities != null && v.totalAssets != null && v.totalAssets > 0 ? v.totalLiabilities / v.totalAssets : null
  if (flags & FLAG.FINANCIAL) { v.ocf = null; v.capex = null; v.fcf = null } else v.fcf = v.ocf != null && v.capex != null ? v.ocf - v.capex : null
  if (revenueUnverified) flags |= FLAG.REVENUE_UNVERIFIED
  if (v.netIncome != null && v.netIncome <= 0) flags |= FLAG.LOSS
  if (v.equity != null && v.equity < 0) flags |= FLAG.NEG_EQUITY

  for (const f of MVP_FIELDS) v[f.key] = f.unit === 'ratio' ? ratio(v[f.key]) : round(v[f.key])
  const hasFinancials = ['revenue', 'netIncome', 'totalAssets'].some(k => v[k] != null)
  return {
    ...base, reportCcy: ccy, dei: dei && !dei.stale ? dei : null, lastForm: last?.form ?? null, filed: last?.filed ?? null, periodEnd,
    ttmEnd: hasTtm ? ttmEnd : null, sharesAsOf: structure ? structure.sharesAsOf : dei && !dei.stale && dei.classes === 1 ? dei.asOf : null,
    annualForm: annual ? String(annual.form).replace(/\/A$/, '') : null, flags, v, hasFinancials, revenueSource,
  }
}

/** 把证券结构（封面按类别的股数、旗标）并入行：股数以结构为准（多类股没有可靠比例时为 null，不估算） */
export function applyStructure(row, structure) {
  const v = { ...row.v, sharesOut: round(structure.sharesOut) }
  return { ...row, v, sharesAsOf: structure.sharesAsOf ?? null, flags: row.flags | structure.flags }
}
