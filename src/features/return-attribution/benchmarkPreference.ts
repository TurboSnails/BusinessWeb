/**
 * 收益对比基准：收益账本页与投资首页共用同一把尺子。
 * 用户在账本页选过就一直沿用（只存本机）；没选过时按期末持仓的主要币种给默认，
 * 美元资产对 SPY（含分红），港币对恒指，人民币对沪深 300，避免美股账户默认去比 A 股指数。
 */
import { BENCHMARKS, type BenchmarkMeta } from './benchmarkData'
import type { Currency, Ledger } from './types'

export const BENCHMARK_PREF_KEY = 'businessweb:return-attribution:benchmark'

const BY_CURRENCY: Record<Currency, string> = { USD: 'spy', HKD: 'hsi', CNY: 'csi300' }
const byId = (id: string | null | undefined) => BENCHMARKS.find(b => b.id === id)

export function readBenchmarkPref(storage: Pick<Storage, 'getItem'> | null = safeStorage()): BenchmarkMeta | null {
  try { return byId(storage?.getItem(BENCHMARK_PREF_KEY)) ?? null } catch { return null }
}

export function saveBenchmarkPref(id: string, storage: Pick<Storage, 'setItem'> | null = safeStorage()): void {
  if (!byId(id)) return
  try { storage?.setItem(BENCHMARK_PREF_KEY, id) } catch { /* 隐私模式等写不进时只在本次有效 */ }
}

/** 期末持仓按人民币折算后占比最大的币种；没有持仓时返回 null。 */
export function mainCurrency(ledger: Pick<Ledger, 'marks' | 'rates'>): Currency | null {
  const totals = new Map<Currency, number>()
  for (const mark of ledger.marks) {
    const amount = Number(mark.amount)
    if (!Number.isFinite(amount) || amount <= 0) continue
    const rate = mark.currency === 'CNY' ? 1 : Number(ledger.rates[mark.currency] ?? NaN)
    totals.set(mark.currency, (totals.get(mark.currency) ?? 0) + amount * (Number.isFinite(rate) && rate > 0 ? rate : 1))
  }
  let best: Currency | null = null
  for (const [currency, value] of totals) if (best === null || value > totals.get(best)!) best = currency
  return best
}

export function preferredBenchmark(ledger: Pick<Ledger, 'marks' | 'rates'> | null,
  storage: Pick<Storage, 'getItem'> | null = safeStorage()): BenchmarkMeta {
  const saved = readBenchmarkPref(storage)
  if (saved) return saved
  const currency = ledger ? mainCurrency(ledger) : null
  return (currency && byId(BY_CURRENCY[currency])) || BENCHMARKS[0]
}

function safeStorage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage } catch { return null }
}
