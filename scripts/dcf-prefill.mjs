// DCF 预填库：为指数成分与研究公司采集多年财报原值、行情与 β，发布为静态 JSON。
// 只保存可核对的原值（基础单位：元/港元/美元、股）；默认假设由前端 autofill 用同一规则推导，
// 用户随时可改。银行/保险等金融企业与自由现金流为负的公司照样发布原值，但标注不适用。
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cnEntries, hkEntries } from '../server/valuation/data/eastmoney.mjs'
import { annualFact } from '../server/valuation/data/normalize.mjs'
import { envelopeFor } from './lib/dataset-specs.mjs'
import { cnExchangeOf, toTencentSymbol, toYahooSymbol } from './lib/security-id.mjs'
import { fcff, shieldTaxRate } from './lib/fcf.mjs'
import { yahooBarDate } from './lib/yahoo-bar-date.mjs'
import { FX_FILE, fxLagSessions, fxRateOn, readFxTableIfPresent, roundRate } from './lib/fx.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
export const OUT_FILE = join(ROOT, 'public/data/dcf-prefill.json')
/** 列表页用的自动 DCF 摘要（约 30KB），与 DCF 页一键估算同一规则，避免每个列表页下载并现算整个预填库 */
export const SUMMARY_FILE = join(ROOT, 'public/data/dcf-auto.json')
/** 公司库行情快照：每只证券唯一的收盘价来源（docs/TODO-投资工具优化.md 3.5「价格一份为准」） */
export const SNAPSHOT_FILE = join(ROOT, 'src/data/companyMarketSnapshot.json')
const CACHE = process.env.DCF_CACHE_DIR || join(ROOT, '.cache/dcf-prefill')
const UA = 'Mozilla/5.0 (BusinessWeb DCF research)'
// SEC 要求 UA 写明联系邮箱（拒绝 noreply 与含 github 的写法）；生产用 SEC_USER_AGENT 密钥填真实联系方式
const SEC_UA = process.env.SEC_USER_AGENT || 'BusinessWeb DCF research contact@example.org'
export const FUNDAMENTAL_TTL_DAYS = 7
/**
 * 缓存结构版本：新增采集字段时加一，旧缓存视为过期重采（过期缓存在重采前照常发布）。
 * 4：缺失负债不再填 0；逐年归母净利润、普通股权益、经营活动已付利息；最新一期报表（TTM 与最新资产负债表）；
 *    港股原报告币种、美股 SIC；金融企业每股股息（4.3～4.6，2026-12-01）
 */
const CACHE_SCHEMA = 4
const YEARS = 5
const EM_BASE = 'https://emweb.securities.eastmoney.com/PC_HSF10/NewFinanceAnalysis/'
const HK_API = 'https://datacenter.eastmoney.com/securities/api/data/v1/get'
// β 用 Yahoo 两年周线（复权收盘）：腾讯美股历史K线只返回最近一根，且批量请求后易被限流(501)
const BENCHMARK = { cn: '510300.SS', hk: '^HSI', us: 'SPY' } // Yahoo 的沪深300指数周线只有一根，用沪深300ETF代替
// 代码换算统一走 scripts/lib/security-id.mjs；北交所 Yahoo 周线不可用，返回 null
export const yahooSymbol = (market, code) => market === 'cn' && cnExchangeOf(code) === 'BJ' ? null : toYahooSymbol({ market, code })
const weeklyUrl = symbol => `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=2y&interval=1wk`

const val = x => x != null && typeof x === 'object' ? x.value : x
const num = x => { const v = Number(val(x)); return x == null || val(x) == null || !Number.isFinite(v) ? null : v }
const sumOrNull = values => values.some(v => v != null) ? values.reduce((a, v) => a + (v ?? 0), 0) : null
const day = s => String(s ?? '').slice(0, 10)
export const tencentSymbol = (market, code) => toTencentSymbol({ market, code })

// ---------- universe ----------
export function parseNdxCodes(source) {
  const block = source.match(/NDX_CODES[^=]*=\s*\[([\s\S]*?)\]/)?.[1] ?? ''
  return [...block.matchAll(/'([A-Z][A-Z0-9.]*)'/g)].map(m => m[1])
}
export function parseCompanyLines(source) {
  const out = []
  for (const line of source.split('\n')) {
    const parts = line.trim().split('|')
    if (parts.length < 4) continue
    if (/^\d{6}$/.test(parts[0])) out.push({ market: 'cn', code: parts[0], name: parts[1] })
    else if (/^\d{5}$/.test(parts[0])) out.push({ market: 'hk', code: parts[0], name: parts[1] })
    else if (/^[A-Z][A-Z.]{0,9}$/.test(parts[0])) out.push({ market: 'us', code: parts[0], name: parts[1] })
  }
  return out
}
export async function loadUniverse() {
  const universes = JSON.parse(await readFile(join(ROOT, 'public/data/market-cycle-universes.json'), 'utf8')).universes
  const items = new Map()
  const add = (market, code, group, name = '') => {
    const key = `${market}:${code}`
    const prev = items.get(key)
    items.set(key, { market, code, name: prev?.name || name, groups: [...new Set([...(prev?.groups ?? []), group])] })
  }
  for (const code of universes.csi300?.codes ?? []) add('cn', String(code).padStart(6, '0'), '沪深300')
  for (const code of universes.hsi?.codes ?? []) add('hk', String(code).padStart(5, '0'), '恒生指数')
  for (const code of universes.hstech?.codes ?? []) add('hk', String(code).padStart(5, '0'), '恒生科技')
  for (const code of parseNdxCodes(await readFile(join(ROOT, 'src/data/ndx100.ts'), 'utf8'))) add('us', code, '纳指100')
  for (const c of parseCompanyLines(await readFile(join(ROOT, 'src/data/companyCore.ts'), 'utf8'))) add(c.market, c.code, '研究公司', c.name)
  return [...items.values()]
}

// ---------- shared math ----------
/** OLS slope of weekly returns, Blume-adjusted (0.67β+0.33) and clamped to [0.3, 2.5]. */
export function weeklyBeta(stock, bench, { minWeeks = 52, maxWeeks = 104 } = {}) {
  const ret = rows => { const m = new Map(); for (let i = 1; i < rows.length; i++) m.set(rows[i][0], rows[i][1] / rows[i - 1][1] - 1); return m }
  const a = ret(stock), b = ret(bench)
  const pairs = [...a].filter(([d]) => b.has(d)).slice(-maxWeeks).map(([d, r]) => [r, b.get(d)])
  if (pairs.length < minWeeks) return null
  const mx = pairs.reduce((s, p) => s + p[1], 0) / pairs.length, my = pairs.reduce((s, p) => s + p[0], 0) / pairs.length
  let cov = 0, varx = 0
  for (const [y, x] of pairs) { cov += (x - mx) * (y - my); varx += (x - mx) ** 2 }
  if (!(varx > 0)) return null
  const raw = cov / varx
  return { raw: Number(raw.toFixed(3)), adjusted: Number(Math.min(2.5, Math.max(0.3, 0.67 * raw + 0.33)).toFixed(3)), weeks: pairs.length }
}

export function parseYahooWeekly(body) {
  const r = body?.chart?.result?.[0], ts = r?.timestamp, close = r?.indicators?.adjclose?.[0]?.adjclose
  if (!Array.isArray(ts) || !Array.isArray(close)) throw new Error('Yahoo周线无效')
  return ts.map((t, i) => [yahooBarDate(t, r.meta), close[i]]).filter(([, c]) => Number(c) > 0)
}
/** 月末收盘价（未复权，用于与当期财报算收益率）：[[YYYY-MM, close]] */
export function parseYahooMonthly(body) {
  const r = body?.chart?.result?.[0], ts = r?.timestamp, close = r?.indicators?.quote?.[0]?.close
  if (!Array.isArray(ts) || !Array.isArray(close)) throw new Error('Yahoo月线无效')
  return ts.map((t, i) => [new Date(t * 1000 + 864e5).toISOString().slice(0, 7), close[i]]).filter(([, c]) => Number(c) > 0).map(([m, c]) => [m, Number(Number(c).toPrecision(6))])
}

/**
 * 近5年自由现金流收益率的位置：每个月用当时已公布（财年结束后4个月）的最近一年 FCF ÷（月末价 × 当前股本）。
 * 当前股本近似历史股本，回购多的公司历史收益率略被低估。分位 = 历史月份中收益率低于当前的比例（越高越便宜）。
 */
export function fcfYieldHistory(years, monthly, shares, fx, price, taxRate) {
  if (!Array.isArray(monthly) || !(shares > 0) || !(price > 0)) return null
  // 与 DCF 起始现金流同一口径（scripts/lib/fcf.mjs）
  const fcf = years.filter(y => y.ocf != null && y.capex != null).map(y => ({ avail: new Date(Date.parse(y.fy) + 122 * 864e5).toISOString().slice(0, 7), v: fcff({ ...y, taxRate }) * fx }))
  if (!fcf.length) return null
  const hist = monthly.map(([m, close]) => { const f = fcf.find(x => x.avail <= m); return f ? f.v / (close * shares) : null }).filter(v => v != null)
  if (hist.length < 24) return null
  const now = fcf[0].v / (price * shares)
  const sorted = [...hist].sort((a, b) => a - b)
  const below = hist.filter(v => v < now).length, equal = hist.filter(v => v === now).length
  const r4 = v => Number((v * 100).toFixed(2))
  return { now: r4(now), pct: Math.round((below + equal / 2) / hist.length * 100), med: r4(sorted[Math.floor(sorted.length / 2)]), lo: r4(sorted[0]), hi: r4(sorted[sorted.length - 1]), n: hist.length }
}

export function parseWeekly(body, symbol) {
  const d = body?.data?.[symbol]
  const rows = d?.qfqweek ?? d?.week
  if (body?.code !== 0 || !Array.isArray(rows)) throw new Error(`${symbol}周线无效`)
  return rows.filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r?.[0]) && Number(r[2]) > 0).map(r => [r[0], Number(r[2])])
}

/** 盘中价标 pxLive / pxTime；快照里没有、由本脚本自取的报价标 pxSrc: 'live'（与公司库快照不是同一份，日期可能不同） */
const liveFields = q => ({ ...(q.live ? { pxLive: true, pxTime: q.time } : {}), ...(q.src === 'live' ? { pxSrc: 'live' } : {}) })

/** 快照里这只证券的收盘价；美股研究池分 us / adr / ndx 三组，同一代码只在一组（security-master.test 保证） */
export function snapshotQuote(snapshot, market, code, currency) {
  const keys = market === 'us' ? [`us:${code}`, `adr:${code}`, `ndx:${code}`] : [`${market}:${code}`]
  for (const key of keys) {
    const s = snapshot?.[key]
    if (s && Number(s.price) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(s.date ?? '') && (!currency || !s.currency || s.currency === currency)) return s
  }
  return null
}

/**
 * 价格一份为准（3.5）：现价取公司库快照的收盘价 price + date（快照只放收盘价，盘中价在它的 live 里、这里不用），
 * 与公司库、估值覆盖层是同一份；快照没有这只证券时才用本脚本自取的腾讯报价，并标 src: 'live'。
 * 腾讯报价照样提供名称与总股本。两边都没有返回 null。
 */
export function resolveQuote(q, snap) {
  if (snap) {
    const { live: _live, time: _time, ...rest } = q ?? {}
    return { ...rest, price: Number(snap.price), date: snap.date }
  }
  return q ? { ...q, src: 'live' } : null
}

/** 收盘前取到的 A 股/港股报价是盘中价，不是收盘价；返回 'HH:MM'，已收盘或美股返回 null。 */
export function liveQuoteTime(symbol, raw) {
  const close = symbol.startsWith('hk') ? '16:00' : symbol.startsWith('us') ? null : '15:00'
  if (!close) return null
  const t = raw.match(/[ T](\d{2}):(\d{2})/) ?? raw.match(/^\d{8}(\d{2})(\d{2})/)
  if (!t) return null
  const hhmm = `${t[1]}:${t[2]}`
  return hhmm < close ? hhmm : null
}

/** Tencent qt batch: name, last price, quote date and total shares (A股第73位、港股第70位；股本科目按面值计，面值非1元时不等于股数). */
export function parseQuotes(text) {
  const out = new Map()
  for (const m of text.matchAll(/v_([a-zA-Z]+[\w.]+)="([^"]*)"/g)) {
    const v = m[2].split('~')
    const price = Number(v[3])
    if (!(price > 0)) continue
    const raw = v[30] ?? ''
    const date = raw.replace(/\//g, '-').match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? (/^(\d{4})(\d{2})(\d{2})/.exec(raw)?.slice(1).join('-') ?? null)
    const total = Number(m[1].startsWith('hk') ? v[70] : m[1].startsWith('us') ? NaN : v[73])
    const live = liveQuoteTime(m[1], raw)
    out.set(m[1], { name: v[1], price, date, ...(live ? { live: true, time: live } : {}), ...(total > 0 ? { totalShares: total } : {}) })
  }
  return out
}

// ---------- 最近一期（TTM 与最新资产负债表，4.3） ----------
/** 去年同期的报告期：2026-09-30 → 2025-09-30（2 月 29 日按 28 日） */
export const priorYearDate = d => `${Number(d.slice(0, 4)) - 1}-${d.slice(5) === '02-29' ? '02-28' : d.slice(5)}`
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

// ---------- A 股 ----------
const CN_BORROWINGS = ['SHORT_LOAN', 'LONG_LOAN', 'BOND_PAYABLE', 'NONCURRENT_LIAB_1YEAR', 'LEASE_LIAB']
/** 普通股权益 = 归母权益 − 其他权益工具（优先股、永续债属于其他资金提供者；银行、券商常见） */
export const cnCommonEquity = z => { const eq = num(z?.TOTAL_PARENT_EQUITY); return eq == null ? null : eq - (num(z?.OTHER_EQUITY_TOOL) ?? 0) }
/**
 * A 股资产负债表 → 估值用的存量项目。有息负债：借款、债券、一年内到期、租赁都未列示时为 null，
 * 不按 0 计（东财对零值不返回字段，无法区分零与缺失；自动估值标数据不全）。
 */
export function cnBalance(z, general, e = cnEntries({}, z ?? {}, {}, general)) {
  const debt = num(e.debt) ?? (general ? sumOrNull(CN_BORROWINGS.map(k => num(z?.[k]))) : null)
  return { cash: num(e.cash), investments: num(e.nonOperating), debt, minority: num(e.minority), equity: cnCommonEquity(z), shares: num(e.shares), partialDebt: general && num(e.debt) == null && debt != null }
}
/** 东财分红明细（每 10 股派现，元）→ 最近一个已有年报分配的财年合计每股股息；只在金融企业的股息模型里用 */
export function cnDividendPerShare(rows) {
  const list = (rows ?? []).filter(r => Number(r.PRETAX_BONUS_RMB) > 0 && r.REPORT_DATE)
  const fy = list.map(r => day(r.REPORT_DATE)).filter(d => d.endsWith('12-31')).sort().at(-1)
  if (!fy) return null
  const total = list.filter(r => day(r.REPORT_DATE).startsWith(fy.slice(0, 4))).reduce((s, r) => s + Number(r.PRETAX_BONUS_RMB), 0) / 10
  return total > 0 ? { value: Number(total.toFixed(4)), currency: 'CNY', fy } : null
}
export async function collectCn(code, http) {
  // 东财 F10 代码：SH600519 / SZ000001 / BJ920001（交易所规则见 scripts/lib/security-id.mjs）
  const secu = toTencentSymbol({ market: 'cn', code }).toUpperCase()
  const html = await http.text(`${EM_BASE}Index?type=web&code=${secu}`)
  let industry = null
  try { industry = String((await http.json(`https://emweb.securities.eastmoney.com/PC_HSF10/CompanySurvey/PageAjax?code=${secu}`)).jbzl?.[0]?.EM2016 ?? '').split('-')[0] || null } catch { /* optional */ }
  const type = html.match(/id=["']hidctype["'][^>]*value=["'](\d+)["']/)?.[1]
  if (!type) throw new Error('公司类型字段缺失')
  // reportDateType：1 = 只看年报，0 = 全部报告期（季报为本年累计）
  const url = (path, extra = {}, dateType = '1') => { const u = new URL(EM_BASE + path); for (const [k, v] of Object.entries({ ...extra, companyType: type, reportDateType: dateType, code: secu })) u.searchParams.set(k, v); return u.toString() }
  const dates = ((await http.json(url('lrbDateAjaxNew'))).data ?? []).map(d => day(d.REPORT_DATE)).filter(d => d.endsWith('12-31')).slice(0, YEARS)
  if (!dates.length) throw new Error('未取得年报日期')
  const [lrb, zcfzb, xjllb] = await Promise.all(['lrb', 'zcfzb', 'xjllb'].map(p => http.json(url(`${p}AjaxNew`, { dates: dates.join(','), reportType: '1' }))))
  const pick = (res, d) => (res.data ?? []).find(x => day(x.REPORT_DATE) === d) ?? {}
  const orgType = pick(zcfzb, dates[0]).ORG_TYPE || pick(lrb, dates[0]).ORG_TYPE || ''
  const general = !orgType || orgType === '通用'
  const flows = (l, z, x) => {
    const e = cnEntries(l, z, x, general)
    // 中国会计准则把已付利息列在筹资活动，经营现金流本来就是付息前口径（FCFF），经营活动已付利息记 0
    return { revenue: num(e.revenue), ocf: num(e.operatingCashflow), capex: num(e.capex), da: num(e.da), sbc: null, interestInOcf: general ? 0 : null, ni: num(e.netIncome) }
  }
  const years = dates.map(d => ({ fy: d, ...flows(pick(lrb, d), pick(zcfzb, d), pick(xjllb, d)), equity: cnCommonEquity(pick(zcfzb, d)) }))
  const e = cnEntries(pick(lrb, dates[0]), pick(zcfzb, dates[0]), pick(xjllb, dates[0]), general)
  const notes = []
  let balance = cnBalance(pick(zcfzb, dates[0]), general, e), bsDate = dates[0], ttm = null
  try {
    const q = ((await http.json(url('lrbDateAjaxNew', {}, '0'))).data ?? []).map(d => day(d.REPORT_DATE)).find(d => d > dates[0] && !d.endsWith('12-31'))
    if (q) {
      const qp = priorYearDate(q)
      const [ql, qz, qx] = await Promise.all(['lrb', 'zcfzb', 'xjllb'].map(p => http.json(url(`${p}AjaxNew`, { dates: `${q},${qp}`, reportType: '1' }, '0'))))
      const cur = pick(qz, q)
      if (Object.keys(cur).length) { balance = cnBalance(cur, general); bsDate = q }
      ttm = buildTtm(q, years[0], flows(pick(ql, q), cur, pick(qx, q)), flows(pick(ql, qp), pick(qz, qp), pick(qx, qp)))
    }
  } catch (err) { notes.push(`最近一期季报未取到（${err.message}），沿用年报`) }
  if (balance.partialDebt) notes.push('未见借款/债券科目，有息负债仅含租赁与一年内到期负债')
  if (general && balance.debt == null) notes.push('报表未列示借款、债券、租赁科目：有息负债记为缺失（不按 0 计），自动估值标数据不全')
  let dps = null
  if (!general) try { dps = cnDividendPerShare((await http.json(`https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_SHAREBONUS_DET&columns=SECURITY_CODE,REPORT_DATE,PRETAX_BONUS_RMB&filter=(SECURITY_CODE="${code}")&sortColumns=REPORT_DATE&sortTypes=-1&pageSize=12`)).result?.data) } catch { /* optional */ }
  return {
    currency: 'CNY', filingCurrency: 'CNY', financial: !general, orgType, industry, years, notes, ttm, dps,
    latest: {
      fy: dates[0], bsDate, cash: balance.cash, investments: balance.investments, debt: balance.debt, shares: balance.shares ?? num(e.shares), minority: balance.minority, equity: balance.equity,
      interest: num(e.interestExpense), pretax: num(e.pretaxProfit), tax: num(e.incomeTax),
      ebitda: num(e.ebit) != null && num(e.da) != null ? num(e.ebit) + num(e.da) : null, netIncome: num(e.netIncome),
    },
    source: `${EM_BASE}Index?type=web&code=${secu}`,
  }
}

// ---------- 港股 ----------
const hkUrl = (report, code, filter, extra = {}) => {
  const u = new URL(HK_API)
  for (const [k, v] of Object.entries({ reportName: report, columns: 'ALL', filter: `(SECUCODE="${code}.HK")${filter}`, pageSize: '200', sortColumns: 'REPORT_DATE', sortTypes: '-1', source: 'F10', client: 'PC', ...extra })) u.searchParams.set(k, v)
  return u.toString()
}
const byCode = rows => new Map((rows ?? []).map(r => [r.STD_ITEM_CODE, Number(r.AMOUNT)]))
const HK_CCY = { 人民币: 'CNY', 港元: 'HKD', 港币: 'HKD', 美元: 'USD', 欧元: 'EUR' }
/** A+H 同名公司的匹配键：去掉行情名末尾的括注（如「紫金矿业(五百)」）、港股后缀（-W/-S）与「股份」「有限公司」。 */
export const listingKey = name => cleanName(name).replace(/\([^)]*\)$/, '').replace(/-(?:W|S|SW|R)+$/i, '').replace(/(?:股份)?(?:有限公司)?$/, '').trim()
/**
 * A+H 公司：港股行情里的总股本只含 H 股，而财报是全公司口径，直接相除会把每股价值放大数倍到二十倍。
 * 用对应 A 股行情里的总股本（含 H 股）代替；两边相差不足 5% 视为口径一致，保持原值。返回 'hk:代码' → 总股本。
 * 配对优先用证券主数据（pairs：港股代码 → A 股代码），主数据没有的再按名称匹配。
 */
export function dualListedShares(universe, quotes, pairs = null) {
  const aShares = new Map(), aByCode = new Map()
  for (const u of universe) if (u.market === 'cn') {
    const q = quotes.get(tencentSymbol('cn', u.code))
    if (q?.totalShares) { aShares.set(listingKey(q.name || u.name), q.totalShares); aByCode.set(u.code, q.totalShares) }
  }
  const out = new Map()
  for (const u of universe) if (u.market === 'hk') {
    const q = quotes.get(tencentSymbol('hk', u.code))
    const a = pairs?.has(u.code) ? aByCode.get(pairs.get(u.code)) : aShares.get(listingKey(q?.name || u.name))
    if (q?.totalShares && a && a > q.totalShares * 1.05) out.set(`hk:${u.code}`, a)
  }
  return out
}
/**
 * 财报金额实际所用币种。东方财富港股标准化报表（指标、资产负债、利润、现金流）的 CURRENCY 字段写着 HKD，
 * 但金额实际是人民币：按各期汇率把原报告币种统一折成了人民币。2026-11-30 实测：
 *   腾讯 00700（人民币报告）2024 营收 660,257,000,000 = 年报人民币原值；紫金 02899 与 A 股 601899 营收逐位相同；
 *   港交所 00388（港元报告）2023 股东应占溢利 10,749,581,640 = 港元 118.62 亿 × 0.906；
 *   金沙中国 01928（美元报告）2023 营收 46,278,361,800 = 美元 65.3 亿 × 7.08（人民币汇率，不是港元联系汇率 7.8）。
 * 所以港股一律按人民币处理，再折成港元报价币种（旧缓存里的 currency 字段不可信，不能据此折算）。
 */
export const statementCurrency = (market, cached) => market === 'hk' ? 'CNY' : cached?.currency
const HK_CCY_NAME = { CNY: '人民币', HKD: '港元', USD: '美元', EUR: '欧元' }
/** 港股财报币种说明；旧缓存里「本页未再折算」的说明是错的，发布时替换 */
export const hkCurrencyNote = filing => `东方财富标准化报表按人民币列示${filing && filing !== 'CNY' ? `（原报告币种 ${HK_CCY_NAME[filing] ?? filing}，已由数据源按各期汇率折成人民币）` : ''}，本页再按人民币兑港元汇率折算`
const STALE_HK_NOTE = /本页未再折算|东方财富标准化报表按人民币列示/
/** 发布时整理说明：港股统一换成正确的币种说明（旧缓存可能带着错误的「未再折算」），A+H 公司补股本说明 */
export function publishNotes(market, notes, dual) {
  const out = (notes ?? []).filter(n => market !== 'hk' || !STALE_HK_NOTE.test(n))
  if (market === 'hk') {
    const filing = (notes ?? []).map(n => /原报告币种 (\S+?)[，）]/.exec(n)?.[1]).find(Boolean)
    const code = filing ? Object.entries(HK_CCY_NAME).find(([, v]) => v === filing)?.[0] ?? filing : null
    out.push(hkCurrencyNote(code))
  }
  if (dual) out.push('A+H 公司：每股价值按 A 股总股本（含 H 股）计算，港股报价仅为 H 股价格')
  return out.length ? out : undefined
}
/** 港股普通股权益：每股净资产 × 已发行普通股（东财的每股净资产已扣永续资本证券，如汇丰）；对不上归母权益时用归母权益 */
export function hkCommonEquity(row) {
  const eq = num(row?.TOTAL_PARENT_EQUITY), bps = num(row?.BPS), n = num(row?.ISSUED_COMMON_SHARES)
  if (bps != null && n != null && eq != null && eq > 0 && bps * n / eq >= 0.5 && bps * n / eq <= 1.001) return bps * n
  return eq
}
const HK_LEASES = ['004011006', '004020005']
/**
 * 港股资产负债表 → 估值用的存量项目。有息负债：银行贷款、应付票据都未列示时只计租赁（标为部分口径）；
 * 租赁也没有则为 null，不按 0 计（是否真无负债由估算时结合利息支出判断）。
 */
export function hkBalance(bal, row) {
  const e = hkEntries(bal, new Map(), new Map(), row ?? {})
  const leases = bal?.size ? sumOrNull(HK_LEASES.map(c => Number.isFinite(bal.get(c)) ? bal.get(c) : null)) : null
  const debt = num(e.debt) ?? leases
  return {
    cash: sumOrNull([num(e.cash), num(e.shortTermDeposits)]), investments: num(e.nonOperating) != null ? num(e.nonOperating) - (num(e.shortTermDeposits) ?? 0) : null,
    debt, minority: num(e.minority), equity: hkCommonEquity(row), shares: num(e.shares), partialDebt: num(e.debt) == null && debt != null,
  }
}
const HK_CF_CODES = ['003999', '005005', '005007', '001009', '003002']
export async function collectHk(code, http) {
  const main = (await http.json(hkUrl('RPT_HKF10_FN_MAININDICATOR', code, '(DATE_TYPE_CODE="001")', { pageSize: String(YEARS + 1) }))).result?.data ?? []
  const row = main[0]
  if (!row) throw new Error('未取得港股年度指标')
  const date = day(row.REPORT_DATE)
  const [summary, bal, inc, cf, periods] = await Promise.all([
    http.json(hkUrl('RPT_CUSTOM_HKSK_APPFN_CASHFLOW_SUMMARY', code, '', { columns: 'SECUCODE,REPORT_DATE,CURRENCY,ACCOUNT_STANDARD,REPORT_TYPE', pageSize: '10' })),
    http.json(hkUrl('RPT_HKF10_FN_BALANCE_PC', code, `(REPORT_DATE='${date}')`)),
    http.json(hkUrl('RPT_HKF10_FN_INCOME_PC', code, `(REPORT_DATE='${date}')`)),
    // 全部报告期（年报、中报、季报都是本财年累计），供逐年与 TTM 共用
    http.json(hkUrl('RPT_HKF10_FN_CASHFLOW_PC', code, `(STD_ITEM_CODE in (${HK_CF_CODES.map(c => `"${c}"`).join(',')}))`, { columns: 'REPORT_DATE,STD_ITEM_CODE,AMOUNT,DATE_TYPE_CODE' })),
    http.json(hkUrl('RPT_HKF10_FN_MAININDICATOR', code, '', { pageSize: '8' })).catch(() => null),
  ])
  let industry = null
  try {
    const type = (await http.json(hkUrl('RPT_HKF10_INFO_ORGPROFILE', code, '', { columns: 'SECUCODE,INDUSTRY_TYPE,BELONG_INDUSTRY', pageSize: '1', sortColumns: 'SECUCODE' }))).result?.data?.[0]
    industry = String(type?.INDUSTRY_TYPE ?? '').split('-')[1] || type?.BELONG_INDUSTRY || null
  } catch { /* optional */ }
  const report = summary.result?.data?.[0]?.REPORT_LIST?.find(r => day(r.REPORT_DATE) === date)
  // 标准化报表金额是人民币（见 statementCurrency 的实测说明）；「报告币种」只是原始财报币种，用于提示与选折现利率
  const filingCurrency = HK_CCY[report?.CURRENCY] ?? report?.CURRENCY ?? null
  const currency = statementCurrency('hk')
  const flows = hkFlows(cf.result?.data ?? [])
  const years = main.slice(0, YEARS).map(r => ({ fy: day(r.REPORT_DATE), ...flows(r), equity: hkCommonEquity(r) }))
  const balMap = byCode(bal.result?.data)
  const latestCf = new Map(['003999', '005005', '005007', '001009'].map(c => [c, flows.at(date, c)]).filter(([, v]) => v != null))
  const e = hkEntries(balMap, byCode(inc.result?.data), latestCf, row)
  const orgType = row.ORG_TYPE || ''
  const notes = []
  let balance = hkBalance(balMap, row), bsDate = date, ttm = null
  // 最近一期：取比年报新、且本期与去年同期的经营现金流、资本开支都齐的那一期（腾讯三季报不披露资本开支，退到中报）
  const interim = hkInterim(periods?.result?.data ?? [], date, flows)
  if (interim) {
    ttm = buildTtm(interim.end, years[0], interim.cur, interim.prior)
    try {
      const b = byCode((await http.json(hkUrl('RPT_HKF10_FN_BALANCE_PC', code, `(REPORT_DATE='${interim.end}')`))).result?.data)
      if (b.size) { balance = hkBalance(b, interim.row); bsDate = interim.end }
    } catch { /* 沿用年报资产负债表 */ }
  }
  const financial = !!orgType && orgType !== '一般企业'
  if (!financial && balance.partialDebt) notes.push('报表未列示银行贷款或应付票据，有息负债仅含租赁负债')
  if (!financial && balance.debt == null) notes.push('报表未列示银行贷款、应付票据或租赁：有息负债记为缺失（不按 0 计），自动估值标数据不全')
  notes.push('港股标准化现金流量表未单列股权激励，自由现金流未扣除；科技公司可能因此偏高')
  notes.push(hkCurrencyNote(filingCurrency))
  const dpsHkd = num(row.DPS_HKD)
  return {
    currency, filingCurrency, financial, orgType, industry, years, notes, ttm,
    dps: dpsHkd != null && dpsHkd > 0 ? { value: dpsHkd, currency: 'HKD', fy: date } : null,
    latest: {
      fy: date, bsDate, cash: balance.cash, investments: balance.investments, debt: balance.debt, shares: num(e.shares), minority: balance.minority, equity: balance.equity,
      interest: num(e.interestExpense), pretax: num(e.pretaxProfit), tax: num(e.incomeTax),
      ebitda: num(e.ebit) != null && num(e.da) != null ? num(e.ebit) + num(e.da) : null, netIncome: num(e.netIncome),
    },
    source: `https://emweb.securities.eastmoney.com/PC_HKF10/FinancialAnalysis/index?type=web&code=${code}`,
  }
}
/** 港股现金流按报告期取数：经营现金流、资本开支（固定资产 + 无形资产）、折旧摊销、经营活动已付利息（该期有现金流明细而无此项即为 0） */
export function hkFlows(cfRows) {
  const at = (d, c) => { const r = cfRows.find(x => day(x.REPORT_DATE) === d && x.STD_ITEM_CODE === c); return r ? Number(r.AMOUNT) : null }
  const has = d => cfRows.some(x => day(x.REPORT_DATE) === d)
  const f = r => {
    const d = day(r.REPORT_DATE), ppe = at(d, '005005'), intangible = at(d, '005007')
    return { revenue: num(r.OPERATE_INCOME), ocf: num(r.NETCASH_OPERATE) ?? at(d, '003999'), capex: ppe == null ? null : ppe + (intangible ?? 0), da: at(d, '001009'), sbc: null, interestInOcf: at(d, '003002') ?? (has(d) ? 0 : null), ni: num(r.HOLDER_PROFIT) }
  }
  f.at = at
  return f
}
/** 港股最近一期（比年报新的中报/季报）及去年同期；两期的经营现金流、资本开支都齐才用 */
export function hkInterim(rows, fyEnd, flows) {
  const byDate = new Map(rows.map(r => [day(r.REPORT_DATE), r]))
  for (const r of [...rows].sort((a, b) => String(b.REPORT_DATE).localeCompare(String(a.REPORT_DATE)))) {
    const end = day(r.REPORT_DATE)
    if (end <= fyEnd || r.DATE_TYPE_CODE === '001' || (r.START_DATE && day(r.START_DATE) <= fyEnd)) continue
    const p = byDate.get(priorYearDate(end))
    if (!p) continue
    const cur = flows(r), prior = flows(p)
    if ([cur.ocf, cur.capex, prior.ocf, prior.capex].every(v => v != null)) return { end, row: r, cur, prior }
  }
  return null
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
    if (diluted) { shares = { value: diluted.value, date: diluted.periodEnd, classes: 1 }; notes.push('封面未披露流通股数，按最近财年加权平均稀释股数') }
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
let tickerMap
export async function collectUs(code, http, asOf) {
  tickerMap ??= http.json('https://www.sec.gov/files/company_tickers.json', { headers: { 'User-Agent': SEC_UA } })
  const cik = Object.values(await tickerMap).find(t => t.ticker === code.replace('.', '-'))?.cik_str
  if (!cik) throw new Error('未找到 SEC CIK')
  const url = `https://data.sec.gov/api/xbrl/companyfacts/CIK${String(cik).padStart(10, '0')}.json`
  const facts = collectUsFacts(await http.json(url, { headers: { 'User-Agent': SEC_UA } }), asOf)
  let industry = null, sic = null
  try { const sub = await http.json(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, '0')}.json`, { headers: { 'User-Agent': SEC_UA } }); industry = sicIndustry(sub.sic, sub.sicDescription); sic = Number(sub.sic) || null } catch { /* optional */ }
  // 金融企业按行业识别（SIC 60–63），与 A 股、港股的机构类型（银行/保险/证券）同等处理
  const kind = sicFinancialKind(sic)
  return { ...facts, industry, sic, financial: !!kind, orgType: kind ?? '', source: `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cik}&type=10-K` }
}

/** 全角转半角；只去掉汉字之间的空格（“万  科Ａ”→“万科A”），保留英文名中的空格（“Adobe Inc.”） */
export const cleanName = name => String(name).normalize('NFKC').replace(/\s+/g, ' ').replace(/(?<=[\u3400-\u9fff])\s+|\s+(?=[\u3400-\u9fff])/g, '').trim()

// ---------- 发布 ----------
/**
 * 证券主数据（public/data/security-master.json）里估值要用的两张表：
 *   pairs：港股代码 → 同一家公司的 A 股代码（只取同花顺 A/H 表等可靠来源；按名称补的对子可能不是同一法人，如中国联通 00762 与 600050）
 *   depositary：美股代码（连字符写法）→ 存托凭证信息（form = ADS / direct，ordinaryPerUnit = 每份 ADS 对应普通股数）
 */
export function securityMasterMaps(records) {
  const pairs = new Map(), depositary = new Map()
  for (const r of records ?? []) {
    if (r.market === 'HK') { const a = (r.related ?? []).find(x => x.rel === 'A+H' && x.source !== 'name-match'); if (a) pairs.set(r.code, String(a.id).split('.').at(-1)) }
    if (r.market === 'US' && r.depositary) depositary.set(r.code, r.depositary)
  }
  return { pairs, depositary }
}
export async function loadSecurityMaster(path = join(ROOT, 'public/data/security-master.json')) {
  return securityMasterMaps((await readJson(path, { records: [] })).records)
}
/** 现金流的经营币种（选无风险利率与永续增长用，4.3）：A 股人民币；港股取原报告币种；美股取 SEC 报表币种（拼多多为人民币） */
export function cashFlowCurrency(market, c) {
  if (market === 'cn') return 'CNY'
  if (market === 'us') return c?.currency ?? 'USD'
  if (c?.filingCurrency) return c.filingCurrency
  const name = (c?.notes ?? []).map(n => /原报告币种 (\S+?)[，）]/.exec(n)?.[1]).find(Boolean)
  return name ? Object.entries(HK_CCY_NAME).find(([, v]) => v === name)?.[0] ?? 'CNY' : 'CNY'
}
const ZERO_DEBT_NOTE = /有息负债按\s*0/
/** 旧缓存（结构版本 < 4）把缺失负债填成了 0 并留下「有息负债按0」的说明：发布时还原为缺失 */
export const cachedDebt = c => (c?.schema ?? 0) < 4 && c?.latest?.debt === 0 && (c.notes ?? []).some(n => ZERO_DEBT_NOTE.test(n)) ? null : c?.latest?.debt ?? null
/** 去掉末尾连续的 null，旧条目只有 4～6 列也照常读取 */
const trimRow = row => { let n = row.length; while (n > 4 && row[n - 1] == null) n--; return row.slice(0, n) }
/**
 * 缓存条目 → 发布条目（金额按 k 折成报价币种，取整到元）。
 * years 列：[财年, 营收, 经营现金流, 资本开支, 折旧摊销, 股权激励, 经营活动已付利息, 归母净利润, 普通股权益]
 */
export function publishItem(u, c, q, { k = 1, conv = null, stmtCcy, quoteCcy, shares, dual = false, depositary = null, fyh } = {}) {
  const scale = v => v == null || !Number.isFinite(v) ? null : Math.round(v * k)
  const quoteDps = c.dps?.value > 0 ? (c.dps.currency === quoteCcy ? c.dps.value : c.dps.currency === stmtCcy ? Number((c.dps.value * k).toFixed(4)) : null) : null
  const adrPer = depositary?.form === 'ADS' && Number(depositary.ordinaryPerUnit) > 0 ? Number(depositary.ordinaryPerUnit) : null
  const dps = depositary?.form === 'ADS' ? (quoteDps != null && adrPer ? Number((quoteDps * adrPer).toFixed(4)) : null) : quoteDps
  const t = c.ttm
  const debt = cachedDebt(c)
  const notes = (c.notes ?? []).filter(n => !ZERO_DEBT_NOTE.test(n))
  if (debt == null && c.latest?.debt === 0) notes.push('报表未列示有息负债科目：有息负债记为缺失（不按 0 计），自动估值标数据不全')
  return {
    m: u.market, c: u.code, n: cleanName(q.name || u.name), g: u.groups, px: q.price, pxDate: q.date, ...liveFields(q), ccy: quoteCcy,
    fy: c.latest.fy, fin: c.financial || undefined, org: c.orgType || undefined,
    years: c.years.map(y => trimRow([y.fy.slice(0, 4), scale(y.revenue), scale(y.ocf), scale(y.capex), scale(y.da ?? null), scale(y.sbc ?? null), scale(y.interestInOcf ?? null), scale(y.ni ?? null), scale(y.equity ?? null)])),
    ttm: t && t.end > c.latest.fy ? { end: t.end, rev: scale(t.revenue), ocf: scale(t.ocf), capex: scale(t.capex), sbc: scale(t.sbc), int: scale(t.interestInOcf), ni: scale(t.ni) } : undefined,
    bs: c.latest.bsDate && c.latest.bsDate !== c.latest.fy ? c.latest.bsDate : undefined,
    cash: scale(c.latest.cash), inv: scale(c.latest.investments), debt: scale(debt), mi: scale(c.latest.minority ?? null), eq: scale(c.latest.equity ?? null) ?? undefined, shares,
    interest: scale(c.latest.interest), pretax: scale(c.latest.pretax), tax: scale(c.latest.tax), ebitda: scale(c.latest.ebitda), ni: scale(c.latest.netIncome),
    dps: dps ?? undefined,
    beta: c.beta?.adjusted ?? null, betaRaw: c.beta?.raw ?? null, betaWeeks: c.beta?.weeks ?? null,
    fx: conv ? { from: stmtCcy, rate: conv.rate, date: conv.date, ...(conv.src ? { src: conv.src } : {}) } : undefined, cfc: cashFlowCurrency(u.market, c),
    adr: depositary?.form === 'ADS' ? { per: adrPer } : undefined,
    ind: c.industry || undefined, fyh,
    notes: publishNotes(u.market, notes, dual), src: c.source, at: c.fetchedAt.slice(0, 10),
  }
}
export const AH_NOTE = rate => `A+H 公司：财务数据、股本与折现率统一取 A 股（同一家公司、同一套报表），H 股合理价 = A 股合理价 × 人民币兑港元 ${Number(rate.toFixed(4))}；H 股现价相对 A 股的折价是两地资金面差异，不改变内在价值`
/**
 * A+H 公司的 H 股条目改用 A 股的财务数据（4.2）：两地各采一套标准化报表会口径不一（紫金 2025 年报 A 股有息负债 1645 亿、
 * 港股标准化报表 945 亿），折现率也按两地行情分别算，于是同一家公司 H 股合理价 18.1 港元、A 股 25.4 元（约 29.9 港元）。
 * 改为：财务数据、总股本、β 与 A 股一致，金额 × 人民币兑港元；ah.px 记 A 股现价，WACC 的市值按 A 股算，保证同一个折现率。
 * 只处理主数据可靠配对；A 股不在预填库时保持港股报表口径。
 */
export function unifyAPlusH(items, pairs, cnyHkd, fyhOf = h => h.fyh) {
  if (!(cnyHkd?.rate > 0)) return items
  const cn = new Map(items.filter(i => i.m === 'cn').map(i => [i.c, i]))
  const k = cnyHkd.rate, s = v => v == null || !Number.isFinite(v) ? null : Math.round(v * k)
  return items.map(h => {
    if (h.m !== 'hk') return h
    const a = cn.get(pairs.get(h.c))
    if (!a || !a.years?.length || a.ccy !== 'CNY') return h
    const t = a.ttm
    const { fx: _fx, ah: prevAh, ...rest } = h
    return {
      ...rest, fy: a.fy, fin: a.fin, org: a.org,
      years: a.years.map(([fy, ...v]) => [fy, ...v.map(s)]),
      ttm: t ? { end: t.end, rev: s(t.rev), ocf: s(t.ocf), capex: s(t.capex), sbc: s(t.sbc), int: s(t.int), ni: s(t.ni) } : undefined, bs: a.bs,
      cash: s(a.cash), inv: s(a.inv), debt: s(a.debt), mi: s(a.mi ?? null), eq: s(a.eq ?? null) ?? undefined, shares: a.shares,
      interest: s(a.interest), pretax: s(a.pretax), tax: s(a.tax), ebitda: s(a.ebitda), ni: s(a.ni),
      dps: a.dps != null ? Number((a.dps * k).toFixed(4)) : undefined,
      beta: a.beta, betaRaw: a.betaRaw, betaWeeks: a.betaWeeks, cfc: 'CNY',
      fx: { from: 'CNY', rate: k, date: cnyHkd.date, ...(cnyHkd.src ? { src: cnyHkd.src } : {}) },
      ah: { code: a.c, px: a.px, pxDate: a.pxDate, hBeta: prevAh?.hBeta ?? h.beta ?? null },
      fyh: fyhOf(h, a), notes: [...(a.notes ?? []), AH_NOTE(k)], src: a.src, at: a.at,
    }
  })
}

// ---------- 列表摘要 ----------
export async function autoSummary(lib) {
  const { buildAutoDcf, encodeAutoSummary } = await import('../src/features/dcf/autoDcf.ts')
  return encodeAutoSummary(buildAutoDcf(lib), lib.generatedAt)
}

// ---------- run ----------
function makeHttp(fetchImpl, concurrency = 3) {
  let active = 0
  const queue = []
  const slot = () => new Promise(resolve => { const go = () => { active++; resolve() }; active < concurrency ? go() : queue.push(go) })
  const release = () => { active--; queue.shift()?.() }
  const get = async (url, opts = {}) => {
    try { return await once(url, opts) } catch (e) {
      if (/HTTP (4\d\d)/.test(e.message) && !/HTTP 429/.test(e.message)) throw e
      await new Promise(r => setTimeout(r, 1500))
      return once(url, opts)
    }
  }
  const once = async (url, { headers = {}, as = 'json' } = {}) => {
    await slot()
    try {
      const res = await fetchImpl(url, { headers: { 'User-Agent': UA, ...headers }, signal: AbortSignal.timeout(20000) })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      if (as === 'gbk') return new TextDecoder('gbk').decode(await res.arrayBuffer())
      return as === 'text' ? res.text() : res.json()
    } finally { release() }
  }
  return { json: (u, o) => get(u, o), text: (u, o) => get(u, { ...o, as: 'text' }), gbk: (u, o) => get(u, { ...o, as: 'gbk' }) }
}
async function readJson(path, fallback) { try { return JSON.parse(await readFile(path, 'utf8')) } catch { return fallback } }
async function writeJson(path, data) { await writeFile(`${path}.tmp`, JSON.stringify(data)); await rename(`${path}.tmp`, path) }

/** 汇率观测日最多落后行情日几个 A 股交易日：fx.json 由 fx-rates 工作流每个交易日写一次，落后超过 1 个交易日说明漏跑，记 issue（产物 partial） */
export const FX_MAX_LAG_SESSIONS = 1
const FX_TABLE_URL = 'data/fx.json'

/**
 * 财报币种 → 报价币种的汇率，取自统一汇率表 public/data/fx.json（TODO 3.7）。按行情日 asOf 查（fxRateOn）：
 * 中间价历史有的币种取不晚于 asOf 的那期，没有历史的币种（欧洲央行 / Yahoo 补缺）只在最新值不晚于 asOf 时用；取不到就是缺失，不猜。
 * 返回 { rates: { 'RUBUSD': { rate, date, src, match } }, missing: ['RUB/USD'], stale: ['…'] }；缺失与落后都写进 issues。
 */
export function fxFromTable(table, pairs, asOf, issues, maxLag = FX_MAX_LAG_SESSIONS) {
  const rates = {}, missing = [], stale = []
  for (const [from, to] of pairs) {
    if (from === to || rates[`${from}${to}`]) continue
    const r = fxRateOn(table, from, to, asOf)
    if (!r) { missing.push(`${from}/${to}`); continue }
    const lag = fxLagSessions(r.date, asOf)
    rates[`${from}${to}`] = { rate: roundRate(r.rate), date: r.date, src: r.sources.join('+'), match: r.match }
    if (lag > maxLag) {
      stale.push(`${from}/${to}`)
      issues.push(`汇率 ${from}/${to} 取自 fx.json 的 ${r.date}，比行情日 ${asOf} 落后 ${lag} 个交易日（汇率表未按时刷新）`)
    }
  }
  return { rates, missing, stale }
}

/** fx.json 整个文件不存在时的兜底（只此一种情况）：逐对现取 frankfurter（欧洲央行参考汇率，没有卢布等币种）；产物记 issue → partial */
async function fxFromFrankfurter(http, pairs, issues) {
  const rates = {}, missing = []
  for (const [from, to] of pairs) {
    if (from === to || rates[`${from}${to}`]) continue
    try {
      const body = await http.json(`https://api.frankfurter.dev/v1/latest?base=${from}&symbols=${to}`)
      const rate = body?.rates?.[to]
      if (Number.isFinite(rate)) rates[`${from}${to}`] = { rate, date: body.date, src: 'ecb-frankfurter', match: 'latest' }
      else missing.push(`${from}/${to}`)
    } catch (e) { missing.push(`${from}/${to}`); issues.push(`汇率 ${from}/${to} 兜底获取失败：${e.message}`) }
  }
  return { rates, missing, stale: [] }
}

/** 汇率：读 fx.json；文件缺失才兜底现取。返回 { rates, missing, stale, meta }（meta 写进产物顶层 fx，记录汇率表日期与来源） */
export async function loadFx({ http, pairs, asOf, issues, file = FX_FILE }) {
  const table = readFxTableIfPresent(file)
  if (!table) {
    issues.push('public/data/fx.json 不存在：汇率改为现取 frankfurter 兜底（欧洲央行参考汇率，口径与站内汇率表不同）')
    const out = await fxFromFrankfurter(http, pairs, issues)
    return { ...out, meta: { table: null, fallback: 'frankfurter', pairs: out.rates } }
  }
  const out = fxFromTable(table, pairs, asOf, issues)
  return { ...out, meta: { table: FX_TABLE_URL, asOf: table.date ?? null, generatedAt: table.meta?.generatedAt ?? null, status: table.meta?.status ?? null, pairs: out.rates } }
}

/** 汇率缺失时沿用上次发布的条目要带的标记：fxGap = 缺的币种对；自动估值据此标「数据不全」，不拿旧汇率折算的数给结论 */
export const FX_GAP_NOTE = pair => `汇率 ${pair} 不在站内汇率表（fx.json）：本条沿用上次发布的财报折算数据，仅更新现价；汇率补齐前不给自动估值`
export function carryWithFxGap(old, pair) {
  const notes = (old.notes ?? []).filter(n => !n.startsWith('汇率 ') || !n.includes('不在站内汇率表'))
  return { ...old, fxGap: pair, notes: [FX_GAP_NOTE(pair), ...notes] }
}

async function riskFree() {
  const auto = await readJson(join(ROOT, 'public/data/market-cycle-auto.json'), { facts: [] })
  const cn = auto.facts.filter(f => f.metricId === 'cn10y').sort((a, b) => a.observationDate.localeCompare(b.observationDate)).at(-1)
  const us = (await readJson(join(ROOT, 'public/data/macro-us.json'), { series: {} })).series?.tenYear?.latest
  return {
    cn: cn ? { value: cn.value, date: cn.observationDate, label: '中国10年期国债' } : { value: 1.9, date: null, label: '中国10年期国债（默认值）' },
    us: us ? { value: us.value, date: us.date, label: '美国10年期国债' } : { value: 4.2, date: null, label: '美国10年期国债（默认值）' },
  }
}

export async function run({ fetchImpl = fetch, now = new Date(), timeLimitMs = Number(process.env.DCF_TIME_LIMIT_MS) || 20 * 60e3, budget = Number(process.env.DCF_BUDGET) || Infinity, log = console.log } = {}) {
  const started = Date.now(), asOf = now.toISOString().slice(0, 10)
  const http = makeHttp(fetchImpl)
  await mkdir(CACHE, { recursive: true })
  const universe = await loadUniverse()
  const issues = []
  // 1) quotes for everyone, batched
  const quotes = new Map()
  const symbols = universe.map(u => tencentSymbol(u.market, u.code))
  for (let i = 0; i < symbols.length; i += 60) {
    try { for (const [k, v] of parseQuotes(await http.gbk(`https://qt.gtimg.cn/q=${symbols.slice(i, i + 60).join(',')}`))) quotes.set(k, v) }
    catch (e) { issues.push(`行情批次${i / 60 + 1}失败：${e.message}`) }
  }
  // 2) benchmarks for beta
  const bench = {}
  for (const [m, s] of Object.entries(BENCHMARK)) {
    try { bench[m] = parseYahooWeekly(await http.json(weeklyUrl(s))) } catch (e) { issues.push(`${s}基准周线失败：${e.message}`) }
  }
  // 3) fundamentals, stale-first, bounded by time and budget
  const cachePath = u => join(CACHE, `${u.market}-${u.code}.json`)
  const cached = new Map(await Promise.all(universe.map(async u => [`${u.market}:${u.code}`, await readJson(cachePath(u), null)])))
  const age = u => { const c = cached.get(`${u.market}:${u.code}`); return c?.fetchedAt && c.schema === CACHE_SCHEMA ? (now - Date.parse(c.fetchedAt)) / 864e5 : Infinity }
  const due = universe.filter(u => age(u) >= FUNDAMENTAL_TTL_DAYS).sort((a, b) => age(b) - age(a)).slice(0, budget)
  let next = 0, refreshed = 0, failed = 0
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (next < due.length && Date.now() - started < timeLimitMs) {
      const u = due[next++]
      try {
        const facts = u.market === 'cn' ? await collectCn(u.code, http) : u.market === 'hk' ? await collectHk(u.code, http) : await collectUs(u.code, http, asOf)
        const sym = yahooSymbol(u.market, u.code)
        let beta = null
        try { if (bench[u.market] && sym) beta = weeklyBeta(parseYahooWeekly(await http.json(weeklyUrl(sym))), bench[u.market]) } catch { /* beta optional */ }
        let monthly = null
        try { if (sym) monthly = parseYahooMonthly(await http.json(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=5y&interval=1mo`)) } catch { /* optional */ }
        const entry = { ...facts, beta, monthly, schema: CACHE_SCHEMA, fetchedAt: now.toISOString() }
        await writeJson(cachePath(u), entry)
        cached.set(`${u.market}:${u.code}`, entry)
        refreshed++
      } catch (e) {
        failed++
        const prev = cached.get(`${u.market}:${u.code}`)
        cached.set(`${u.market}:${u.code}`, { ...(prev ?? {}), error: e.message, errorAt: now.toISOString() })
        if (!prev?.years) await writeJson(cachePath(u), { error: e.message, fetchedAt: now.toISOString() })
      }
    }
  }))
  if (next < due.length) issues.push(`时限内未刷新 ${due.length - next} 家，下次继续`)
  // 4) FX for statements reported in a currency other than the quote currency
  const quoteCcy = { cn: 'CNY', hk: 'HKD', us: 'USD' }
  const pairs = universe.map(u => [statementCurrency(u.market, cached.get(`${u.market}:${u.code}`)), quoteCcy[u.market]]).filter(([a, b]) => a && a !== b)
  const fxLoaded = await loadFx({ http, pairs: [...new Map(pairs.map(p => [p.join(''), p])).values()], asOf, issues })
  const fx = fxLoaded.rates
  const fxGaps = new Map() // 'RUB/USD' → [代码…]
  // 5) publish; a company not yet in this machine's cache keeps its last published entry (with today's price)
  const master = await loadSecurityMaster()
  const dual = dualListedShares(universe, quotes, master.pairs)
  const sharesOf = (u, q, c) => dual.get(`${u.market}:${u.code}`) ?? q?.totalShares ?? c?.latest?.shares ?? null
  const previous = new Map(((await readJson(OUT_FILE, null))?.items ?? []).map(i => [`${i.m}:${i.c}`, i]))
  const snapshot = await readJson(SNAPSHOT_FILE, {})
  const items = []
  let carried = 0, livePriced = 0
  for (const u of universe) {
    const c = cached.get(`${u.market}:${u.code}`)
    const q = resolveQuote(quotes.get(tencentSymbol(u.market, u.code)), snapshotQuote(snapshot, u.market, u.code, quoteCcy[u.market]))
    if (q?.src === 'live') livePriced++
    const old = previous.get(`${u.market}:${u.code}`)
    const stmtCcy = statementCurrency(u.market, c)
    const conv = c?.years && stmtCcy !== quoteCcy[u.market] ? fx[`${stmtCcy}${quoteCcy[u.market]}`] : null
    const usable = c?.years && q && (stmtCcy === quoteCcy[u.market] || conv)
    if (!usable) {
      // 汇率表里没有这对币种：不猜汇率，也不把旧汇率折算的数当成新的——沿用上次条目并标 fxGap（自动估值记数据不全）
      const gap = c?.years && stmtCcy && stmtCcy !== quoteCcy[u.market] && !conv ? `${stmtCcy}/${quoteCcy[u.market]}` : null
      if (gap) fxGaps.set(gap, [...(fxGaps.get(gap) ?? []), u.code])
      if (old) {
        const base = gap ? carryWithFxGap(old, gap) : old
        items.push(q ? { ...base, px: q.price, pxDate: q.date, pxLive: undefined, pxTime: undefined, pxSrc: undefined, ...liveFields(q), ...(sharesOf(u, q, null) ? { shares: sharesOf(u, q, null) } : {}) } : base); carried++
      }
      continue
    }
    const k = conv?.rate ?? 1
    const taxRate = shieldTaxRate(c.latest.tax, c.latest.pretax)
    const depositary = u.market === 'us' ? master.depositary.get(u.code.replace('.', '-')) : null
    const ordinaryShares = sharesOf(u, q, c)
    const adrPer = depositary?.form === 'ADS' && Number(depositary.ordinaryPerUnit) > 0 ? Number(depositary.ordinaryPerUnit) : null
    const valuationShares = depositary?.form === 'ADS' ? (adrPer && ordinaryShares ? ordinaryShares / adrPer : null) : ordinaryShares
    items.push(publishItem(u, c, q, { k, conv, stmtCcy, quoteCcy: quoteCcy[u.market], shares: ordinaryShares, dual: dual.has(`${u.market}:${u.code}`), depositary,
      fyh: fcfYieldHistory(c.years, c.monthly, valuationShares, k, q.price, taxRate) || undefined }))
  }
  // 不进 issues（那会把产物标 partial）：自取报价是正常兜底，条目上已标 pxSrc: live
  if (livePriced) log(`DCF预填：${livePriced} 家不在公司库行情快照（companyMarketSnapshot），现价用本脚本自取的腾讯报价并标 pxSrc: live`)
  for (const [pair, codes] of fxGaps) issues.push(`汇率 ${pair} 不在 fx.json：${codes.length} 家（${codes.slice(0, 8).join('、')}${codes.length > 8 ? '…' : ''}）沿用上次发布的数据并标 fxGap，不给自动估值`)
  // A+H：H 股统一用 A 股的财务数据、股本与折现率（4.2）
  const cnyHkd = fx.CNYHKD
  const unified = unifyAPlusH(items, master.pairs, cnyHkd, (h, a) => {
    const hc = cached.get(`hk:${h.c}`), ac = cached.get(`cn:${a.c}`)
    return ac?.years && hc?.monthly ? fcfYieldHistory(ac.years, hc.monthly, a.shares, cnyHkd.rate, h.px, shieldTaxRate(ac.latest?.tax, ac.latest?.pretax)) || undefined : h.fyh
  })
  items.splice(0, items.length, ...unified)
  const out = { schemaVersion: 1, generatedAt: now.toISOString(), riskFree: await riskFree(), fx: fxLoaded.meta, universe: universe.length, issues, items }
  // 统一外壳与原字段并列（数据日 = 最新现价日；有采集问题或过期价格占比超一成时 status 为 partial）
  await writeJson(OUT_FILE, envelopeFor(OUT_FILE, out))
  await writeJson(SUMMARY_FILE, envelopeFor(SUMMARY_FILE, await autoSummary(out)))
  log(`DCF预填：${items.length}/${universe.length} 家可用（沿用上次 ${carried}）；本次刷新 ${refreshed}、失败 ${failed}、待续 ${Math.max(0, due.length - next)}；用时 ${Math.round((Date.now() - started) / 1000)}s`)
  return out
}

if (process.argv[1] === fileURLToPath(import.meta.url)) run().catch(e => { console.error(e); process.exitCode = 1 })
