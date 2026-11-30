import { describe, expect, it } from 'vitest'
import { DASH, MINUS, displayMissing, fmtCompactCn, fmtMoney, fmtMultiple, fmtNum, fmtPct, formatPercent, formatPrice } from './format'

describe('formatPrice', () => {
  it.each([
    [1234567.89, '1,234,567.89'],
    [12, '12.00'],
    [12.5, '12.50'],
    [12.345, '12.35'],
    [999.999, '1,000.00'],
    [-1234.567, '-1,234.57'],
    [0, '0.00'],
    [-0, '-0.00'],
    [0.001, '0.00'],
    [Number.NaN, 'NaN'],
    [Number.POSITIVE_INFINITY, '∞'],
    [Number.NEGATIVE_INFINITY, '-∞'],
  ])('formats %s with grouping and two decimal places as %s', (price, expected) => {
    expect(formatPrice(price)).toBe(expected)
  })

  it.each(['AAPL', 'ETH-USD', 'btc-usd', 'BTC-USD ', ''])(
    'retains two decimal places for symbol %j',
    symbol => {
      expect(formatPrice(1234.5, symbol)).toBe('1,234.50')
    },
  )

  it.each([
    [1234567.49, '1,234,567'],
    [1234.5, '1,235'],
    [999.5, '1,000'],
    [12, '12'],
    [-1234.5, '-1,235'],
    [0, '0'],
    [-0, '-0'],
    [0.49, '0'],
    [Number.NaN, 'NaN'],
    [Number.POSITIVE_INFINITY, '∞'],
    [Number.NEGATIVE_INFINITY, '-∞'],
  ])('formats BTC-USD price %s without decimal places as %s', (price, expected) => {
    expect(formatPrice(price, 'BTC-USD')).toBe(expected)
  })
})

describe('formatPercent', () => {
  it.each([
    [12, '+12.00%'],
    [12.5, '+12.50%'],
    [12.345, '+12.35%'],
    [-12.345, '-12.35%'],
    [0, '+0.00%'],
    [-0, '+0.00%'],
    [0.001, '+0.00%'],
    [-0.001, '-0.00%'],
    [0.125, '+0.13%'],
    [1234.5, '+1234.50%'],
    [Number.NaN, 'NaN%'],
    [Number.POSITIVE_INFINITY, '+Infinity%'],
    [Number.NEGATIVE_INFINITY, '-Infinity%'],
  ])('formats %s with a sign and two decimal places as %s', (percent, expected) => {
    expect(formatPercent(percent)).toBe(expected)
  })
})

describe('formatPercent 符号', () => {
  it('负数不出现「+-」', () => {
    expect(formatPercent(-0.9)).toBe('-0.90%')
    expect(formatPercent(1.84)).toBe('+1.84%')
    expect(formatPercent(0)).toBe('+0.00%')
  })
})

describe('displayMissing', () => {
  it.each([
    ['FCF [MISSING]', 'FCF 未取得'],
    ['[MISSING]；[MISSING]', '未取得；未取得'],
    ['PE 5.5×', 'PE 5.5×'],
    ['', ''],
  ])('replaces the placeholder in %j', (input, expected) => {
    expect(displayMissing(input)).toBe(expected)
  })
})

describe('统一格式 fmt*（7.6）', () => {
  it('负号统一 U+2212，四舍五入后为 0 不带符号', () => {
    expect(MINUS).toBe('\u2212')
    expect(fmtNum(-1.234)).toBe('−1.23')
    expect(fmtNum(-0.001)).toBe('0.00')
    expect(fmtNum(0.004, { signed: true })).toBe('0.00')
    expect(fmtNum(1.5, { signed: true, digits: 1 })).toBe('+1.5')
    expect(fmtNum(1234567.891, { group: true })).toBe('1,234,567.89')
    expect(fmtNum(12.5, { digits: 4, trim: true })).toBe('12.5')
  })

  it('缺数据统一「—」，可改写法', () => {
    for (const v of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(fmtNum(v)).toBe(DASH)
      expect(fmtPct(v)).toBe(DASH)
      expect(fmtMoney(v)).toBe(DASH)
      expect(fmtMultiple(v)).toBe(DASH)
      expect(fmtCompactCn(v)).toBe(DASH)
    }
    expect(fmtPct(null, { missing: '缺失' })).toBe('缺失')
  })

  it('百分比：默认 1 位；比例输入乘 100；比例类整数', () => {
    expect(fmtPct(12.345)).toBe('12.3%')
    expect(fmtPct(-3.21, { signed: true })).toBe('−3.2%')
    expect(fmtPct(0.123, { ratio: true, digits: 0, signed: true })).toBe('+12%')
    expect(fmtPct(-0.004, { ratio: true, digits: 0, signed: true })).toBe('0%')
    expect(fmtPct(-0.25, { ratio: true, digits: 0 })).toBe('−25%')
  })

  it('金额：符号在负号之后，默认 2 位千分位', () => {
    expect(fmtMoney(1234.5, { symbol: '$' })).toBe('$1,234.50')
    expect(fmtMoney(-3.456, { symbol: 'HK$' })).toBe('−HK$3.46')
    expect(fmtMoney(12, { symbol: 'USD ', trim: true })).toBe('USD 12')
    expect(fmtMoney(5, { symbol: '$', signed: true })).toBe('+$5.00')
  })

  it('倍数与大额', () => {
    expect(fmtMultiple(15.26)).toBe('15.3×')
    expect(fmtCompactCn(-2.5e8, { symbol: '$' })).toBe('−$2.5 亿')
    expect(fmtCompactCn(3.2e12)).toBe('3.20 万亿')
    expect(fmtCompactCn(45e10)).toBe('4500 亿')
    expect(fmtCompactCn(56789)).toBe('6 万')
    expect(fmtCompactCn(999)).toBe('999')
  })
})
