import { lastUsSession } from '../../../scripts/lib/macro-posture/calendar.mjs'
import { addMonth, summarize as summarizeRefill } from '../../../scripts/lib/refill-shadow.mjs'
import { summarize as summarizeTurbulence } from '../../../scripts/lib/turbulence-mf-forward.mjs'
import { summarize as summarizeK2 } from '../../../scripts/lib/l077k2-forward.mjs'

export const through = '2037-01-04'
export const session = (m: string) => lastUsSession(m)!

export function monthly(key: 'turbMf' | 'l077k2', count: number, edge: (index: number) => number = () => 0) {
  const startReading = '2026-12'
  const since = '2027-01'
  const picks = ['XLB', 'XLE', 'XLF']
  const tier = 'offense', tierStatus = 'official', w = 1
  const turbWeights = { X4: { eq: 0.5, mf: 0.5, cash: 0 }, B: { eq: 1, mf: 0, cash: 0 }, C2: { eq: 0.5, mf: 0, cash: 0.5 } }
  const k2Weights = { K2: { sec: 1, eq: 0, mf: 0, cash: 0 }, K1: { sec: 1, eq: 0, mf: 0, cash: 0 }, B: { sec: 0, eq: 1, mf: 0, cash: 0 } }
  const readings = Array.from({ length: count + 1 }, (_, i) => {
    const m = addMonth(startReading, i)
    return {
      m, phase: i ? 'forward' : 'start', lastDay: session(m), tier, tierStatus, w,
      ...(key === 'turbMf'
        ? { turbulent: 1, d: 3, threshold: 2, nD: 230 + i, next: { t: addMonth(m, 1), ...turbWeights } }
        : { momFrom: addMonth(m, -12), momTo: addMonth(m, -1), picks, next: { t: addMonth(m, 1), picks, ...k2Weights } }),
    }
  })
  const months = readings.slice(0, count).map((r, index) => {
    const t = r.next.t
    const base = { t, from: r.m, days: [r.lastDay, session(t)], tier, tierStatus, w }
    if (key === 'turbMf') {
      const sleeve = { eq: 0, mf: edge(index), cash: 0 }
      return { ...base, turbulent: 1, sleeve, weights: turbWeights, turnover: { X4: 0, B: 0, C2: 0 }, net: { X4: sleeve.mf / 2, B: 0, C2: 0, H: 0 } }
    }
    const sleeve = { sec: edge(index), eq: 0, mf: 0, cash: 0 }
    return { ...base, picks, sleeve, weights: k2Weights, turnover: { K2: 0, K1: 0, B: 0 }, net: { K2: sleeve.sec, K1: sleeve.sec, B: 0, H: 0 } }
  })
  const summary = key === 'turbMf' ? summarizeTurbulence(months) : summarizeK2(months)
  return {
    ledger: key === 'turbMf' ? 'L-138' : 'L-141', since, startReading, status: 'complete',
    asOf: readings.at(-1)!.lastDay, generatedAt: through + 'T12:00:00.000Z', readings, months, summary,
  }
}

export function refill(trigger: number[], losses: number[] = [], count = 7, mfAfterWindow = 0.005) {
  const startReading = '2026-11', since = '2026-12'
  const tier = 'defense', tierStatus = 'official', w = 0.3
  const e1 = { eq: w, mf: 0.15, cash: 0.55 }
  const weights = (active: number) => ({
    R2: active ? { eq: 1, mf: 0, cash: 0 } : e1,
    B: { eq: w, mf: 0, cash: 0.7 }, E1: e1,
  })
  // A new signal can start a segment. A false trend ends it even if its signal is still in the lookback.
  const readings = Array.from({ length: count + 6 }, (_, i) => {
    const m = addMonth('2026-06', i)
    const S = Number(trigger.includes(i - 5))
    const T = S
    const next = i < 5 ? undefined : {
      t: addMonth(m, 1), refill: S, refillFrom: S ? m : null,
      windowOpen: Number(trigger.some(index => index <= i - 5 && index >= i - 10)), ...weights(S),
    }
    return {
      m, S, T, P: S, D: S, F: S, phase: i < 5 ? 'pre' : i === 5 ? 'start' : 'forward', lastDay: session(m), next,
      close: 100, sma10: T ? 90 : 110, panicMax: S ? 0.95 : 0.8, ddMin6: S ? -0.20 : -0.10, fadeRatio: S ? 0.5 : 0.9,
      tier, tierStatus, w,
    }
  })
  const months = readings.slice(5, 5 + count).map(({ m, next }, index) => {
    const t = next!.t, on = next!.refill
    const sleeve = { eq: on ? (losses.includes(index) ? -0.08 : 0.02) : 0, mf: index < 36 ? 0.005 : mfAfterWindow, cash: 0 }
    const turnover = { R2: 0, B: 0, E1: 0 }
    const b = Number((sleeve.eq * 0.3).toFixed(6))
    const e = Number((b + sleeve.mf * 0.15).toFixed(6))
    return {
      t, from: m, days: [session(m), session(t)], refill: on, tier, tierStatus, w,
      sleeve, weights: weights(on), turnover, net: { R2: on ? sleeve.eq : e, B: b, E1: e, H: sleeve.eq },
    }
  })
  return {
    ledger: 'L-086', since, startReading, status: 'complete',
    asOf: readings.at(-1)!.lastDay, generatedAt: through + 'T12:00:00.000Z',
    readings, months, summary: summarizeRefill(readings, months),
  }
}
