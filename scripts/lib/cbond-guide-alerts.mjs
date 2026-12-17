// 转债双低操作指南 CONTRACT §0、§2、§3。L-093 提供监控范围，提醒状态独立于冻结账本。
import { isCalendarDate } from './dataset-envelope.mjs'
import { addDays, holidayCoverageThrough, isTradingDay, MARKETS, previousTradingDay } from './trading-calendar.mjs'

export const EASTMONEY_DATA = 'https://datacenter-web.eastmoney.com/api/data'
const CALENDAR_START = `${MARKETS.cn.closed[0][0].slice(0, 4)}-01-01`
const CALENDAR_END = `${holidayCoverageThrough('cn')}-12-31`
const REDEEM_KINDS = new Map([['4', 'redeem'], ['5', 'maturity']])

function codeOf(entry) {
  const code = entry?.code ?? (Array.isArray(entry) ? entry[0] : entry)
  return typeof code === 'string' && /^\d{6}$/.test(code) ? code : null
}

export function monitorCodes(ledger) {
  // L-093 rankings 按日期追加，pick 为元组，holdings 为对象，sleeves 为代码列表。
  const ended = new Set(ledger.ended.map(codeOf))
  const entries = [
    ...ledger.holdings, ...(ledger.latestRanking?.picks ?? []),
    ...ledger.rankings.slice(-2).flatMap(ranking => ranking.picks), ...ledger.sleeves,
  ]
  return [...new Set(entries.map(codeOf).filter(code => code && !ended.has(code)))].sort()
}

function day(value) {
  const candidate = typeof value === 'string' ? value.slice(0, 10) : null
  return isCalendarDate(candidate) ? candidate : null
}

function price(value) {
  const amount = Number(value)
  return Number.isFinite(amount) && amount > 0 ? amount : null
}

export function normalizeRow(row) {
  return {
    code: codeOf(row.SECURITY_CODE),
    name: typeof row.SECURITY_NAME_ABBR === 'string' ? row.SECURITY_NAME_ABBR.trim() : null,
    reason: String(row.EXECUTE_REASON_SH ?? '').trim(),
    noticeDate: day(row.NOTICE_DATE_SH),
    recordDate: day(row.RECORD_DATE_SH),
    lastConvertDate: day(row.TRANSFER_END_DATE),
    redeemPrice: price(row.EXECUTE_PRICE_SH),
    delistDate: day(row.DELIST_DATE),
    expireDate: day(row.EXPIRE_DATE),
  }
}

// CONTRACT §3：登记日之前第 3 个交易日，登记日不能被 EXPIRE_DATE 替代。
export function lastTradeDateFor(recordDate) {
  if (!isCalendarDate(recordDate) || recordDate < CALENDAR_START || recordDate > CALENDAR_END) return null
  let date = recordDate
  for (let i = 0; i < 3; i++) date = previousTradingDay('cn', date)
  return date >= CALENDAR_START ? date : null
}

// CONTRACT §2–3：未来排序日取月末最后一场，成交日取下一场。两天均须在日历覆盖内。
export function upcomingPeriods(asOf) {
  const upcoming = []
  if (!isCalendarDate(asOf) || asOf < CALENDAR_START || asOf > CALENDAR_END) return upcoming
  const cursor = new Date(`${asOf.slice(0, 7)}-01T00:00:00Z`)
  while (upcoming.length < 12) {
    cursor.setUTCMonth(cursor.getUTCMonth() + 1)
    const nextMonth = cursor.toISOString().slice(0, 10)
    const rankDate = previousTradingDay('cn', nextMonth)
    if (rankDate < asOf) continue
    let execDate = addDays(rankDate, 1)
    while (execDate <= CALENDAR_END && !isTradingDay('cn', execDate)) execDate = addDays(execDate, 1)
    if (execDate > CALENDAR_END) break
    upcoming.push({ rankDate, execDate })
  }
  return upcoming
}

export function bondAlert(row, fallbackName, override, asOf) {
  const name = override?.name || row?.name || fallbackName
  if (!row) return { name, status: 'unknown', note: '东财清单未返回该代码' }

  const expired = row.expireDate && row.expireDate <= asOf
  const kind = REDEEM_KINDS.get(row.reason) || override?.kind
    || (row.delistDate ? 'delist' : expired ? 'maturity' : null)
  // CONTRACT §3：原因 6 是不提前赎回公告。已到期或已有摘牌日期的券仍需核实。
  if (row.reason === '6' && !row.delistDate && !expired) {
    return { name, status: 'clear', noticeDate: row.noticeDate, note: '已公告不提前赎回' }
  }
  if (!kind && !row.reason && !row.noticeDate && !row.recordDate && row.redeemPrice === null) {
    return { name, status: 'clear' }
  }

  const recordDate = day(override?.recordDate) ?? row.recordDate
  const manualTradeDate = day(override?.lastTradeDate)
  const notice = override?.latestNotice ?? override
  const officialUrl = notice?.officialUrl
    || `https://www.cninfo.com.cn/new/fulltextSearch?keyWord=${encodeURIComponent(`${name} 赎回`)}`
  const details = {
    name, kind, noticeDate: day(notice?.noticeDate) ?? row.noticeDate, recordDate,
    ...(day(notice?.paymentDate) ? { paymentDate: day(notice.paymentDate) } : {}),
    lastConvertDate: day(override?.lastConvertDate) ?? row.lastConvertDate,
    redeemPrice: price(override?.redeemPrice) ?? row.redeemPrice, officialUrl,
  }
  const canApplyRule = REDEEM_KINDS.has(row.reason)
  const lastTradeDate = manualTradeDate ?? (canApplyRule ? lastTradeDateFor(recordDate) : null)
  if (!lastTradeDate || ((kind === 'redeem' || kind === 'maturity') && !recordDate)) {
    return { ...details, status: 'unknown', note: '最后交易日待核实，请查阅公告' }
  }
  return {
    ...details, status: 'alert', lastTradeDate, dateSource: manualTradeDate ? 'override' : 'rule',
    ...(override?.note ? { note: override.note } : {}),
  }
}

export function buildAlerts({ ledger, rows, overrides, asOf, checkedAt, generatedAt }) {
  const codes = monitorCodes(ledger)
  const list = new Map(rows.map(normalizeRow).map(row => [row.code, row]))
  const failed = codes.filter(code => !list.has(code))
  const bonds = Object.fromEntries(codes.map(code => [
    code, bondAlert(list.get(code), ledger.bonds?.[code]?.name ?? code, overrides[code], asOf),
  ]))
  return {
    schemaVersion: 1, asOf, generatedAt, checkedAt,
    source: [{ id: 'eastmoney-datacenter', url: EASTMONEY_DATA, fetchedAt: checkedAt }],
    coverage: { rankDate: ledger.latestRanking?.rankDate ?? ledger.rankings.at(-1)?.rankDate ?? null, codes, failed },
    calendar: { coverageThrough: CALENDAR_END, upcoming: upcomingPeriods(asOf) },
    bonds,
  }
}
