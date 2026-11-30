// 只声明前端用到的导出（src/features/etf-signal-plans/bars.ts 在直连腾讯时自己合成比例复权）。
export type OhlcBar = { date: string; open: number; close: number; high: number; low: number }
export type AdjustOptions = { splits?: { date: string; k: number }[]; endFactor?: number }
export function snapRatio(k: number): number
export function proportionalAdjust(rawBars: OhlcBar[], qfqBars: OhlcBar[], opts?: AdjustOptions): {
  bars: OhlcBar[]; startFactor: number; dividends: { date: string; D: number }[]; splits: { date: string; k: number }[]
}
export function proportionalFromPair(rawBars: OhlcBar[], qfqBars: OhlcBar[], events?: AdjustOptions): OhlcBar[]
export function hasAdjustEvents(rawBars: OhlcBar[], qfqBars: OhlcBar[]): boolean
