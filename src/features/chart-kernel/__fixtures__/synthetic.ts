// 固定种子的合成日线（design 第 1.1 节）：腾讯、Yahoo 的 K 线写进公开仓库未获许可，比较测试一律用这里生成的数据。
// 随机游走，含完全横盘段、近似横盘段（波动 ≤ 1e−9）、零成交量段与跳空缺口；3 组，各 ≥ 300 根。

import type { KBar } from '../indicators/types'

/** mulberry32：可复现的 32 位伪随机数 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface SyntheticOptions {
  seed: number
  count: number
  start?: number
  /** 起始秒级时间（默认 2020-01-02 UTC） */
  t0?: number
}

/**
 * 段落安排（按下标比例）：0–40% 随机游走；40–45% 完全横盘（H = L = C）；45–50% 近似横盘（高低差 5e−10）；
 * 50–55% 零成交量；60% 处一个 8% 的跳空缺口；其余随机游走。
 */
export function syntheticBars({ seed, count, start = 100, t0 = 1577923200 }: SyntheticOptions): KBar[] {
  const rnd = mulberry32(seed)
  const out: KBar[] = []
  let prev = start
  const flatFrom = Math.floor(count * 0.4), nearFrom = Math.floor(count * 0.45), zeroFrom = Math.floor(count * 0.5)
  const zeroTo = Math.floor(count * 0.55), gapAt = Math.floor(count * 0.6)
  for (let i = 0; i < count; i++) {
    const t = t0 + i * 86400
    if (i >= flatFrom && i < nearFrom) {
      out.push({ t, o: prev, h: prev, l: prev, c: prev, v: Math.round(1000 + rnd() * 5000) })
      continue
    }
    if (i >= nearFrom && i < zeroFrom) {
      const c = prev + (i % 2 ? 5e-10 : 0)
      out.push({ t, o: prev, h: prev + 5e-10, l: prev, c, v: Math.round(1000 + rnd() * 5000) })
      continue
    }
    const gap = i === gapAt ? 1.08 : 1
    const o = prev * gap * (1 + (rnd() - 0.5) * 0.01)
    const c = o * (1 + (rnd() - 0.5) * 0.06)
    const h = Math.max(o, c) * (1 + rnd() * 0.02)
    const l = Math.min(o, c) * (1 - rnd() * 0.02)
    const v = i >= zeroFrom && i < zeroTo ? 0 : Math.round(10000 + rnd() * 90000)
    out.push({ t, o, h, l, c, v })
    prev = c
  }
  return out
}

/** 3 组比较测试用的合成日线 */
export const SYNTHETIC_SETS: readonly { name: string; bars: KBar[] }[] = [
  { name: 'seed-1 · 320 根 · 起点 100', bars: syntheticBars({ seed: 1, count: 320 }) },
  { name: 'seed-20261219 · 400 根 · 起点 12.5', bars: syntheticBars({ seed: 20261219, count: 400, start: 12.5 }) },
  { name: 'seed-7 · 360 根 · 起点 2300', bars: syntheticBars({ seed: 7, count: 360, start: 2300 }) },
]
