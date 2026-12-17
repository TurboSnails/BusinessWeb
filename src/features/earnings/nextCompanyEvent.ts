import { venueOf, type Venue } from '../candidates/markets'
import { venueKey, type EarningsCalendar, type EarningsItem, type EarningsMarket } from './model'

/** 财报日按交易所当地日历计，不用浏览者或北京时区。 */
export const EXCHANGE_TZ: Record<Venue, string> = {
  us: 'America/New_York',
  hk: 'Asia/Hong_Kong',
  cn: 'Asia/Shanghai',
}

const asVenue = (marketOrVenue: EarningsMarket | Venue): Venue => (
  marketOrVenue === 'cn' || marketOrVenue === 'hk' || marketOrVenue === 'us'
    ? marketOrVenue
    : venueOf(marketOrVenue)
)

/** 复用 formatter，避免周历/候选池按行 new Intl。 */
const dayFmt: Partial<Record<Venue, Intl.DateTimeFormat>> = {}
const dayFormatter = (venue: Venue): Intl.DateTimeFormat => (
  dayFmt[venue] ??= new Intl.DateTimeFormat('en-CA', {
    timeZone: EXCHANGE_TZ[venue], year: 'numeric', month: '2-digit', day: '2-digit',
  })
)

/** 交易所当地的 YYYY-MM-DD（美股美东、港股香港、A 股上海）。 */
export function exchangeDay(marketOrVenue: EarningsMarket | Venue, now = new Date()): string {
  return dayFormatter(asVenue(marketOrVenue)).format(now)
}

/** 一次算出三地当地日，供批量过滤复用。 */
export function exchangeDays(now = new Date()): Record<Venue, string> {
  return { us: exchangeDay('us', now), hk: exchangeDay('hk', now), cn: exchangeDay('cn', now) }
}

/** hasReported 只需结果字段；日历条目与候选池瘦类型共用。 */
export type ReportedLike = {
  appoint?: { actual?: string | null } | null
  periodEnd?: string | null
  result?: {
    epsActual?: number | null
    revenueActual?: number | null
    revenuePeriodEnd?: string | null
  } | null
}

/** 实际披露日、当期 EPS 或对应报告期的营收，均可确认披露。 */
export function hasReported(event: ReportedLike): boolean {
  const result = event.result
  return Boolean(event.appoint?.actual) || result?.epsActual != null || (
    result?.revenueActual != null && !!event.periodEnd && result.revenuePeriodEnd === event.periodEnd
  )
}

/** 财报条目的日期使用交易所当地日期。快照创建日只表示采集时点。 */
export function nextCompanyEvent(cal: EarningsCalendar | null, market: EarningsMarket, code: string, now = new Date()): EarningsItem | null {
  if (!cal) return null
  const key = venueKey(market, code)
  const today = exchangeDay(market, now)
  const upcoming = cal.items.filter(event =>
    event.date >= today && venueKey(event.market, event.code) === key && !hasReported(event),
  )
  return upcoming.sort((a, b) => a.date.localeCompare(b.date))[0] ?? null
}
