// 只声明前端用到的导出（src/features/strategy-lab/monitor/freshness.ts 复用巡检的交易日口径）。
export type Market = 'cn' | 'hk' | 'us'
export const HOLIDAY_COVERAGE_THROUGH: Record<Market, number | null>
export function hasHolidayCalendar(market: Market, day: string): boolean
export function holidayCoverageThrough(market: Market): number | null
export function holidayCoverageGapFor(args: { market: Market; localDate: string; through: number | null }): { market: Market; localDate: string; through: number | null; need: number } | null
export function holidayCoverageGaps(now?: Date): Array<{ market: Market; localDate: string; through: number | null; need: number }>
export function addDays(date: string, n: number): string
export function daysBetween(a: string, b: string): number
export function isTradingDay(market: Market, date: string): boolean
export function latestReadySession(market: Market, now?: Date, readyAfter?: string): string
export function tradingDaysBetween(market: Market, from: string, to: string): number
export function previousTradingDay(market: Market, date: string): string
export function marketDate(market: Market, now?: Date): string
export const MARKETS: Record<Market, { tz: string; readyAfter: string; closed: Array<[string, string]> }>
export function localParts(now: Date, tz: string): { date: string; time: string }
export function usCloseTime(day: string): string
export function isHkHalfDay(day: string): boolean
