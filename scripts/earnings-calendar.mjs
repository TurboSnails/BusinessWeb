// 「财报前瞻」数据：public/data/earnings-calendar.json（页面 /earnings 懒加载）。
// 收公司库里的公司（companyCore.resolveMarket 合并手工研究页 + public/data/{m}.json，与 UI 同一口径），
// 外加公司库外、Yahoo 日历里市值 ≥ EXTRA_MIN_CAP 的美股（inLibrary: false，名称取 Yahoo 英文名，没有站内研究），
// 窗口：今天前 14 天（已公布）到今天后 42 天（待公布）。只记事实：日期、时段、一致预期、历史超预期幅度与实际结果，
// 每个数字带来源与日期；取不到的字段写 null，页面显示“缺失”，不推算、不补造。
//
// 来源（每个源独立、带超时；失败时沿用上次文件里该源的条目和原日期，见 carryForward）：
//   yahoo        美股（标普500 / 纳指100 / ADR）与港股：财报日、盘前/盘后、是否预估日期、EPS 与营收一致预期、
//                近几季 EPS 实际 vs 预期、季度营收。经 scripts/earnings-calendar-yf.py（yfinance）采集。
//   hkex         港交所披露易「董事会会议通告」综合表（英文版，只列今天及以后的会议日；业绩通常于会议当日或次日公布）。
//   cnAppoint    东方财富数据中心 RPT_PUBLIC_BS_APPOIN：沪深交易所定期报告预约披露时间（含变更与实际披露日）。
//   hkexResults  港交所披露易业绩公告（全年 / 中期 / 季度）的公告日，全市场一次查完。只进 officialReports。
//   secResults   美国证监会 8-K 第 2.02 项的提交日，只查别处不知道最近财报日的美股。只进 officialReports。
//   cnDisclosed  同 cnAppoint 的表，只取最近两个报告期的实际披露日。只进 officialReports。
//   cnForecast   东方财富 RPT_PUBLIC_OP_NEWPREDICT：业绩预告。
//   cnExpress    东方财富 RPT_FCI_PERFORMANCEE：业绩快报。
//   cnReport     东方财富 RPT_LICO_FN_CPD：已披露定期报告的每股收益、营收与同比。
//   cnConsensus  东方财富 RPT_WEB_RESPREDICT：机构盈利预测（只有年度 EPS；季报没有一致预期，页面写明）。
//
// 用法：node scripts/earnings-calendar.mjs [--today YYYY-MM-DD] [--yf-json 已有的 yfinance 输出] [--skip-yahoo]
//   --refresh-disclosed 只补「窗口外最近一次披露」（disclosed：持仓公司；officialReports：全部港股、A 股和缺日期的美股的官方披露日），其余内容原样保留。
//   EARNINGS_YF_CMD 可覆盖 yfinance 采集命令（默认 uv run --python 3.12 --with yfinance==1.8.0 python scripts/earnings-calendar-yf.py）。
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { join, resolve, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { writeJsonIfChanged } from './lib/json-io.mjs'
import { datasetPayload } from './lib/dataset-envelope.mjs'
import { envelopeFor } from './lib/dataset-specs.mjs'
import { fetchHkexResults } from './lib/hkex-results.mjs'
import { fetchJson, fetchText } from './lib/http.mjs'
import { fetchSecResults } from './lib/sec-results.mjs'
import { legacyUsCode, toYahooSymbol } from './lib/security-id.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const OUT_FILE = join(ROOT, 'public/data/earnings-calendar.json')
/** 外壳规则登记名（--out 写到别处时也按它加外壳） */
const DATASET = 'earnings-calendar.json'
/** 作者持仓名单：换仓只改这一份，下面的 disclosed 自动跟着变 */
const HOLDINGS_FILE = join(ROOT, 'src/features/investment-plan/ownerAllocation.json')
const TRACK_FILE = join(ROOT, 'public/data/earnings-track.json')
/** 美股代码 → 证监会公司编号（scripts/fetch-sec-tickers.mjs 手动更新） */
const SEC_TICKERS = join(ROOT, 'data-raw/sec-tickers/company-tickers-exchange.json')
const YF_SCRIPT = join(ROOT, 'scripts/earnings-calendar-yf.py')
const MARKETS = ['us', 'ndx', 'adr', 'hk', 'cn']
export const PAST_DAYS = 14
export const AHEAD_DAYS = 42
export const NOTICE_DAYS = 45
/** 公司库外的美股：Yahoo 日历里市值 ≥ 这个数（美元）的也收进来（标 inLibrary: false，没有站内研究） */
export const EXTRA_MIN_CAP = 50e9
/** 库外美股里最多这么多家（按市值从大到小）做逐只采集（一致预期营收、历史超预期、季度营收）；其余只有日历行的 EPS 预期 / 实际 */
export const EXTRA_DEEP_MAX = 120
const REQUEST_TIMEOUT_MS = 20_000
const YF_TIMEOUT_MS = 40 * 60_000
const THROTTLE_MS = 350
const UA = 'Mozilla/5.0 (compatible; personal-research-notebook)'

export const URLS = {
  yahoo: 'https://finance.yahoo.com/calendar/earnings',
  hkex: 'https://www3.hkexnews.hk/reports/bmn/ebmn.htm',
  hkexResults: 'https://www1.hkexnews.hk/search/titlesearch.xhtml',
  secResults: 'https://www.sec.gov/search-filings',
  eastmoney: 'https://datacenter-web.eastmoney.com/api/data/v1/get',
}
export const SOURCE_LABEL = {
  yahoo: 'Yahoo Finance（yfinance）',
  hkex: '港交所披露易·董事会会议通告',
  hkexResults: '港交所披露易·业绩公告',
  secResults: '美国证监会·业绩公告（8-K）',
  cnAppoint: '东方财富·定期报告预约披露',
  cnDisclosed: '东方财富·定期报告实际披露',
  cnForecast: '东方财富·业绩预告',
  cnExpress: '东方财富·业绩快报',
  cnReport: '东方财富·业绩报表',
  cnConsensus: '东方财富·机构盈利预测',
}

// ───────── 小工具 ─────────
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 86_400_000
export const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10)
const dayDiff = (a, b) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY_MS)
const isNum = v => typeof v === 'number' && Number.isFinite(v)
const num = v => (v === null || v === undefined || v === '' ? null : isNum(Number(v)) ? Number(v) : null)
const round = (v, d) => (isNum(v) ? Number(v.toFixed(d)) : null)
const eps = v => round(v, 4)
const pct = v => round(v, 2)
const errText = e => (e instanceof Error ? e.message : String(e)).slice(0, 200)
const sleep = ms => new Promise(r => setTimeout(r, ms))
const day10 = s => (typeof s === 'string' && DAY_RE.test(s.slice(0, 10)) ? s.slice(0, 10) : null)
/** 某时刻在某时区的日期与分钟数 */
export function zoned(isoOrSeconds, timeZone) {
  const t = typeof isoOrSeconds === 'number' ? isoOrSeconds * 1000 : Date.parse(isoOrSeconds)
  if (!Number.isFinite(t)) return null
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(t)).map(p => [p.type, p.value]))
  return { day: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) }
}
export const beijingToday = (now = new Date()) => zoned(now.toISOString(), 'Asia/Shanghai').day

/** 公司库代码 → Yahoo 代码：BRK.B → BRK-B；港股 00700 → 0700.HK */
export function yahooSymbol(market, code) {
  if (market === 'cn') return null
  return toYahooSymbol({ market, code })
}

// ───────── Yahoo（yfinance 输出）规范化 ─────────
/** Yahoo 财报事件名 "Q3 2027 Earnings Announcement" → FY2027Q3（Yahoo 用公司财年） */
export function periodFromEvent(event) {
  const m = /\bQ([1-4])\s+(\d{4})\b/.exec(String(event ?? ''))
  return m ? `FY${m[2]}Q${m[1]}` : null
}

/** 美股时段：只认 Yahoo Timing 的 BMO / AMC；TAS / TNS（时间未提供）记为未知，不按默认时间推断 */
export function usTime(timing) {
  if (timing === 'BMO') return 'bmo'
  if (timing === 'AMC') return 'amc'
  return 'unknown'
}

/** 港股时段：只在日期已确认时按香港时间推（<9:30 盘前，≥16:00 盘后，12:00–13:00 午间休市） */
export function hkTime(seconds, confirmed) {
  if (!confirmed || !isNum(seconds)) return 'unknown'
  const z = zoned(seconds, 'Asia/Hong_Kong')
  if (!z) return 'unknown'
  if (z.minutes < 9 * 60 + 30) return 'bmo'
  if (z.minutes >= 16 * 60) return 'amc'
  if (z.minutes >= 12 * 60 && z.minutes < 13 * 60) return 'midday'
  return 'unknown'
}

const historyRows = rows => (Array.isArray(rows) ? rows : [])
  .map(r => ({ date: day10(r?.date), epsActual: eps(num(r?.epsActual)), epsEstimate: eps(num(r?.epsEstimate)), surprisePct: pct(num(r?.surprisePct)) }))
  .filter(r => r.date)

/** 某次财报之前最近 4 季已公布的 EPS 实际 vs 预期（新→旧） */
export function surpriseHistory(rows, beforeDay, n = 4) {
  return historyRows(rows).filter(r => r.date < addDays(beforeDay, -3) && r.epsActual !== null).sort((a, b) => b.date.localeCompare(a.date)).slice(0, n)
}

/** 公布日 ±3 天内的那一行（Yahoo 历史日期偶有一天偏差） */
export function historyAt(rows, day) {
  return historyRows(rows).find(r => Math.abs(dayDiff(r.date, day)) <= 3) ?? null
}

/**
 * 上次有、这次 Yahoo 财报日历里没有的美股条目，逐只数据能否证明那天仍是财报日：
 * 历史记录（get_earnings_dates）或 calendarEvents 的财报日在 ±3 天内。Yahoo 日历常在公布当天把刚公布的公司漏掉
 * （2026-12-03 TD、CM 盘前公布后从日历消失），没有证据（例如改期）就不保留。
 */
export function stillReportingOn(t, day) {
  if (!t || t.errors?.length && !t.history && !t.calendar) return false
  if (historyRows(t.history).some(r => Math.abs(dayDiff(r.date, day)) <= 3)) return true
  return (t.calendar?.earningsDates ?? []).some(d => day10(d) && Math.abs(dayDiff(day10(d), day)) <= 3)
}

/** 季度营收：报告日前 120 天内结束的最近一季，以及约一年前同季（±20 天）→ 实际营收与同比 */
export function revenueAt(quarters, reportDay) {
  const qs = (Array.isArray(quarters) ? quarters : []).map(q => ({ end: day10(q?.periodEnd), value: num(q?.value) })).filter(q => q.end && q.value !== null)
  const cur = qs.filter(q => q.end < reportDay && dayDiff(reportDay, q.end) <= 120).sort((a, b) => b.end.localeCompare(a.end))[0]
  if (!cur) return null
  const prev = qs.find(q => Math.abs(dayDiff(cur.end, q.end) - 365) <= 20)
  return { periodEnd: cur.end, revenue: Math.round(cur.value), revenueYoY: prev && prev.value > 0 ? pct((cur.value / prev.value - 1) * 100) : null }
}

const ccy = v => (typeof v === 'string' && v ? v : null)

/**
 * 营收是否足以当作「本次财报」对应期：periodEnd 须晚于上一季已披露日。
 * 否则只是 Yahoo 仍挂着的上季营收（NVDA 2026-11-17 仍见 07-31）。
 */
export function isReportRevenue(rev, reportDay, hist) {
  if (!rev?.periodEnd) return false
  const prev = historyRows(hist)
    .filter(r => r.epsActual !== null && r.date < addDays(reportDay, -3))
    .sort((a, b) => b.date.localeCompare(a.date))[0]
  if (prev && rev.periodEnd <= prev.date) return false
  return true
}

/** EPS / 营收估计两侧币种都有且冲突，或实际营收与 EPS 估计币种冲突 → 不可混用 */
export function yahooRevenueCurrencyOk(t) {
  const currencies = [t?.eps0q?.currency, t?.rev0q?.currency, t?.info?.financialCurrency].map(ccy).filter(Boolean)
  return new Set(currencies).size === 1
}

/**
 * Yahoo 0q 一致预期。两侧都有数值时：币种冲突或仅一侧有币种 → 丢掉营收，避免把不同口径/币种拼进同一对象。
 */
export function consensusOf(t, asOf) {
  const e = t?.eps0q, r = t?.rev0q
  const epsAvg = eps(num(e?.avg))
  let rev = num(r?.avg)
  if (epsAvg === null && rev === null) return null
  const ec = ccy(e?.currency), rc = ccy(r?.currency)
  const currency = epsAvg !== null ? ec : rc
  if (epsAvg !== null && ec !== rc) rev = null
  return {
    eps: epsAvg, revenue: rev === null ? null : Math.round(rev),
    analysts: num(e?.analysts), revenueAnalysts: rev === null ? null : num(r?.analysts),
    currency, asOf, source: 'yahoo',
  }
}
const lastYearOf = t => {
  const e = eps(num(t?.eps0q?.yearAgo)), r = num(t?.rev0q?.yearAgo)
  return e === null && r === null ? null : { eps: e, revenue: r === null ? null : Math.round(r) }
}

/**
 * Yahoo 一家公司的一次财报 → 条目里 Yahoo 负责的字段。
 * @param t      yfinance 单只股票的输出（info / eps0q / rev0q / history / quarterlyRevenue）
 * @param date   这次财报的日期（交易所当地日期）
 * @param today  北京日期
 */
export function yahooFields(t, { date, today, asOf, calendarRow }) {
  const reported = date <= today
  const hist = t?.history
  const out = { history: surpriseHistory(hist, date) }
  if (!reported) {
    // 0q 是 Yahoo 的“当前季度”：只有当它对应这次财报（Yahoo 下一个财报日与条目日期相差 ≤3 天）才算这次的一致预期
    const next = historyRows(hist).filter(r => r.epsActual === null && r.date >= addDays(today, -3)).sort((a, b) => a.date.localeCompare(b.date))[0]?.date
      ?? (isNum(t?.info?.earningsTimestamp) ? zoned(t.info.earningsTimestamp, 'UTC').day : null)
    if (!next || Math.abs(dayDiff(next, date)) <= 3) {
      out.consensus = consensusOf(t, asOf)
      out.lastYear = lastYearOf(t)
    }
    if (!out.consensus && calendarRow && isNum(calendarRow.epsEstimate)) out.consensus = { eps: eps(calendarRow.epsEstimate), revenue: null, analysts: null, revenueAnalysts: null, currency: null, asOf, source: 'yahoo' }
    return out
  }
  const at = historyAt(hist, date)
  const epsActual = at?.epsActual ?? eps(num(calendarRow?.epsActual))
  // 仅有「不足以确认当季」的营收（常见：仍挂上一季 periodEnd）不能单独标成已公布
  if (epsActual === null) return out
  const rawRev = revenueAt(t?.quarterlyRevenue, addDays(date, 1))
  const rev = rawRev && isReportRevenue(rawRev, date, hist) && yahooRevenueCurrencyOk(t) ? rawRev : null
  out.result = {
    epsActual, epsEstimate: at?.epsEstimate ?? eps(num(calendarRow?.epsEstimate)),
    surprisePct: at?.surprisePct ?? pct(num(calendarRow?.surprisePct)),
    revenueActual: rev?.revenue ?? null, revenueYoY: rev?.revenueYoY ?? null, revenuePeriodEnd: rev?.periodEnd ?? null,
    currency: ccy(t?.eps0q?.currency) || ccy(t?.info?.financialCurrency) || null, asOf, source: 'yahoo',
  }
  return out
}

/** Yahoo 财报日历行 → 美股条目的日期部分 */
export function usDateFromRow(row) {
  const z = row?.start ? zoned(row.start, 'America/New_York') : null
  if (!z) return null
  return { date: z.day, time: usTime(row.timing), period: periodFromEvent(row.event) }
}

/**
 * 公司库外的美股日历行 → 条目用的公司（market 'us'，代码按公司库写法 BF-B → BF.B）。
 * 与库内公司重名（同一 Yahoo 代码）、代码不合法，或是场外（OTC）外国股代码时返回 null：
 * 5 个字母以 F（外国普通股）/ Y（ADR）结尾的是场外惯例写法（XIACY 小米、NTIOF 加拿大国民银行），
 * 本公司多已在港股 / 其他市场收录，留着会重复。
 */
export function extraCompany(row, bySymbol) {
  const sym = String(row?.symbol ?? '')
  if (!/^[A-Z][A-Z0-9]{0,6}(?:-[A-Z0-9]{1,3})?$/.test(sym) || /^[A-Z]{4}[FY]$/.test(sym) || bySymbol?.has(sym)) return null
  return { market: 'us', code: legacyUsCode(sym), name: row.company || sym, extra: true }
}

/** isEarningsDateEstimate：false → 已确认；true → 预估；缺失 → 未知 */
export const confirmedOf = info => (info?.isEarningsDateEstimate === false ? true : info?.isEarningsDateEstimate === true ? false : null)

// ───────── 港交所董事会会议通告 ─────────
const HK_PURPOSE = [
  [/SPECIAL DIV|^DIVIDEND$/i, null],
  [/3RD QUARTER|THIRD QUARTER/i, '第三季度业绩'],
  [/1ST QUARTER|FIRST QUARTER/i, '第一季度业绩'],
  [/QUARTER/i, '季度业绩'],
  [/^INT|INTERIM/i, '中期业绩'],
  [/FIN|FINAL|ANNUAL/i, '全年业绩'],
  [/RES/i, '业绩'],
]
/** "6-MTH-ENDED30/09/26" → { months: 6, periodEnd: '2026-09-30' } */
export function parseHkPeriod(text) {
  const s = String(text ?? '').toUpperCase()
  const end = /ENDED\s*(\d{2})\/(\d{2})\/(\d{2,4})/.exec(s)
  const months = /(\d{1,2})-MTH/.exec(s)
  const year = end ? (end[3].length === 2 ? `20${end[3]}` : end[3]) : null
  return { months: months ? Number(months[1]) : /YR|YEAR/.test(s) ? 12 : null, periodEnd: end ? `${year}-${end[2]}-${end[1]}` : null }
}
export function hkPeriodLabel(purpose, periodText) {
  const { months, periodEnd } = parseHkPeriod(periodText)
  let label = HK_PURPOSE.find(([re]) => re.test(String(purpose ?? '')))?.[1]
  if (label === null) return null // 只是派息会议，不是业绩
  if (label === undefined) return null
  if (label === '业绩' || label === '季度业绩') label = months === 6 ? '中期业绩' : months === 12 ? '全年业绩' : months === 9 ? '前三季度业绩' : months === 3 ? '季度业绩' : label
  return { label, periodEnd, months }
}

/** 披露易董事会会议通告 HTML → [{ date, code(5 位), shortName, purpose, period }] */
export function parseHkexBoardMeetings(html) {
  const out = []
  for (const row of String(html ?? '').matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells = [...row[1].matchAll(/<td[^>]*>([\s\S]*?)(?=<td|$)/gi)].map(c => c[1].replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').trim())
    if (cells.length < 6) continue
    const d = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(cells[0])
    const code = cells[3].replace(/\s+/g, '')
    if (!d || !/^\d{1,5}$/.test(code)) continue
    out.push({ date: `${d[3]}-${d[2]}-${d[1]}`, code: code.padStart(5, '0'), shortName: cells[2], purpose: cells[4], period: cells[5] })
  }
  return out
}

// ───────── 沪深定期报告 ─────────
/** 沪深定期报告的法定披露窗口：一季报 4 月、半年报 7–8 月、三季报 10 月、年报次年 1–4 月 */
export function cnPeriods(year) {
  return [
    { reportDate: `${year - 1}-12-31`, period: `FY${year - 1}`, label: `${year - 1} 年年报`, start: `${year}-01-01`, end: `${year}-04-30` },
    { reportDate: `${year}-03-31`, period: `FY${year}Q1`, label: `${year} 年一季报`, start: `${year}-04-01`, end: `${year}-04-30` },
    { reportDate: `${year}-06-30`, period: `FY${year}H1`, label: `${year} 年半年报`, start: `${year}-07-01`, end: `${year}-08-31` },
    { reportDate: `${year}-09-30`, period: `FY${year}Q3`, label: `${year} 年三季报`, start: `${year}-10-01`, end: `${year}-10-31` },
  ]
}
/** 与 [start, end] 有交集的报告期 */
export const cnPeriodsForWindow = (start, end) => [Number(start.slice(0, 4)), Number(end.slice(0, 4))]
  .filter((y, i, a) => a.indexOf(y) === i).flatMap(cnPeriods).filter(p => p.start <= end && p.end >= start)
/** 今天之后（或正在进行）的下一个披露窗口 */
export const nextCnWindow = today => [Number(today.slice(0, 4)), Number(today.slice(0, 4)) + 1].flatMap(cnPeriods).find(p => p.end >= today)
const periodOfReportDate = rd => cnPeriods(Number(rd.slice(0, 4)) + (rd.endsWith('12-31') ? 1 : 0)).find(p => p.reportDate === rd) ?? null

/** 预约披露一行 → 日期：已披露用实际日；否则用最新预约（变更日优先） */
export function cnAppointDate(r) {
  const actual = day10(r?.ACTUAL_PUBLISH_DATE)
  const changes = [r?.FIRST_CHANGE_DATE, r?.SECOND_CHANGE_DATE, r?.THIRD_CHANGE_DATE].map(day10).filter(Boolean)
  const scheduled = changes.at(-1) ?? day10(r?.APPOINT_PUBLISH_DATE) ?? day10(r?.FIRST_APPOINT_DATE)
  return { date: actual ?? scheduled, actual, firstAppoint: day10(r?.FIRST_APPOINT_DATE), changes: changes.length }
}

const PREDICT_PRIORITY = ['004', '005', '002', '003', '006'] // 归母净利润 > 扣非 > 净利润 > EPS > 营收
/** 业绩预告：同一公司同一报告期只留一行（按指标优先级） */
export function pickForecasts(rows) {
  const best = new Map()
  for (const r of rows ?? []) {
    const key = `${r.SECURITY_CODE}|${day10(r.REPORT_DATE)}`
    const rank = PREDICT_PRIORITY.indexOf(String(r.PREDICT_FINANCE_CODE))
    const old = best.get(key)
    const oldRank = old ? PREDICT_PRIORITY.indexOf(String(old.PREDICT_FINANCE_CODE)) : 99
    const r1 = rank < 0 ? 98 : rank
    if (!old || r1 < oldRank || (r1 === oldRank && String(r.NOTICE_DATE) > String(old.NOTICE_DATE))) best.set(key, r)
  }
  return [...best.values()]
}
const periodFromReportDate = rd => {
  const p = rd ? periodOfReportDate(rd) : null
  return p?.period ?? (rd ? `报告期 ${rd}` : null)
}
export function forecastNotice(r) {
  const rd = day10(r.REPORT_DATE)
  return {
    kind: 'forecast', noticeDate: day10(r.NOTICE_DATE), period: periodFromReportDate(rd), reportDate: rd,
    metric: r.PREDICT_FINANCE ?? null, type: r.PREDICT_TYPE ?? null,
    lower: num(r.PREDICT_AMT_LOWER), upper: num(r.PREDICT_AMT_UPPER), changeLower: pct(num(r.ADD_AMP_LOWER)), changeUpper: pct(num(r.ADD_AMP_UPPER)),
    lastYear: num(r.PREYEAR_SAME_PERIOD), content: String(r.PREDICT_CONTENT ?? '').slice(0, 160) || null, source: 'cnForecast',
  }
}
export function expressNotice(r) {
  const rd = day10(r.REPORT_DATE)
  return {
    kind: 'express', noticeDate: day10(r.NOTICE_DATE), period: periodFromReportDate(rd), reportDate: rd,
    eps: eps(num(r.BASIC_EPS)), revenue: num(r.TOTAL_OPERATE_INCOME), revenueYoY: pct(num(r.YSTZ)),
    netProfit: num(r.PARENT_NETPROFIT), netProfitYoY: pct(num(r.JLRTBZCL)), source: 'cnExpress',
  }
}
/** 业绩报表一行 → 已公布结果（A 股季报没有一致预期，超预期幅度为 null） */
export const cnReportResult = (r, asOf) => r ? {
  epsActual: eps(num(r.BASIC_EPS)), epsEstimate: null, surprisePct: null,
  revenueActual: num(r.TOTAL_OPERATE_INCOME), revenueYoY: pct(num(r.YSTZ)), netProfitYoY: pct(num(r.SJLTZ)),
  revenuePeriodEnd: day10(r.REPORTDATE), currency: 'CNY', asOf, source: 'cnReport',
} : null
/** 机构盈利预测（年度 EPS）：只在年报条目上用；YEARn 与财年一致且标记为 E（预测） */
export function cnConsensus(r, fiscalYear, asOf) {
  if (!r) return null
  for (let i = 1; i <= 4; i++) {
    if (Number(r[`YEAR${i}`]) === fiscalYear && r[`YEAR_MARK${i}`] === 'E' && isNum(num(r[`EPS${i}`]))) {
      return { eps: eps(num(r[`EPS${i}`])), revenue: null, analysts: num(r.RATING_ORG_NUM), revenueAnalysts: null, currency: 'CNY', asOf, source: 'cnConsensus', note: '机构年度 EPS 预测均值；analysts 为给出评级的机构数' }
    }
  }
  return null
}

// ───────── 站内研究摘要（这次要验证什么）─────────
const VERIFY_RE = /财报|业绩|季报|年报|中报|半年报|Q[1-4]|指引|三季|一季|订单|毛利率|营收|收入|利润|EPS|FCF|现金流/i
const ACTION_RE = /下单|买入|加仓|建仓|减仓|止盈|卖出|仓位|介入|分批/
const TEMPLATE_RE = /^评分\s*=|^\[?MISSING/
const SCEN_RE = /Bear \/ Base \/ Bull/
const nums = t => (String(t ?? '').match(/[\d,]+(?:\.\d+)?/g) || []).map(x => Number(x.replace(/,/g, ''))).filter(n => Number.isFinite(n))
const clip = (s, n = 120) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t }

/**
 * 公司研究页 → 页面要用的最小研究摘要；与 CompanyDetail 同一组字段：
 * rating、林奇分类（lynch.json 的 t / r）、三情景（scenarios 或指标「Bear / Base / Bull」）+ 价格锚点（marketRefresh 或指标「价格锚点/收盘价」）、
 * 后续验证（next + calendar，优先与财报相关的条目）与风险首条。
 */
export function researchSummary(c, lynch) {
  if (!c) return null
  const metrics = (c.metrics ?? []).filter(([l]) => !String(l).startsWith('上轮'))
  const metric = re => metrics.find(([l]) => re.test(l))?.[1]
  const priceText = metric(/价格锚点|收盘价|现价/)
  const refresh = c.marketRefresh && c.marketRefresh.tradability !== 'unverified' && isNum(c.marketRefresh.price) ? c.marketRefresh : null
  const price = refresh ? refresh.price : priceText ? nums(priceText)[0] ?? null : null
  const priceDate = refresh?.priceDate ?? (String(priceText ?? '').match(/20\d{2}-\d{2}-\d{2}/)?.[0] ?? null)
  let band = null
  const named = n => c.scenarios?.find(s => n.test(s.name))?.price
  // 情景价是结构化对象（src/data/scenarioPrice.ts：status ok 才有数，区间取下限）；旧版字符串取第一个数字
  const scenNum = p => (p && typeof p === 'object' ? (p.status === 'ok' && isNum(p.value) ? p.value : undefined) : p ? nums(p)[0] : undefined)
  const fromScen = [named(/悲观|熊|Bear/i), named(/基准|中性|Base/i), named(/乐观|牛|Bull/i)].map(scenNum)
  const scenText = metric(SCEN_RE)
  const fromMetric = scenText && !/市值/.test(scenText) ? nums(scenText) : []
  const triple = fromScen.every(isNum) ? fromScen : fromMetric.length === 3 ? fromMetric : null
  if (triple && triple[0] <= triple[1] && triple[1] <= triple[2]) band = { bear: triple[0], base: triple[1], bull: triple[2], price: isNum(price) ? price : null, priceDate, currency: refresh?.currency ?? null }
  // 只留“要验证的事实”：去掉操作口令（买入 / 加仓 / 下单…）与评分口径说明；有财报相关条目时只列这些
  const pool = [...(c.calendar ?? []), ...(c.next ?? [])].map(t => clip(t)).filter(t => t && !ACTION_RE.test(t) && !TEMPLATE_RE.test(t))
  const related = pool.filter(t => VERIFY_RE.test(t))
  const verify = (related.length ? related : pool).filter((t, i, a) => a.indexOf(t) === i).slice(0, related.length ? 3 : 2)
  const ly = lynch ?? null
  const asOf = String(c.asOf ?? '').match(/20\d{2}-\d{2}-\d{2}/)?.[0] ?? null
  return {
    rating: c.rating || null,
    lynch: ly?.t ?? null, lynchAttention: ly?.r ?? null,
    scenarios: band, verify, risk: c.risk?.[0] ? clip(c.risk[0]) : null,
    auto: !!c.auto, asOf,
  }
}

// ───────── 条目组装 ─────────
const keyOf = (market, code) => `${market}:${code}`

/** 窗口内 + 稳定排序（日期 → 市场 → 代码） */
export function sortItems(items) {
  const order = { us: 0, ndx: 1, adr: 2, hk: 3, cn: 4 }
  return [...items].sort((a, b) => a.date.localeCompare(b.date) || order[a.market] - order[b.market] || a.code.localeCompare(b.code))
}

/**
 * 某个源这次失败：沿用上一份文件里来自该源、仍在窗口内的条目（原样保留，带原来的 asOf），并去掉与新条目重复的。
 * @returns 合并后的条目
 */
export function carryForward(items, prevItems, failedSources, window) {
  const have = new Set(items.map(i => keyOf(i.market, i.code) + '|' + i.date))
  const haveKey = new Set(items.map(i => keyOf(i.market, i.code)))
  const kept = (prevItems ?? []).filter(p => failedSources.has(p.dateSource) && p.date >= window.start && p.date <= window.end && !have.has(keyOf(p.market, p.code) + '|' + p.date) && !haveKey.has(keyOf(p.market, p.code)))
  return [...items, ...kept.map(p => ({ ...p, carried: true }))]
}

/** Yahoo 这次没取到某家的估算/历史：沿用上次同一条目（同一公司、同一日期）的这些字段 */
export function fillFromPrevious(item, prev) {
  if (!prev || prev.date !== item.date) return item
  const out = { ...item }
  for (const k of ['consensus', 'lastYear', 'history', 'result']) {
    const empty = out[k] == null || (Array.isArray(out[k]) && out[k].length === 0)
    if (empty && prev[k] != null && !(Array.isArray(prev[k]) && prev[k].length === 0)) out[k] = prev[k]
  }
  return out
}

// ───────── 持仓公司：窗口外最近一次披露 ─────────
/** 同一发行人的另一类股份：财报是同一份，研究页各有一张 */
const SAME_ISSUER = { GOOG: ['GOOGL'], GOOGL: ['GOOG'] }
const US_MARKETS = ['us', 'ndx', 'adr']

/** 持仓分组（ownerAllocation.groups）→ 公司库里的美股公司；白银等没有财报的品种不在公司库，自然跳过 */
export function followedCompanies(library, groups) {
  const codes = (groups ?? []).flatMap(g => g.members ?? []).filter(m => m.kind == null).flatMap(m => [m.code, ...(SAME_ISSUER[m.code] ?? [])])
  return [...new Set(codes)].map(code => US_MARKETS.map(m => library.get(keyOf(m, code))).find(Boolean)).filter(Boolean)
}

/** 同一只美股可能记在 us / ndx / adr 任一名单（指数调整后会换），按代码认 */
const idOf = (market, code) => keyOf(US_MARKETS.includes(market) ? 'us' : market, code)
/** 日历（含历史）和财报追踪里已经知道的最近披露日 */
function knownReportDays(items, trackEvents) {
  const known = new Map()
  const note = (market, code, day) => { const k = idOf(market, code); if (day && !(known.get(k) >= day)) known.set(k, day) }
  for (const i of items ?? []) {
    if (i.result) note(i.market, i.code, i.date)
    for (const h of i.history ?? []) if (h.epsActual !== null) note(i.market, i.code, h.date)
  }
  for (const e of trackEvents ?? []) if (e.result) note(e.market, e.code, e.date)
  return known
}

/**
 * 日历只收今天前 14 天到后 42 天。披露早于窗口、下次又还远的公司（或披露后才入库的公司）在 items 和财报追踪里都没有记录，
 * 页面就不知道最近财报是哪天。这里给持仓公司补一条「最近一次已披露」，取 Yahoo 历史里有实际 EPS 的最近一天。
 * 单独成段，不进 items，也不进财报追踪：它不是事前存档，不能当作新披露或用来比较预期。
 * 只存日期，不存每股收益：Yahoo 历史的口径会混（同一份财报，GOOG 与 GOOGL 给出不同的数）。
 * items（含其历史）或财报追踪已有同样新的披露时不重复；Yahoo 这次没取到时沿用上次，日期不倒退。
 */
export function disclosedRecords({ followed, items, previous, tickers, trackEvents, today, asOf }) {
  const known = knownReportDays(items, trackEvents)
  const before = new Map((previous ?? []).map(p => [idOf(p.market, p.code), p]))
  const out = []
  for (const c of followed) {
    const k = idOf(c.market, c.code)
    const row = historyRows(tickers?.[yahooSymbol(c.market, c.code)]?.history)
      .filter(r => r.epsActual !== null && r.date <= today).sort((a, b) => b.date.localeCompare(a.date))[0]
    const old = before.get(k)
    const rec = row && !(old && old.date > row.date) ? { market: c.market, code: c.code, name: c.name, date: row.date, asOf, source: 'yahoo' } : old && { ...old, market: c.market, name: c.name }
    if (!rec) { console.warn(`[earnings] 持仓公司 ${k} 没有取到最近披露日`); continue }
    // Yahoo 日期偶有一天偏差，相差 3 天内算同一次
    if (known.has(k) && known.get(k) >= addDays(rec.date, -3)) continue
    out.push(rec)
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.market.localeCompare(b.market) || a.code.localeCompare(b.code))
}

/**
 * 港股、A 股全部入库公司「最近一次业绩公布日」（officialReports.{hk,cn} = { 代码: 日期 }；us 只补别处不知道的）：官方公告日，只存日期。
 * 日历的 items 只管前后几周，这里管「研究是不是写在最近一次财报之前」。日期不倒退；这次没查到的沿用上次。
 * @param {{ code: string, date: string }[]} rows
 */
export function latestReportDays({ codes, rows, previous, today }) {
  const latest = new Map(Object.entries(previous ?? {}))
  for (const r of rows) if (r.date <= today && !(latest.get(r.code) >= r.date)) latest.set(r.code, r.date)
  return Object.fromEntries([...codes].sort().filter(c => latest.has(c)).map(c => [c, latest.get(c)]))
}

/** 今天以前最近两个法定报告期：年报与一季报可能同时在披露，两期都查 */
export function cnDisclosedPeriods(today) {
  const out = []
  for (let y = Number(today.slice(0, 4)); out.length < 2; y--) for (const md of ['12-31', '09-30', '06-30', '03-31']) {
    const end = `${y}-${md}`
    if (end < today && out.length < 2) out.push(end)
  }
  return out
}

/** 这两张表只在这里用，偶尔慢：超时放宽，失败重试两次 */
const patientText = (url, { headers = {} } = {}) => fetchText(url, { headers: { 'User-Agent': UA, ...headers }, timeoutMs: 45_000 })

async function fetchOfficialReports({ library, items, trackEvents, previous, today, ok, fail }) {
  const codes = market => [...library.values()].filter(c => c.market === market).map(c => c.code)
  const out = { hk: previous?.hk ?? {}, cn: previous?.cn ?? {}, us: previous?.us ?? {} }
  try {
    // 美股大多已有日期；只补别处不知道、或知道的那次已过一季的
    const known = knownReportDays(items, trackEvents), { tickers } = JSON.parse(await readFile(SEC_TICKERS, 'utf8'))
    const missing = [...new Set(US_MARKETS.flatMap(codes))].filter(code => !(known.get(idOf('us', code)) >= addDays(today, -100)) && tickers[code])
    const { rows, failed } = await fetchSecResults({ companies: missing.map(code => ({ code, cik: tickers[code].cik })), today, fetchJson, sleep })
    out.us = latestReportDays({ codes: missing, rows, previous: out.us, today })
    ok('secResults', { rows: rows.length, ...(failed ? { failed } : {}) })
  } catch (e) { fail('secResults', e) }
  try {
    // 第一次把过去七个月补齐（港股最少半年一报），以后只看最近五周
    const rows = await fetchHkexResults({ from: addDays(today, previous?.hk ? -35 : -210), to: today, fetchText: patientText })
    out.hk = latestReportDays({ codes: codes('hk'), rows, previous: out.hk, today })
    ok('hkexResults', { rows: rows.length })
  } catch (e) { fail('hkexResults', e) }
  try {
    const rows = []
    for (const end of cnDisclosedPeriods(today)) {
      const page = await eastmoneyByCodes({ reportName: 'RPT_PUBLIC_BS_APPOIN', columns: 'SECURITY_CODE,ACTUAL_PUBLISH_DATE', filter: `(REPORT_DATE='${end}')`, fetchText: patientText }, codes('cn'))
      rows.push(...page.map(r => ({ code: String(r.SECURITY_CODE), date: cnAppointDate(r).actual })).filter(r => r.date))
    }
    if (!rows.length) throw new Error('A 股实际披露日为空')
    out.cn = latestReportDays({ codes: codes('cn'), rows, previous: out.cn, today })
    ok('cnDisclosed', { rows: rows.length })
  } catch (e) { fail('cnDisclosed', e) }
  return out
}
const readTrackEvents = async () => { try { return JSON.parse(await readFile(TRACK_FILE, 'utf8')).events ?? [] } catch { return [] } }

// ───────── 网络 ─────────
async function getText(url, { headers = {} } = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, ...headers }, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url.slice(0, 80)}`)
  return res.text()
}

/** 东方财富数据中心分页拉取（每页 500 行，最多 maxPages 页，页间节流） */
export async function eastmoneyAll({ reportName, filter, sortColumns, sortTypes = -1, columns = 'ALL', maxPages = 30, fetchText = getText }) {
  const rows = []
  for (let page = 1; page <= maxPages; page++) {
    const q = new URLSearchParams({ reportName, columns, pageSize: '500', pageNumber: String(page), source: 'WEB', client: 'WEB' })
    if (filter) q.set('filter', filter)
    if (sortColumns) { q.set('sortColumns', sortColumns); q.set('sortTypes', String(sortTypes)) }
    const body = JSON.parse(await fetchText(`${URLS.eastmoney}?${q}`, { headers: { Referer: 'https://data.eastmoney.com/' } }))
    if (body?.code === 9201) break // 返回数据为空
    if (!body?.success) throw new Error(`东方财富 ${reportName}：${body?.message ?? '无 success'}`)
    rows.push(...(body.result?.data ?? []))
    if (page >= (body.result?.pages ?? 1)) break
    await sleep(THROTTLE_MS)
  }
  return rows
}
const inList = codes => `(SECURITY_CODE in (${codes.map(c => `"${c}"`).join(',')}))`
async function eastmoneyByCodes(opts, codes) {
  const out = []
  for (let i = 0; i < codes.length; i += 80) {
    out.push(...await eastmoneyAll({ ...opts, filter: `${opts.filter ?? ''}${inList(codes.slice(i, i + 80))}` }))
    await sleep(THROTTLE_MS)
  }
  return out
}

function runYahoo(request) {
  return new Promise((resolvePromise, reject) => {
    const cmd = (process.env.EARNINGS_YF_CMD || `uv run --python 3.12 --with yfinance==1.8.0 python ${YF_SCRIPT}`).split(/\s+/)
    mkdtemp(join(tmpdir(), 'earnings-yf-')).then(async dir => {
      const file = join(dir, 'request.json')
      await writeFile(file, JSON.stringify(request))
      const child = spawn(cmd[0], [...cmd.slice(1), file], { stdio: ['ignore', 'pipe', 'pipe'] })
      let out = '', errTail = ''
      const timer = setTimeout(() => child.kill('SIGKILL'), YF_TIMEOUT_MS)
      child.stdout.on('data', d => { out += d })
      child.stderr.on('data', d => { errTail = (errTail + d).slice(-2000) })
      child.on('error', e => { clearTimeout(timer); rm(dir, { recursive: true, force: true }); reject(e) })
      child.on('close', code => {
        clearTimeout(timer)
        rm(dir, { recursive: true, force: true })
        if (code !== 0) return reject(new Error(`yfinance 采集退出码 ${code}：${errTail.split('\n').filter(Boolean).at(-1) ?? ''}`))
        try { resolvePromise(JSON.parse(out)) } catch (e) { reject(new Error(`yfinance 输出不是 JSON：${errText(e)}`)) }
      })
    }, reject)
  })
}

// ───────── 公司库（与 UI 同一合并口径）─────────
async function loadLibrary() {
  const { build } = await import('esbuild')
  const entry = `
    import { resolveMarket } from './companyCore'
    export async function collect(markets, readJson) {
      const out = []
      for (const m of markets) { const r = await resolveMarket(m); for (const c of r.merge(readJson(m))) out.push(c) }
      return out
    }`
  const res = await build({
    stdin: { contents: entry, resolveDir: join(ROOT, 'src/data'), loader: 'ts' },
    bundle: true, platform: 'node', format: 'esm', write: false, logLevel: 'silent',
    define: { 'import.meta.env': '{"BASE_URL":"/"}' },
  })
  const dir = await mkdtemp(join(tmpdir(), 'earnings-lib-'))
  try {
    const file = join(dir, 'bundle.mjs')
    await writeFile(file, res.outputFiles[0].text)
    const { collect } = await import(pathToFileURL(file).href)
    const jsonOf = {}
    for (const m of MARKETS) { try { jsonOf[m] = datasetPayload(JSON.parse(await readFile(join(ROOT, 'public/data', `${m}.json`), 'utf8'))) } catch { jsonOf[m] = [] } }
    const list = await collect(MARKETS, m => jsonOf[m])
    const map = new Map()
    for (const c of list) if (c?.code && MARKETS.includes(c.market) && !map.has(keyOf(c.market, c.code))) map.set(keyOf(c.market, c.code), c)
    let lynch = {}
    try { lynch = datasetPayload(JSON.parse(await readFile(join(ROOT, 'public/data/lynch.json'), 'utf8'))) } catch { /* 没有林奇数据就不写 */ }
    return { map, lynch }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
const lynchOf = (lynch, c) => (c.market === 'ndx' ? lynch[`ndx:${c.code}`] ?? lynch[`us:${c.code}`] ?? lynch[`adr:${c.code}`] : lynch[keyOf(c.market, c.code)])

// ───────── 主流程 ─────────
function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--today') out.today = argv[++i]
    else if (argv[i] === '--yf-json') out.yfJson = argv[++i]
    else if (argv[i] === '--skip-yahoo') out.skipYahoo = true
    else if (argv[i] === '--out') out.out = argv[++i]
    else if (argv[i] === '--refresh-research') out.refreshResearch = true
    else if (argv[i] === '--refresh-disclosed') out.refreshDisclosed = true
  }
  return out
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv)
  const today = args.today && DAY_RE.test(args.today) ? args.today : beijingToday()
  const window = { start: addDays(today, -PAST_DAYS), end: addDays(today, AHEAD_DAYS) }
  const outFile = args.out ? resolve(args.out) : OUT_FILE
  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
  let prev = null
  try { prev = JSON.parse(await readFile(outFile, 'utf8')) } catch { /* 首次生成 */ }
  const prevItems = Array.isArray(prev?.items) ? prev.items : []
  const prevByKey = new Map(prevItems.map(p => [keyOf(p.market, p.code), p]))
  const sources = {}
  const ok = (id, extra = {}) => { sources[id] = { ok: true, fetchedAt: nowIso, error: null, ...extra } }
  const fail = (id, e) => {
    sources[id] = { ok: false, fetchedAt: prev?.sources?.[id]?.fetchedAt ?? null, error: errText(e) }
    console.warn(`[earnings] ${SOURCE_LABEL[id]} 失败：${errText(e)}`)
  }

  const sourceRows = ids => Object.fromEntries(ids.map(id => [id, { label: SOURCE_LABEL[id], url: URLS[id] ?? URLS.eastmoney, ...(sources[id] ?? (prev?.sources?.[id] ? { ...prev.sources[id], skipped: true } : { ok: null, fetchedAt: null, error: '本次未运行（窗口内没有需要该源的条目）' })) }]))

  const { map: library, lynch } = await loadLibrary()
  const research = c => researchSummary(c, lynchOf(lynch, c))
  if (args.refreshResearch) {
    // 只按当前公司库重算站内研究摘要（研究页更新后用），不访问任何外部数据源
    if (!prev) throw new Error('没有已有的 earnings-calendar.json')
    const again = x => { const c = library.get(keyOf(x.market, x.code)); return c ? { ...x, research: research(c) } : x }
    const out = { ...prev, items: prevItems.map(again), cnNotices: (prev.cnNotices ?? []).map(again) }
    console.log(`[earnings] 已重算研究摘要：${writeJsonIfChanged(outFile, envelopeFor(DATASET, out)) ? '已写入' : '内容未变'}`)
    return out
  }
  const followed = followedCompanies(library, JSON.parse(await readFile(HOLDINGS_FILE, 'utf8')).groups)
  const followedSymbols = followed.map(c => yahooSymbol(c.market, c.code))
  const trackEvents = await readTrackEvents()
  if (args.refreshDisclosed) {
    if (!prev) throw new Error('没有已有的 earnings-calendar.json')
    const yf = args.yfJson ? JSON.parse(await readFile(resolve(args.yfJson), 'utf8')) : await runYahoo({ start: window.start, end: window.end, us: [], hk: [], deep: followedSymbols })
    const disclosed = disclosedRecords({ followed, items: prevItems, previous: prev.disclosed, tickers: yf.tickers, trackEvents, today, asOf: yf.fetchedAt ? zoned(yf.fetchedAt, 'Asia/Shanghai').day : today })
    // --yf-json 用于离线重跑，不联网
    const official = args.yfJson ? null : await fetchOfficialReports({ library, items: prevItems, trackEvents, previous: prev.officialReports, today, ok, fail })
    const out = { ...prev, disclosed, ...(official ? { sources: { ...prev.sources, ...sourceRows(['hkexResults', 'cnDisclosed', 'secResults']) }, officialReports: official } : {}) }
    console.log(`[earnings] 窗口外最近披露 ${disclosed.map(d => `${d.code} ${d.date}`).join('、') || '无'}${official ? `；官方披露日 港股 ${Object.keys(official.hk).length} 家、A 股 ${Object.keys(official.cn).length} 家、美股补 ${Object.keys(official.us).length} 家` : ''}：${writeJsonIfChanged(outFile, envelopeFor(DATASET, out)) ? '已写入' : '内容未变'}`)
    return out
  }
  const base = c => ({ market: c.market, code: c.code, name: c.name })
  const items = []

  // ── 美股 + 港股：Yahoo ──
  const usLib = [...library.values()].filter(c => ['us', 'ndx', 'adr'].includes(c.market))
  const hkLib = [...library.values()].filter(c => c.market === 'hk')
  const bySymbol = new Map([...usLib, ...hkLib].map(c => [yahooSymbol(c.market, c.code), c]))
  let yf = null
  if (args.yfJson) yf = JSON.parse(await readFile(resolve(args.yfJson), 'utf8'))
  else if (!args.skipYahoo) {
    try {
      const keepExtra = p => p.inLibrary !== false || (p.marketCap?.value ?? 0) >= EXTRA_MIN_CAP
      const deep = prevItems.filter(p => keepExtra(p) && (p.dateSource === 'yahoo' || p.market === 'hk')).filter(p => p.date >= window.start && p.date <= window.end).map(p => yahooSymbol(p.market, p.code)).filter(Boolean)
      yf = await runYahoo({ start: window.start, end: window.end, us: usLib.map(c => yahooSymbol(c.market, c.code)), hk: hkLib.map(c => yahooSymbol(c.market, c.code)), deep: [...new Set([...deep, ...followedSymbols])], extraMinCap: EXTRA_MIN_CAP, extraDeepMax: EXTRA_DEEP_MAX })
    } catch (e) { fail('yahoo', e) }
  }
  const yahooAsOf = yf?.fetchedAt ? zoned(yf.fetchedAt, 'Asia/Shanghai').day : today
  if (yf) {
    const calendarReady = yf.calendar?.ok && yf.calendar.scanned !== 0
    if (calendarReady) ok('yahoo', { fetchedAt: yf.fetchedAt ?? nowIso, version: yf.yfinance ?? null, tickers: Object.keys(yf.tickers ?? {}).length })
    else fail('yahoo', new Error(yf.calendar?.error || '没有收到财报日程，保留上次记录'))
    const seen = new Set()
    const rows = [...(yf.calendar?.rows ?? []), ...(yf.calendar?.extraRows ?? []).map(r => ({ ...r, extra: true }))]
    for (const row of rows.sort((a, b) => String(a.start).localeCompare(String(b.start)))) {
      const c = row.extra ? extraCompany(row, bySymbol) : bySymbol.get(row.symbol)
      const d = usDateFromRow(row)
      if (!c || !d || d.date < window.start || d.date > window.end) continue
      const k = keyOf(c.market, c.code)
      if (seen.has(k)) continue // 同一家窗口内只取最近一次（日历按日期排序后的第一条）
      seen.add(k)
      const t = yf.tickers?.[row.symbol]
      const fields = yahooFields(t, { date: d.date, today, asOf: yahooAsOf, calendarRow: row })
      const item = {
        ...base(c), date: d.date, time: d.time, confirmed: confirmedOf(t?.info), dateSource: 'yahoo', period: d.period,
        consensus: fields.consensus ?? null, lastYear: fields.lastYear ?? null, history: fields.history, result: fields.result ?? null,
        marketCap: isNum(t?.info?.marketCap) ? { value: t.info.marketCap, currency: t.info.currency ?? 'USD' } : isNum(row.marketCap) ? { value: Math.round(row.marketCap), currency: 'USD' } : null,
        research: c.extra ? null : research(c), asOf: yahooAsOf, ...(c.extra ? { inLibrary: false } : {}),
      }
      items.push(t && !t.errors?.length ? item : fillFromPrevious(item, prevByKey.get(k)))
    }
    // 上次的美股条目这次日历里没有：逐只数据证明那天仍是财报日就保留（原日期、原时段），重算预期 / 结果
    if (calendarReady) {
      for (const p of prevItems) {
        if (p.dateSource !== 'yahoo' || !['us', 'ndx', 'adr'].includes(p.market) || p.date < window.start || p.date > window.end) continue
        const k = keyOf(p.market, p.code)
        if (seen.has(k)) continue
        const c = p.inLibrary === false ? ((p.marketCap?.value ?? 0) >= EXTRA_MIN_CAP ? extraCompany({ symbol: yahooSymbol('us', p.code), company: p.name }, bySymbol) : null) : library.get(k)
        const t = yf.tickers?.[yahooSymbol(p.market, p.code)]
        if (!c || !stillReportingOn(t, p.date)) continue
        seen.add(k)
        const fields = yahooFields(t, { date: p.date, today, asOf: yahooAsOf })
        items.push(fillFromPrevious({
          ...p, ...base(c), confirmed: confirmedOf(t?.info) ?? p.confirmed,
          consensus: fields.consensus ?? null, lastYear: fields.lastYear ?? null, history: fields.history, result: fields.result ?? null,
          marketCap: isNum(t?.info?.marketCap) ? { value: t.info.marketCap, currency: t.info.currency ?? 'USD' } : p.marketCap ?? null,
          research: c.extra ? null : research(c), asOf: yahooAsOf,
        }, p))
      }
    }
  }

  // ── 港股：披露易董事会会议通告（官方会议日）优先，Yahoo 补充 ──
  let bmn = null
  try {
    bmn = parseHkexBoardMeetings(await getText(URLS.hkex))
    if (!bmn.length) throw new Error('董事会会议通告表为空或格式变化')
    ok('hkex', { rows: bmn.length })
  } catch (e) { fail('hkex', e) }
  const hkByCode = new Map(hkLib.map(c => [c.code, c]))
  const hkDone = new Set()
  for (const r of bmn ?? []) {
    const c = hkByCode.get(r.code)
    const p = hkPeriodLabel(r.purpose, r.period)
    if (!c || !p || r.date < window.start || r.date > window.end || hkDone.has(c.code)) continue
    hkDone.add(c.code)
    const t = yf?.tickers?.[yahooSymbol('hk', c.code)]
    const fields = t ? yahooFields(t, { date: r.date, today, asOf: yahooAsOf }) : {}
    items.push(fillFromPrevious({
      ...base(c), date: r.date, time: 'unknown', confirmed: true, dateSource: 'hkex', period: p.label, periodEnd: p.periodEnd,
      consensus: fields.consensus ?? null, lastYear: fields.lastYear ?? null, history: fields.history ?? [], result: fields.result ?? null,
      marketCap: isNum(t?.info?.marketCap) ? { value: t.info.marketCap, currency: t.info.currency ?? 'HKD' } : null,
      research: research(c), asOf: today, note: '董事会会议日；业绩公告通常于会议当日或次日发布',
    }, prevByKey.get(keyOf(c.market, c.code))))
  }
  if (yf) {
    for (const c of hkLib) {
      if (hkDone.has(c.code)) continue
      const sym = yahooSymbol('hk', c.code)
      const t = yf.tickers?.[sym]
      const ts = t?.info?.earningsTimestamp
      const z = isNum(ts) ? zoned(ts, 'Asia/Hong_Kong') : null
      if (!z || z.day < window.start || z.day > window.end) continue
      const confirmed = confirmedOf(t.info)
      const fields = yahooFields(t, { date: z.day, today, asOf: yahooAsOf })
      items.push(fillFromPrevious({
        ...base(c), date: z.day, time: hkTime(ts, confirmed === true), confirmed, dateSource: 'yahoo', period: null,
        consensus: fields.consensus ?? null, lastYear: fields.lastYear ?? null, history: fields.history, result: fields.result ?? null,
        marketCap: isNum(t.info.marketCap) ? { value: t.info.marketCap, currency: t.info.currency ?? 'HKD' } : null,
        research: research(c), asOf: yahooAsOf,
      }, prevByKey.get(keyOf(c.market, c.code))))
    }
  }

  // ── A 股：预约披露 → 条目；业绩报表 → 已公布结果；盈利预测 → 年报一致预期 ──
  const cnLib = new Map([...library.values()].filter(c => c.market === 'cn').map(c => [c.code, c]))
  const periods = cnPeriodsForWindow(window.start, window.end)
  const cnItems = []
  try {
    for (const p of periods) {
      const rows = await eastmoneyAll({ reportName: 'RPT_PUBLIC_BS_APPOIN', filter: `(REPORT_DATE='${p.reportDate}')`, sortColumns: 'SECURITY_CODE', sortTypes: 1 })
      for (const r of rows) {
        const c = cnLib.get(String(r.SECURITY_CODE))
        const d = cnAppointDate(r)
        if (!c || !d.date || d.date < window.start || d.date > window.end) continue
        cnItems.push({
          ...base(c), date: d.date, time: 'offhours', confirmed: true, dateSource: 'cnAppoint', period: p.period, periodEnd: p.reportDate,
          consensus: null, lastYear: null, history: [], result: null, marketCap: null, research: research(c), asOf: today,
          appoint: { first: d.firstAppoint, changes: d.changes, actual: d.actual },
        })
      }
      await sleep(THROTTLE_MS)
    }
    ok('cnAppoint', { periods: periods.map(p => p.period) })
  } catch (e) { fail('cnAppoint', e) }
  const reported = cnItems.filter(i => i.appoint.actual && i.appoint.actual <= today)
  if (reported.length) {
    try {
      const byPeriod = new Map()
      for (const i of reported) byPeriod.set(i.periodEnd, [...(byPeriod.get(i.periodEnd) ?? []), i.code])
      const rows = []
      for (const [rd, codes] of byPeriod) rows.push(...await eastmoneyByCodes({ reportName: 'RPT_LICO_FN_CPD', filter: `(REPORTDATE='${rd}')` }, codes))
      const at = new Map(rows.map(r => [`${r.SECURITY_CODE}|${day10(r.REPORTDATE)}`, r]))
      for (const i of reported) i.result = cnReportResult(at.get(`${i.code}|${i.periodEnd}`), today)
      ok('cnReport', { rows: rows.length })
    } catch (e) { fail('cnReport', e) }
  }
  const annual = cnItems.filter(i => /^FY\d{4}$/.test(i.period) && !i.result)
  if (annual.length) {
    try {
      const rows = await eastmoneyByCodes({ reportName: 'RPT_WEB_RESPREDICT' }, [...new Set(annual.map(i => i.code))])
      const by = new Map(rows.map(r => [String(r.SECURITY_CODE), r]))
      for (const i of annual) i.consensus = cnConsensus(by.get(i.code), Number(i.period.slice(2)), today)
      ok('cnConsensus', { rows: rows.length })
    } catch (e) { fail('cnConsensus', e) }
  }
  items.push(...cnItems.map(({ appoint, ...i }) => ({ ...i, appoint })))

  // ── A 股业绩预告 / 快报（最近 45 天）──
  const since = addDays(today, -NOTICE_DAYS)
  let notices = []
  for (const [id, reportName, pick, toNotice] of [
    ['cnForecast', 'RPT_PUBLIC_OP_NEWPREDICT', pickForecasts, forecastNotice],
    ['cnExpress', 'RPT_FCI_PERFORMANCEE', rows => rows, expressNotice],
  ]) {
    try {
      const rows = await eastmoneyAll({ reportName, filter: `(NOTICE_DATE>='${since}')`, sortColumns: 'NOTICE_DATE', sortTypes: -1, maxPages: 20 })
      for (const r of pick(rows.filter(r => cnLib.has(String(r.SECURITY_CODE))))) {
        const c = cnLib.get(String(r.SECURITY_CODE))
        notices.push({ ...base(c), ...toNotice(r), research: research(c) })
      }
      ok(id, { rows: rows.length })
    } catch (e) {
      fail(id, e)
      notices.push(...(prev?.cnNotices ?? []).filter(n => n.source === id && n.noticeDate >= since))
    }
  }
  notices = notices.filter(n => n.noticeDate).sort((a, b) => b.noticeDate.localeCompare(a.noticeDate) || a.code.localeCompare(b.code) || a.kind.localeCompare(b.kind))

  // ── 失败源沿用上次条目 ──
  const failed = new Set(Object.entries(sources).filter(([, s]) => !s.ok).map(([id]) => id))
  if (args.skipYahoo && !args.yfJson) failed.add('yahoo')
  const merged = sortItems(carryForward(items, prevItems, failed, window))
  const officialReports = await fetchOfficialReports({ library, items: merged, trackEvents, previous: prev?.officialReports, today, ok, fail })
  const next = nextCnWindow(today)
  const out = {
    schemaVersion: 1,
    generatedAt: nowIso,
    today,
    window,
    sources: sourceRows(Object.keys(SOURCE_LABEL)),
    seasons: {
      cn: { next: next ?? null, rule: '沪深定期报告法定披露期：年报次年 1–4 月、一季报 4 月、半年报 7–8 月、三季报 10 月；预约披露表通常在窗口开始前数周发布。' },
      hk: { rule: '港股主板：全年业绩须在财年结束后 3 个月内、中期业绩在半年结束后 2 个月内公布（12 月年结公司对应 3 月底与 8 月底）；披露易只列已通告的董事会会议。' },
    },
    items: merged,
    disclosed: disclosedRecords({ followed, items: merged, previous: prev?.disclosed, tickers: yf?.tickers, trackEvents, today, asOf: yahooAsOf }),
    officialReports,
    cnNotices: notices,
  }
  // 加统一外壳（规则见 scripts/lib/dataset-specs/us.mjs）；除时间戳外没变不写
  const changed = writeJsonIfChanged(outFile, envelopeFor(DATASET, out))
  const by = m => merged.filter(i => i.market === m).length
  console.log(`[earnings] ${changed ? '已写入' : '内容未变'} ${outFile.replace(ROOT + '/', '')}：${merged.length} 条（us ${by('us')} / ndx ${by('ndx')} / adr ${by('adr')} / hk ${by('hk')} / cn ${by('cn')}），A 股预告/快报 ${notices.length} 条；失败源：${[...failed].join('、') || '无'}`)
  return out
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch(e => { console.error(`[earnings] 生成失败，保留现有文件：${errText(e)}`); process.exitCode = 1 })
}
