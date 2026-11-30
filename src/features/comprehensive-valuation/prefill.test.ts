import { describe, expect, it } from 'vitest'
import { parseCompanyPrefill } from './prefill'

describe('parseCompanyPrefill', () => {
  it('无参数返回 null', () => {
    expect(parseCompanyPrefill(null, null)).toBeNull()
    expect(parseCompanyPrefill('', '')).toBeNull()
    expect(parseCompanyPrefill('  ', '  ')).toBeNull()
  })

  it('有效 market + code 预填公司与币种；港股补齐 5 位', () => {
    expect(parseCompanyPrefill('hk', '700')).toEqual({
      ok: true,
      market: 'hk',
      code: '00700',
      company: '港股 00700',
      currency: 'HKD',
    })
    expect(parseCompanyPrefill('ndx', 'PDD')).toEqual({
      ok: true,
      market: 'ndx',
      code: 'PDD',
      company: '纳指100 PDD',
      currency: 'USD',
    })
    expect(parseCompanyPrefill('cn', '600519')).toEqual({
      ok: true,
      market: 'cn',
      code: '600519',
      company: 'A股 600519',
      currency: 'CNY',
    })
  })

  it('无效 market / 无法识别的代码 → 提示', () => {
    expect(parseCompanyPrefill('xx', 'AAPL')).toEqual({
      ok: false,
      notice: '链接参数无效：需要 market（cn / hk / us / adr / ndx）与 code。已打开空白页。',
    })
    expect(parseCompanyPrefill('cn', '')).toMatchObject({ ok: false })
    expect(parseCompanyPrefill('cn', '1')).toEqual({
      ok: false,
      notice: '无法识别 cn:1，已打开空白页。',
    })
  })
})
