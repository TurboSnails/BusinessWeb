// 测试专用：只读引用技术选股的指标实现 scripts/ths-screener-lib.mjs（不改它），补上类型供比较测试使用。
// @ts-expect-error -- .mjs 没有类型声明；这里只在测试里读取，类型见下方 ScreenerLib
import * as lib from '../../../../scripts/ths-screener-lib.mjs'

export interface ScreenerLib {
  sma(c: ArrayLike<number>, n: number): Float64Array
  ema(x: ArrayLike<number>, n: number): Float64Array
  rsi(c: ArrayLike<number>, n?: number): Float64Array
  boll(c: ArrayLike<number>, n?: number, k?: number): { mid: Float64Array; up: Float64Array; lo: Float64Array; bw: Float64Array }
  kdj(h: ArrayLike<number>, l: ArrayLike<number>, c: ArrayLike<number>, n?: number): { k: Float64Array; d: Float64Array; j: Float64Array }
}

export const screener = lib as ScreenerLib

/** 选股库用 NaN 表示不足窗口，kernel 用 null */
export const nanToNull = (a: ArrayLike<number>): (number | null)[] => Array.from(a, x => (Number.isNaN(x) ? null : x))
