// 三市场交易日：周末 + 已公布的休市日。没有列出的年份或市场只排除周末（宁可多报一天滞后，不猜假期）。
// 仅供监控/统计用；落盘与补档仍以接口返回的实际行情日期为准（docs/data-maintenance.md「如何判断过期」）。

/**
 * 上交所 2026：https://www.sse.com.cn/disclosure/announcement/general/c/c_20251222_10802507.shtml
 * 2027：上交所 2026-12-23 公告（证监办发〔2026〕105 号），逐条核对一致：
 * https://www.nbd.com.cn/articles/2026-12-23/4685537.html（每日经济新闻全文转载）
 * 只列休市区间；调休的周末上班日交易所照样休市，不必单列。
 */
const CN_CLOSED = [
  ['2026-01-01', '2026-01-03'], ['2026-02-15', '2026-02-23'], ['2026-04-04', '2026-04-06'],
  ['2026-05-01', '2026-05-05'], ['2026-06-19', '2026-06-21'], ['2026-09-25', '2026-09-27'], ['2026-10-01', '2026-10-07'],
  ['2027-01-01', '2027-01-03'], ['2027-02-05', '2027-02-13'], ['2027-04-03', '2027-04-05'],
  ['2027-05-01', '2027-05-05'], ['2027-06-09', '2027-06-09'], ['2027-09-15', '2027-09-15'], ['2027-10-01', '2027-10-07'],
]

/**
 * NYSE 全日休市（半日市不进 closed）：https://www.nyse.com/markets/hours-calendars
 * 2026–2027 见该页与 ICE 新闻稿；感恩节次日 / 圣诞前一日等 early close 仍算交易日。
 */
const US_CLOSED = [
  '2026-01-01', '2026-01-19', '2026-02-16', '2026-04-03', '2026-05-25',
  '2026-06-19', '2026-07-03', '2026-09-07', '2026-11-26', '2026-12-25',
  '2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31',
  '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24',
].map(d => [d, d])

/**
 * 港交所证券市场全日休市（HKEX Holiday Schedule；半日市仍算交易日，与美股 early close 同口径不进 closed）。
 * 2025 CT/063/24 https://www.hkex.com.hk/-/media/HKEX-Market/Services/Circulars-and-Notices/Participant-and-Members-Circulars/SEHK/2024/ce_SEHK_CT_063_2024.pdf
 * 2026 CT/075/25 https://www.hkex.com.hk/-/media/HKEX-Market/Services/Circulars-and-Notices/Participant-and-Members-Circulars/SEHK/2025/ce_SEHK_CT_075_2025.pdf
 * 2027 CT/077/26 https://www.hkex.com.hk/-/media/HKEX-Market/Services/Circulars-and-Notices/Participant-and-Members-Circulars/SEHK/2026/ce_SEHK_CT_077_2026.pdf
 * 半日市（不进 closed）：2025-01-28 / 12-24 / 12-31；2026-02-16 / 12-24 / 12-31；2027-02-05 / 12-24 / 12-31
 */
const HK_HALF_DAYS = new Set([
  '2025-01-28', '2025-12-24', '2025-12-31', '2026-02-16', '2026-12-24', '2026-12-31',
  '2027-02-05', '2027-12-24', '2027-12-31',
])
/** 美股 13:00 提前收盘的日子（NYSE 2026–2027 日历）；仍算交易日 */
const US_EARLY_CLOSES = new Set(['2026-11-27', '2026-12-24', '2027-11-26'])
export const usCloseTime = day => (US_EARLY_CLOSES.has(day) ? '13:00' : '16:00')
export const isHkHalfDay = day => HK_HALF_DAYS.has(day)

const HK_CLOSED = [
  ['2025-01-01', '2025-01-01'], ['2025-01-29', '2025-01-31'], ['2025-04-04', '2025-04-04'],
  ['2025-04-18', '2025-04-18'], ['2025-04-21', '2025-04-21'], ['2025-05-01', '2025-05-01'],
  ['2025-05-05', '2025-05-05'], ['2025-07-01', '2025-07-01'], ['2025-10-01', '2025-10-01'],
  ['2025-10-07', '2025-10-07'], ['2025-10-29', '2025-10-29'], ['2025-12-25', '2025-12-26'],
  ['2026-01-01', '2026-01-01'], ['2026-02-17', '2026-02-19'], ['2026-04-03', '2026-04-03'],
  ['2026-04-06', '2026-04-07'], ['2026-05-01', '2026-05-01'], ['2026-05-25', '2026-05-25'],
  ['2026-06-19', '2026-06-19'], ['2026-07-01', '2026-07-01'], ['2026-10-01', '2026-10-01'],
  ['2026-10-19', '2026-10-19'], ['2026-12-25', '2026-12-25'],
  ['2027-01-01', '2027-01-01'], ['2027-02-08', '2027-02-09'], ['2027-03-26', '2027-03-26'],
  ['2027-03-29', '2027-03-29'], ['2027-04-05', '2027-04-05'], ['2027-05-13', '2027-05-13'],
  ['2027-06-09', '2027-06-09'], ['2027-07-01', '2027-07-01'], ['2027-09-16', '2027-09-16'],
  ['2027-10-01', '2027-10-01'], ['2027-10-08', '2027-10-08'], ['2027-12-27', '2027-12-27'],
]

/** 每个市场：时区、收盘后多久才认为当天行情应已落地（含采集任务时间余量）、休市日 */
export const MARKETS = {
  cn: { tz: 'Asia/Shanghai', readyAfter: '18:00', closed: CN_CLOSED },
  hk: { tz: 'Asia/Hong_Kong', readyAfter: '19:10', closed: HK_CLOSED },
  us: { tz: 'America/New_York', readyAfter: '19:00', closed: US_CLOSED },
}

const ISO = /^\d{4}-\d{2}-\d{2}$/

function coverageThroughYear(closed) {
  let year = 0
  for (const [from, to] of closed) {
    year = Math.max(year, Number(from.slice(0, 4)), Number(to.slice(0, 4)))
  }
  return year || null
}

// 缺行情不能当作临时休市；只有未覆盖的年份才沿用调用者原有的推定办法。
export function hasHolidayCalendar(market, day) {
  const year = day.slice(0, 4)
  return MARKETS[market].closed.some(([from, to]) => from.slice(0, 4) <= year && year <= to.slice(0, 4))
}

/** 各市场假期表覆盖到的最后年份（由 closed 区间推导；空表为 null） */
export const HOLIDAY_COVERAGE_THROUGH = Object.fromEntries(
  Object.entries(MARKETS).map(([market, cfg]) => [market, coverageThroughYear(cfg.closed)]),
)

export function holidayCoverageThrough(market) {
  return HOLIDAY_COVERAGE_THROUGH[market] ?? null
}

/**
 * 本地日期进入某年 12 月、而下一年假期尚未录入时返回缺口（供巡检 warn）。
 * 例：2026-12 需要覆盖到 ≥2027；到了 1 月仍缺当年日历时继续提醒。
 */
export function holidayCoverageGapFor({ market, localDate, through }) {
  const year = Number(localDate.slice(0, 4))
  const month = Number(localDate.slice(5, 7))
  const need = month === 12 ? year + 1 : year
  if (through == null || through < need) return { market, localDate, through: through ?? null, need }
  return null
}

export function holidayCoverageGaps(now = new Date()) {
  const gaps = []
  for (const [market, cfg] of Object.entries(MARKETS)) {
    const { date } = localParts(now, cfg.tz)
    const gap = holidayCoverageGapFor({ market, localDate: date, through: holidayCoverageThrough(market) })
    if (gap) gaps.push(gap)
  }
  return gaps
}

export function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** 自然日差：b − a（a、b 为 YYYY-MM-DD） */
export function daysBetween(a, b) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)
}

function marketOf(market) {
  const m = MARKETS[market]
  if (!m) throw new Error(`未知市场 ${market}`)
  return m
}

export function isTradingDay(market, date) {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay()
  if (day === 0 || day === 6) return false
  return !marketOf(market).closed.some(([from, to]) => date >= from && date <= to)
}

// 时段图会连续换算同一交易所的多个时刻。只复用格式化器，夏令时偏移仍按每个时刻计算。
const zoneFormats = new Map()

/** 某一时刻在指定时区的本地日期与 HH:MM */
export function localParts(now, tz) {
  let format = zoneFormats.get(tz)
  if (!format) {
    format = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    })
    if (tz) zoneFormats.set(tz, format)
  }
  const parts = Object.fromEntries(format.formatToParts(now).map(p => [p.type, p.value]))
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` }
}

export function previousTradingDay(market, date) {
  let d = addDays(date, -1)
  while (!isTradingDay(market, d)) d = addDays(d, -1)
  return d
}

/** 指定市场当地的日历日期，用于区分已提前到货的行情和未来日期。 */
export function marketDate(market, now = new Date()) {
  return localParts(now, marketOf(market).tz).date
}

/** 截至 now 应已落地的最近一个交易日：当天是交易日且本地时间过了 readyAfter 才算当天 */
export function latestReadySession(market, now = new Date(), readyAfter = marketOf(market).readyAfter) {
  const { date, time } = localParts(now, marketOf(market).tz)
  if (isTradingDay(market, date) && time >= readyAfter) return date
  return previousTradingDay(market, date)
}

/** from 之后（不含）到 to（含）之间的交易日数；from ≥ to 时为 0 */
export function tradingDaysBetween(market, from, to) {
  if (!ISO.test(from) || !ISO.test(to)) throw new Error(`日期格式无效 ${from} / ${to}`)
  let n = 0
  for (let d = addDays(from, 1); d <= to; d = addDays(d, 1)) if (isTradingDay(market, d)) n++
  return n
}

/** to 往前（含 to）最近 count 个交易日，降序 */
export function recentTradingDays(market, to, count) {
  const out = []
  for (let d = to; out.length < count; d = addDays(d, -1)) if (isTradingDay(market, d)) out.push(d)
  return out
}
