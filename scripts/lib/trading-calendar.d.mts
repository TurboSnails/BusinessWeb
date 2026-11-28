// 只声明前端用到的导出（src/features/strategy-lab/monitor/freshness.ts 复用巡检的交易日口径）。
export type Market = 'cn' | 'hk' | 'us'
export function addDays(date: string, n: number): string
export function daysBetween(a: string, b: string): number
export function isTradingDay(market: Market, date: string): boolean
export function latestReadySession(market: Market, now?: Date, readyAfter?: string): string
export function tradingDaysBetween(market: Market, from: string, to: string): number
