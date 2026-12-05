import { describe, expect, it } from 'vitest'
import { FLAG } from '../types'
import { formatPeDisplay, formatScore, presetShort } from './format'

describe('formatPeDisplay', () => {
  it('归母亏损看 FLAG.LOSS；扣非有值时不跟归母亏损走', () => {
    expect(formatPeDisplay(null, FLAG.LOSS, 'cn_ep_ttm', null)).toBe('亏损')
    expect(formatPeDisplay(8.5, FLAG.LOSS, 'cn_ep_ded_ttm', 55)).toBe('8.5')
  })

  it('扣非：display 空且 pct 有值 → 亏损；两边都空 → —', () => {
    expect(formatPeDisplay(null, 0, 'cn_ep_ded_ttm', 30)).toBe('亏损')
    expect(formatPeDisplay(null, 0, 'cn_ep_ded_ttm', null)).toBe('—')
    expect(formatPeDisplay(42, 0, 'cn_ep_ttm', 20)).toBe('42')
  })
})

describe('formatScore / presetShort', () => {
  it('预设分保留一位小数', () => {
    expect(formatScore(95.1)).toBe('95.1')
    expect(formatScore(100)).toBe('100.0')
    expect(formatScore(null)).toBe('—')
  })

  it('短名缺失时回退 label', () => {
    expect(presetShort({ short: '双惊喜', label: '盈余 + 营收惊喜' })).toBe('双惊喜')
    expect(presetShort({ short: '', label: '高股息' })).toBe('高股息')
    expect(presetShort({ short: '   ', label: '高股息' })).toBe('高股息')
  })
})
