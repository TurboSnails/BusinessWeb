import { describe, expect, it } from 'vitest'
import { BENCHMARK_PREF_KEY, mainCurrency, preferredBenchmark, saveBenchmarkPref } from './benchmarkPreference'

function memory(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => { map.set(k, v) }, map }
}
const mark = (currency: 'CNY' | 'USD' | 'HKD', amount: string) => ({ currency, symbol: 'X', shares: '1', amount })

describe('收益对比基准偏好', () => {
  it('没选过时按持仓主要币种：美元资产默认对 SPY（含分红），人民币对沪深 300', () => {
    const store = memory()
    expect(preferredBenchmark({ marks: [mark('USD', '1000'), mark('CNY', '5000')], rates: { USD: '7.1' } }, store).id).toBe('spy')
    expect(preferredBenchmark({ marks: [mark('USD', '100'), mark('CNY', '5000')], rates: { USD: '7.1' } }, store).id).toBe('csi300')
    expect(preferredBenchmark({ marks: [mark('HKD', '9000')], rates: { HKD: '0.9' } }, store).id).toBe('hsi')
    expect(preferredBenchmark({ marks: [], rates: {} }, store).id).toBe('csi300')
    expect(preferredBenchmark(null, store).id).toBe('csi300')
  })

  it('选过就沿用，未知或无效的值不覆盖默认', () => {
    const store = memory()
    saveBenchmarkPref('qqq', store)
    expect(store.map.get(BENCHMARK_PREF_KEY)).toBe('qqq')
    expect(preferredBenchmark({ marks: [mark('CNY', '1')], rates: {} }, store).id).toBe('qqq')
    saveBenchmarkPref('nope', store)
    expect(store.map.get(BENCHMARK_PREF_KEY)).toBe('qqq')
    expect(preferredBenchmark(null, memory({ [BENCHMARK_PREF_KEY]: 'nope' })).id).toBe('csi300')
  })

  it('汇率缺失时按原币金额粗比，坏数值跳过', () => {
    expect(mainCurrency({ marks: [mark('USD', '10'), mark('CNY', 'abc')], rates: {} })).toBe('USD')
    expect(mainCurrency({ marks: [], rates: {} })).toBeNull()
  })
})
