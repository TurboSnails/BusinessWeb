import { describe, expect, it } from 'vitest'
import { formatFxRate, markFromHolding, multiplyYuanByRate, perSharePrice, pnlCnyFen, pnlOriginalFen } from './holdingMath'
import type { Holding } from './types'

const NOW = '2026-11-14T12:00:00.000Z'

describe('holdingMath', () => {
  it('原币 × 汇率 half-up 到分', () => {
    expect(multiplyYuanByRate('10.00', '7.10000000')).toBe('71.00')
    expect(multiplyYuanByRate('1.00', '7.105')).toBe('7.11')
    expect(multiplyYuanByRate('1.00', '0')).toBeNull()
  })

  it('formatFxRate 收成 RATE_RE', () => {
    expect(formatFxRate(7.1)).toBe('7.1')
    expect(formatFxRate(0.8558)).toBe('0.8558')
    expect(formatFxRate(0)).toBeNull()
  })

  it('外币 holding 折出人民币 mark；人民币禁止带汇率', () => {
    const usd: Holding = {
      currency: 'USD',
      amount: '100.00',
      cost: '80.00',
      shares: '10',
      fx: { rate: '7.10', asOf: '2026-11-14', source: 'cfets-ccpr' },
    }
    const marked = markFromHolding(usd, '2026-11-14', NOW)
    expect(marked.ok && marked.mark.value?.amount).toBe('710.00')
    expect(
      markFromHolding(
        { currency: 'CNY', amount: '1.00', cost: null, shares: null, fx: { rate: '1.0', asOf: '2026-11-14', source: 'manual' } },
        '2026-11-14',
        NOW,
      ).ok,
    ).toBe(false)
  })

  it('盈亏与均价', () => {
    const holding: Holding = {
      currency: 'USD',
      amount: '100.00',
      cost: '80.00',
      shares: '10',
      fx: { rate: '7.00', asOf: '2026-11-14', source: 'cfets-ccpr' },
    }
    expect(pnlOriginalFen(holding)).toBe(2000n)
    expect(
      pnlCnyFen({ value: { currency: 'CNY', amount: '700.00' }, asOf: '2026-11-14', source: 'manual', verifiedAt: NOW }, holding),
    ).toBe(14000n)
    expect(perSharePrice('80.00', '10')).toBe('8')
    expect(perSharePrice('100.00', '10')).toBe('10')
  })

  it('汇率变动：成本日 6、现价日 7 时真实人民币盈亏 220，pnlCnyFen 只给按当前汇率折算的 140', () => {
    // 成本 80 USD @6 = 480 CNY；市值 100 USD @7 = 700 CNY → 真实人民币盈亏 220
    const trueCnyPnlFen = 70000n - 48000n
    expect(trueCnyPnlFen).toBe(22000n)
    const holding: Holding = {
      currency: 'USD',
      amount: '100.00',
      cost: '80.00',
      shares: '10',
      // 模型只存当前折算汇率，成本也按它折 → 漏汇兑损益
      fx: { rate: '7.00', asOf: '2026-11-14', source: 'cfets-ccpr' },
    }
    expect(pnlOriginalFen(holding)).toBe(2000n)
    expect(
      pnlCnyFen(
        { value: { currency: 'CNY', amount: '700.00' }, asOf: '2026-11-14', source: 'manual', verifiedAt: NOW },
        holding,
      ),
    ).toBe(14000n)
    expect(
      pnlCnyFen(
        { value: { currency: 'CNY', amount: '700.00' }, asOf: '2026-11-14', source: 'manual', verifiedAt: NOW },
        holding,
      ),
    ).not.toBe(trueCnyPnlFen)
  })
})
