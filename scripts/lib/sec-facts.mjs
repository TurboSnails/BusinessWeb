// SEC EDGAR 共用模块（BW-MKT-03 SCR-1）：companyfacts 解析、SIC 归并与金融企业识别、SEC 请求约定。
// 解析部分原样从 scripts/dcf-prefill.mjs 抽出（DCF 预填库的输出逐字节不变，见 sec-facts.test.mjs 的录制响应比对），
// 全市场选股器（scripts/screener-us.mjs）与 DCF 预填库共用。
//
// SEC 访问约定（https://www.sec.gov/os/accessing-edgar-data）：≤ 10 次/秒（本仓库全局 5 次/秒），User-Agent 写明联系方式。
// 新脚本用 secUserAgent() 从环境变量 SEC_USER_AGENT 读取 UA，缺省时报错退出；代码里不写任何真实联系方式。
// createSecFetcher() 统一节流、429 退避（Retry-After，否则 2、4、8 秒，单 URL 最多重试 3 次）、403 立即停止。
import { createWriteStream, renameSync, rmSync, statSync } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline as streamPipeline } from 'node:stream/promises'
import { annualFact } from '../../server/valuation/data/normalize.mjs'
import { fetchText, sleep as defaultSleep } from './http.mjs'

const YEARS = 5
const sumOrNull = values => values.some(v => v != null) ? values.reduce((a, v) => a + (v ?? 0), 0) : null

// ---------- TTM（A 股、港股、美股共用） ----------
/** 滚动 12 个月 = 最近财年 + 本年累计 − 去年同期累计；任一缺失返回 null（缺失不当 0） */
export const ttmOf = (annual, ytd, priorYtd) => [annual, ytd, priorYtd].every(v => v != null && Number.isFinite(v)) ? annual + ytd - priorYtd : null
/**
 * 由财年值与两期累计值算 TTM。经营现金流、资本开支任一算不出就不出 TTM；
 * 股权激励、经营活动已付利息在财年有值而 TTM 算不出时也不出（否则 TTM 会比年报口径少扣一项）。
 */
export function buildTtm(end, fy0, cur, prior) {
  const t = k => ttmOf(fy0?.[k] ?? null, cur?.[k] ?? null, prior?.[k] ?? null)
  const out = { end, revenue: t('revenue'), ocf: t('ocf'), capex: t('capex'), sbc: t('sbc'), interestInOcf: t('interestInOcf'), ni: t('ni') }
  if (out.ocf == null || out.capex == null) return null
  for (const k of ['sbc', 'interestInOcf']) if (fy0?.[k] != null && fy0[k] !== 0 && out[k] == null) return null
  if (fy0?.interestInOcf === 0 && out.interestInOcf == null) out.interestInOcf = 0
  return out
}

// ---------- 美股（SEC companyfacts） ----------
const SEC = {
  revenue: ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'SalesRevenueNet'],
  ocf: ['NetCashProvidedByUsedInOperatingActivities'],
  capex: ['PaymentsToAcquirePropertyPlantAndEquipment', 'PaymentsToAcquireProductiveAssets'],
  da: ['DepreciationDepletionAndAmortization', 'DepreciationAndAmortization', 'DepreciationAmortizationAndAccretionNet'],
  sbc: ['ShareBasedCompensation', 'AllocatedShareBasedCompensationExpense'],
  // 美国会计准则把已付利息列在经营活动：加回税后已付利息才是 FCFF；未披露已付利息时用利息支出近似
  interestInOcf: ['InterestPaidNet', 'InterestPaid', 'InterestExpense', 'InterestExpenseNonoperating', 'InterestExpenseDebt'],
  ni: ['NetIncomeLoss'],
}
/** 10-Q 的本财年累计期间：开始于最近财年末之后 10 天内的最新一期（≥ 80 天），以及起止各早约一年的去年同期 */
export function secYtdWindow(fact, asOf, currency, fyEnd) {
  const days = (a, b) => (Date.parse(a) - Date.parse(b)) / 864e5
  const rows = (fact?.units?.[currency] ?? []).filter(r => r.start && r.end && r.filed <= asOf && Number.isFinite(r.val) && /^10-Q/.test(r.form ?? ''))
  const cur = rows.filter(r => days(r.start, fyEnd) > 0 && days(r.start, fyEnd) <= 10 && days(r.end, r.start) >= 80)
    .sort((a, b) => b.end.localeCompare(a.end) || b.filed.localeCompare(a.filed))[0]
  if (!cur) return null
  const prior = rows.find(r => Math.abs(days(cur.start, r.start) - 365) <= 10 && Math.abs(days(cur.end, r.end) - 365) <= 10 && Math.abs(days(r.end, r.start) - days(cur.end, cur.start)) <= 10)
  return prior ? { start: cur.start, end: cur.end, priorStart: prior.start, priorEnd: prior.end } : null
}
/** 某个确切期间（start～end）的值，多个标签按顺序取第一个有值的；同一期间多次申报取最新 */
export function secPeriodValue(gaap, tags, asOf, currency, start, end) {
  for (const tag of tags) {
    const r = (gaap[tag]?.units?.[currency] ?? []).filter(x => x.start === start && x.end === end && x.filed <= asOf && Number.isFinite(x.val)).sort((a, b) => b.filed.localeCompare(a.filed))[0]
    if (r) return r.val
  }
  return null
}
/** 财年末时点值（资产负债表），多个标签按顺序 */
function secInstantAt(gaap, tags, asOf, currency, end) {
  for (const tag of tags) {
    const r = (gaap[tag]?.units?.[currency] ?? []).filter(x => !x.start && x.end === end && x.filed <= asOf && Number.isFinite(x.val)).sort((a, b) => b.filed.localeCompare(a.filed))[0]
    if (r) return r.val
  }
  return null
}
/**
 * SEC SIC 行业代码 → 金融企业类别。60–63（存款机构、信贷机构、证券经纪、保险）按金融企业处理，改用 PB-ROE / 股息模型（4.6）；
 * 67 控股与投资公司、65 房地产不算。
 */
export function sicFinancialKind(sic) {
  const n = Math.floor(Number(sic))
  if (!(n >= 6000 && n < 6400)) return null
  return n < 6100 ? '银行' : n < 6200 ? '金融' : n < 6300 ? '证券' : '保险'
}
/** Fiscal-year values from annual reports only: 10-Q filings also carry 12-month periods ending at quarter ends. */
function secAnnual(fact, asOf, currency) {
  const out = new Map()
  const rows = (fact?.units?.[currency] ?? []).filter(r => r.fp === 'FY' && /^(10-K|20-F|40-F)/.test(r.form ?? '') && r.filed <= asOf && Number.isFinite(r.val)
    && r.start && (Date.parse(r.end) - Date.parse(r.start)) / 864e5 >= 330 && (Date.parse(r.end) - Date.parse(r.start)) / 864e5 <= 380)
  for (const r of rows.sort((a, b) => a.filed.localeCompare(b.filed))) out.set(r.end, r.val)
  return out
}
/** Fiscal year end -> value, merged across tags (companies switch tags over time), in one reporting currency. */
function secSeries(gaap, tags, asOf, currency) {
  const out = new Map()
  for (const tag of tags) for (const [end, v] of secAnnual(gaap[tag], asOf, currency)) if (!out.has(end)) out.set(end, v)
  return out
}
function reportingCurrency(gaap, asOf) {
  for (const tags of [SEC.revenue, SEC.ocf]) for (const tag of tags) for (const unit of Object.keys(gaap[tag]?.units ?? {})) if (/^[A-Z]{3}$/.test(unit) && secAnnual(gaap[tag], asOf, unit).size) return unit
  return null
}
const secLatest = (gaap, tags, asOf, instant = false) => {
  for (const tag of tags) { const f = annualFact(gaap[tag], asOf, { instant }); if (f) return f }
  return null
}
export function secShares(dei) {
  const rows = Object.values(dei?.EntityCommonStockSharesOutstanding?.units ?? {}).flat().filter(r => Number.isFinite(r.val))
  if (!rows.length) return null
  const filed = rows.map(r => r.filed).sort().at(-1)
  const latest = rows.filter(r => r.filed === filed)
  const end = latest.map(r => r.end).sort().at(-1)
  return { value: latest.filter(r => r.end === end).reduce((s, r) => s + r.val, 0), date: end, classes: latest.filter(r => r.end === end).length }
}
/**
 * 个别公司申报股数时漏了单位（Tempus AI 的 174,264 实为千股）。用同一财年的净利润 ÷ 每股收益反推股数：
 * 相差约 1,000 倍或 1,000,000 倍（±30%）才按倍数还原，其他差异（拆股、参与分配的优先股等）一律不动。
 */
export function shareUnitFactor(shares, netIncome, eps) {
  if (!(shares > 0) || !Number.isFinite(netIncome) || !Number.isFinite(eps) || eps === 0) return 1
  const ratio = netIncome / eps / shares
  return [1e3, 1e6].find(k => ratio > k * 0.7 && ratio < k * 1.3) ?? 1
}
export function collectUsFacts(raw, asOf) {
  const gaap = raw.facts?.['us-gaap']
  if (!gaap) throw new Error('无 US-GAAP 财报（可能为 IFRS 外国发行人）')
  const currency = reportingCurrency(gaap, asOf)
  if (!currency) throw new Error('SEC 无年度营收或经营现金流')
  const series = Object.fromEntries(Object.entries(SEC).map(([k, tags]) => [k, secSeries(gaap, tags, asOf, currency)]))
  const ends = [...series.revenue.keys(), ...series.ocf.keys()].filter((d, i, a) => a.indexOf(d) === i).sort().reverse().slice(0, YEARS)
  if (!ends.length) throw new Error('SEC 无年度营收或经营现金流')
  const equityTags = ['StockholdersEquity'], preferredTags = ['PreferredStockValue']
  const years = ends.map(d => {
    const eq = secInstantAt(gaap, equityTags, asOf, currency, d)
    return {
      fy: d, revenue: series.revenue.get(d) ?? null, ocf: series.ocf.get(d) ?? null, capex: series.capex.get(d) ?? null, da: series.da.get(d) ?? null, sbc: series.sbc.get(d) ?? null,
      interestInOcf: series.interestInOcf.get(d) ?? null, ni: series.ni.get(d) ?? null, equity: eq == null ? null : eq - (secInstantAt(gaap, preferredTags, asOf, currency, d) ?? 0),
    }
  })
  let bsDate = ends[0]
  const L = (tags, instant = true) => {
    if (!instant) { for (const tag of tags) { const v = secAnnual(gaap[tag], asOf, currency).get(ends[0]); if (v != null) return v } return null }
    // 逐个标签找：第一个标签停在多年前时，不能挡住后面仍在更新的标签；时点值取最新一期（10-Q 季末也算）
    for (const tag of tags) {
      const f = secLatest(gaap, [tag], asOf, true)
      if (f?.currency === currency && (Date.parse(ends[0]) - Date.parse(f.periodEnd)) / 864e5 <= 120) { if (f.periodEnd > bsDate) bsDate = f.periodEnd; return f.value }
    }
    return null
  }
  const notes = []
  const longTerm = L(['LongTermDebt']) ?? sumOrNull([L(['LongTermDebtNoncurrent']), L(['LongTermDebtCurrent'])])
    ?? sumOrNull([L(['LongTermDebtAndCapitalLeaseObligations']), L(['LongTermDebtAndCapitalLeaseObligationsCurrent'])]) ?? L(['DebtAndCapitalLeaseObligations'])
  // 一个债务标签都没有时记为缺失（不按 0 计），自动估值标数据不全
  const debt = sumOrNull([longTerm, L(['CommercialPaper']), L(['ShortTermBorrowings'])])
  notes.push('有息负债 = 长期债务（含一年内到期）+ 商业票据 + 短期借款；不含经营租赁，XBRL 标签由公司自选，可能有遗漏')
  if (debt == null) notes.push('未取到任何债务标签：有息负债记为缺失（不按 0 计），自动估值标数据不全')
  // 最近一期：10-Q 本财年累计 → TTM；20-F/40-F 外国发行人没有 10-Q，只用年报
  let ttm = null
  const win = SEC.ocf.map(tag => secYtdWindow(gaap[tag], asOf, currency, ends[0])).find(Boolean)
  if (win) {
    const at = (s, e) => Object.fromEntries(['revenue', 'ocf', 'capex', 'sbc', 'interestInOcf', 'ni'].map(k => [k, secPeriodValue(gaap, SEC[k], asOf, currency, s, e)]))
    ttm = buildTtm(win.end, years[0], at(win.start, win.end), at(win.priorStart, win.priorEnd))
  }
  const dpsRow = ['CommonStockDividendsPerShareDeclared', 'CommonStockDividendsPerShareCashPaid'].map(tag => secAnnual(gaap[tag], asOf, `${currency}/shares`).get(ends[0])).find(v => v != null && v > 0)
  const equityNow = L(equityTags)
  const marketable = sumOrNull([L(['MarketableSecuritiesCurrent', 'AvailableForSaleSecuritiesDebtSecuritiesCurrent', 'ShortTermInvestments']), L(['MarketableSecuritiesNoncurrent', 'AvailableForSaleSecuritiesDebtSecuritiesNoncurrent'])])
  let shares = secShares(raw.facts?.dei)
  if (shares?.classes > 1) notes.push(`股本为 ${shares.classes} 类普通股合计`)
  if (!shares) {
    const diluted = secLatest(gaap, ['WeightedAverageNumberOfDilutedSharesOutstanding'], asOf, false)
    if (diluted) {
      const at = (tags, unit) => tags.map(tag => secAnnual(gaap[tag], asOf, unit).get(diluted.periodEnd)).find(v => v != null)
      const factor = shareUnitFactor(diluted.value, at(SEC.ni, currency), at(['EarningsPerShareDiluted', 'EarningsPerShareBasicAndDiluted'], `${currency}/shares`))
      shares = { value: diluted.value * factor, date: diluted.periodEnd, classes: 1 }
      notes.push('封面未披露流通股数，按最近财年加权平均稀释股数')
      if (factor > 1) notes.push(`公司申报的股数少了单位，已按净利润 ÷ 每股收益核对后乘以 ${factor.toLocaleString('en-US')}`)
    }
  }
  const ebit = L(['OperatingIncomeLoss'], false), da = L(['DepreciationDepletionAndAmortization', 'DepreciationAndAmortization', 'DepreciationAmortizationAndAccretionNet'], false)
  return {
    currency, filingCurrency: currency, financial: false, orgType: '', years, notes, ttm,
    dps: dpsRow != null ? { value: dpsRow, currency, fy: ends[0] } : null,
    latest: {
      fy: ends[0], bsDate, equity: equityNow == null ? null : equityNow - (L(preferredTags) ?? 0),
      minority: L(['MinorityInterest']), cash: L(['CashAndCashEquivalentsAtCarryingValue', 'CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents']), investments: marketable, debt,
      shares: shares?.value ?? null, interest: L(['InterestExpense', 'InterestExpenseNonoperating', 'InterestExpenseDebt'], false),
      pretax: L(['IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest', 'IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments'], false),
      tax: L(['IncomeTaxExpenseBenefit'], false), ebitda: ebit != null && da != null ? ebit + da : null, netIncome: L(['NetIncomeLoss'], false),
    },
  }
}
// SEC SIC 过细（苹果单独一类），按三位数归并为常见行业，未列出的用英文描述
const SIC3 = { 737: '软件与互联网服务', 738: '商业服务', 734: '商业服务', 736: '人力资源服务', 739: '商业服务', 367: '半导体与电子元件', 357: '计算机与外设', 366: '通信设备', 283: '医药与生物科技', 384: '医疗器械', 382: '仪器仪表', 481: '电信服务', 483: '广播电视', 484: '有线与付费电视', 491: '电力', 492: '燃气', 493: '公用事业', 591: '药店', 596: '电商与零售', 531: '百货零售', 533: '综合零售', 541: '食品零售', 581: '餐饮', 701: '酒店', 451: '航空', 401: '铁路', 421: '货运物流', 731: '广告与营销', 781: '影视娱乐', 794: '娱乐服务', 801: '医疗服务', 806: '医院', 873: '研发与检测服务', 874: '咨询与外包服务', 371: '汽车', 372: '航空航天', 353: '工程机械', 356: '通用机械', 358: '暖通与制冷设备', 208: '饮料', 209: '食品', 284: '日化', 291: '能源', 131: '油气开采', 138: '油气服务', 671: '控股公司', 679: '投资控股', 602: '银行', 621: '证券', 631: '保险', 651: '房地产' }
export const sicIndustry = (sic, description) => { const n = Math.floor(Number(sic) / 10); return SIC3[n] ?? (description || null) }
/** 金融企业的 SIC 范围之外，空壳公司（特殊目的收购公司等）单列：选股器标 SHELL，默认隐藏 */
export const isShellSic = sic => Math.floor(Number(sic)) === 6770

// ---------- SEC 请求约定 ----------
export const SEC_HOSTS = Object.freeze(['www.sec.gov', 'data.sec.gov'])
export const SEC_RATE_PER_SECOND = 5
export const SEC_TICKERS_EXCHANGE_URL = 'https://www.sec.gov/files/company_tickers_exchange.json'

/** 运行时从环境变量取 SEC User-Agent；缺省时报错（不回落到任何写死的联系方式） */
export function secUserAgent(env = process.env) {
  const ua = String(env?.SEC_USER_AGENT ?? '').trim()
  if (!ua) throw new Error('缺少环境变量 SEC_USER_AGENT（SEC 要求 User-Agent 写明联系方式；本机运行前自行设置，代码里不写联系方式）')
  return ua
}

export const padCik = cik => String(cik).replace(/^CIK/i, '').replace(/^0+(?=\d)/, '').padStart(10, '0')
export const companyFactsUrl = cik => `https://data.sec.gov/api/xbrl/companyfacts/CIK${padCik(cik)}.json`
export const submissionsUrl = cik => `https://data.sec.gov/submissions/CIK${padCik(cik)}.json`
/** 营业日（YYYY-MM-DD）的每日表格类型索引 */
export function dailyFormIndexUrl(day) {
  const [y, m, d] = day.split('-')
  return `https://www.sec.gov/Archives/edgar/daily-index/${y}/QTR${Math.floor((Number(m) - 1) / 3) + 1}/form.${y}${m}${d}.idx`
}
/** 申报目录（accession 号去掉连字符） */
export const filingFolderUrl = (cik, accession) => `https://www.sec.gov/Archives/edgar/data/${Number(padCik(cik))}/${String(accession).replace(/-/g, '')}`

/** 一次流式下载：请求、读响应体、写文件共用一个计时器（到文件写完为止）；先写 file.part，写完改名，失败删除 */
async function streamToFile(url, file, { fetchImpl, timeoutMs, userAgent, accept }) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const part = `${file}.part`
  try {
    const res = await fetchImpl(url, { headers: { 'User-Agent': userAgent, Accept: accept }, signal: controller.signal })
    if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status} ${url}`), { url, kind: 'http', status: res.status })
    await streamPipeline(Readable.fromWeb(res.body), createWriteStream(part), { signal: controller.signal })
    renameSync(part, file)
    return { path: file, bytes: statSync(file).size, lastModified: res.headers?.get?.('last-modified') ?? null }
  } catch (e) {
    rmSync(part, { force: true })
    if (e?.kind) throw e
    if (controller.signal.aborted) throw Object.assign(new Error(`请求超时（${timeoutMs}ms，含写完文件）${url}`), { url, kind: 'timeout', cause: e })
    throw Object.assign(new Error(`请求失败 ${url}：${e?.cause?.code ?? e?.message ?? e}`), { url, kind: 'network', cause: e })
  } finally {
    clearTimeout(timer)
  }
}

/** 403：SEC 拒绝访问（UA 不合规或超速被封），立即停止后续全部请求 */
export class SecStopError extends Error {
  constructor(url) {
    super(`SEC 返回 403，已停止全部请求：${url}`)
    this.name = 'SecStopError'
    this.status = 403
    this.url = url
  }
}

/** Retry-After：秒数或 HTTP 日期；无法解析返回 null */
export function retryAfterMs(value, nowMs = Date.now()) {
  if (value == null || value === '') return null
  const s = Number(value)
  if (Number.isFinite(s) && s >= 0) return Math.round(s * 1000)
  const t = Date.parse(value)
  return Number.isNaN(t) ? null : Math.max(0, t - nowMs)
}

/**
 * SEC 请求器：全局节流（默认 5 次/秒，并发调用也按发起时刻排队）、429 退避、403 停止、只允许 SEC 官方域名。
 *  - 429：按 Retry-After 等待，没有就 2、4、8 秒；单 URL 最多重试 maxRetries（3）次，仍 429 抛错（status 429）。
 *  - 403：默认抛 SecStopError，之后的任何调用都直接抛同一错误，不再发请求。
 *    `missing403` 时 403 不闩死请求器，把带 status 403 的错误交给调用方：每日索引缺文件时 SEC 的对象存储回的是 403，不是 404。
 *  - 404：allow404 时返回 null（每日索引未落地），否则抛错。
 *  - 网络错误、超时、5xx：同样按 2、4、8 秒重试 maxRetries 次。
 * stats 记请求数、429 次数、响应字节数，供核对报告。
 * download(url, file, { timeoutMs, maxRetries })：大文件（批量包）流式写盘，同样走节流、429、403 停止；
 * 单次计时覆盖到文件写完，失败删除半成品（先写 file.part，写完才改名）。
 */
export function createSecFetcher({
  userAgent, fetchImpl = globalThis.fetch, sleepImpl = defaultSleep, now = () => Date.now(),
  ratePerSecond = SEC_RATE_PER_SECOND, maxRetries = 3, timeoutMs = 120_000,
} = {}) {
  if (!userAgent) throw new Error('createSecFetcher 需要 userAgent（用 secUserAgent() 从环境变量读取）')
  const gap = 1000 / ratePerSecond
  let nextSlot = 0, stopped = null
  const stats = { requests: 0, status429: 0, status404: 0, bytes: 0, retries: 0 }
  const slot = async () => {
    const t = now()
    const at = Math.max(t, nextSlot)
    nextSlot = at + gap
    if (at > t) await sleepImpl(at - t)
  }
  /** 节流、403 停止、404、429 / 5xx / 网络 / 超时重试的公共循环；once(wrappedFetch) 发一次请求并读完响应 */
  async function withRetries(url, once, { allow404 = false, missing403 = false, retries = maxRetries } = {}) {
    const host = new URL(url).hostname
    if (!SEC_HOSTS.includes(host)) throw new Error(`只允许请求 SEC 官方域名：${url}`)
    for (let attempt = 0; ; attempt++) {
      if (stopped) throw stopped
      await slot()
      if (stopped) throw stopped
      let retryAfter = null
      const wrapped = async (u, init) => {
        const res = await fetchImpl(u, init)
        retryAfter = res.headers?.get?.('retry-after') ?? null
        return res
      }
      stats.requests++
      try {
        return await once(wrapped)
      } catch (error) {
        if (error.status === 403) {
          if (missing403) throw error
          stopped = new SecStopError(url)
          throw stopped
        }
        if (error.status === 404) { stats.status404++; if (allow404) return null; throw error }
        const retriable = error.status === 429 || error.status >= 500 || error.kind === 'network' || error.kind === 'timeout'
        if (error.status === 429) stats.status429++
        if (!retriable || attempt >= retries) throw error
        stats.retries++
        const wait = (error.status === 429 ? retryAfterMs(retryAfter, now()) : null) ?? 2000 * 2 ** attempt
        await sleepImpl(wait)
      }
    }
  }
  async function request(url, { allow404 = false, missing403 = false, accept = 'application/json' } = {}) {
    return withRetries(url, async wrapped => {
      // 超时覆盖到读完响应体：只管到响应头时，响应体卡住会让整轮运行无限期挂起（首跑第 6 批遇到过）
      const text = await fetchText(url, { fetchImpl: wrapped, retries: 0, timeoutMs, userAgent, headers: { Accept: accept } })
      stats.bytes += Buffer.byteLength(text)
      return text
    }, { allow404, missing403 })
  }
  async function download(url, file, { timeoutMs: fileTimeoutMs = timeoutMs, maxRetries: retries = maxRetries, accept = '*/*' } = {}) {
    return withRetries(url, async wrapped => {
      const r = await streamToFile(url, file, { fetchImpl: wrapped, timeoutMs: fileTimeoutMs, userAgent, accept })
      stats.bytes += r.bytes
      return r
    }, { retries })
  }
  return {
    stats,
    get stopped() { return stopped },
    text: request,
    download,
    async json(url, opts) {
      const text = await request(url, opts)
      if (text == null) return null
      try { return JSON.parse(text) } catch (e) { throw Object.assign(new Error(`JSON 解析失败 ${url}：${e.message}`), { url, kind: 'parse' }) }
    },
  }
}
