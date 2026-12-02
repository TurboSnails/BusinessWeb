import { describe, expect, it } from 'vitest'
import { researchKeysOf } from '../features/candidates/identity'
import { lynchFor, lynchKeysOf, type LynchInfo } from './companies'

const ly = (t: string): LynchInfo => ({ t, r: '中', w: [], f: [], m: null })

describe('lynchKeysOf / lynchFor：与 researchKeysOf 同一套旧键回退', () => {
  it('委托 researchKeysOf：美股三分组互通、港股补 5 位', () => {
    expect(lynchKeysOf({ market: 'ndx', code: 'ARM' })).toEqual(researchKeysOf({ market: 'ndx', code: 'ARM' }))
    expect(lynchKeysOf({ market: 'us', code: 'NVDA' })).toEqual(researchKeysOf({ market: 'us', code: 'NVDA' }))
    expect(lynchKeysOf({ market: 'adr', code: 'SOFI' })).toEqual(researchKeysOf({ market: 'adr', code: 'SOFI' }))
    expect(lynchKeysOf({ market: 'hk', code: '700' })).toEqual(researchKeysOf({ market: 'hk', code: '700' }))
    expect(lynchKeysOf({ market: 'cn', code: '600519' })).toEqual(['cn:600519'])
  })

  it('结果不变：ndx 查 RKLB、任意美股分组查 adr:SOFI / adr:ARM、港股 700 查到 00700', () => {
    const lynch: Record<string, LynchInfo> = {
      'ndx:RKLB': ly('快速增长型'),
      'adr:SOFI': ly('快速增长型'),
      'adr:ARM': ly('快速增长型'),
      'us:NVDA': ly('快速增长型'),
      'hk:00700': ly('快速增长型'),
    }
    expect(lynchFor(lynch, { market: 'ndx', code: 'RKLB' })?.t).toBe('快速增长型')
    expect(lynchFor(lynch, { market: 'us', code: 'SOFI' })?.t).toBe('快速增长型')
    expect(lynchFor(lynch, { market: 'ndx', code: 'SOFI' })?.t).toBe('快速增长型')
    expect(lynchFor(lynch, { market: 'us', code: 'ARM' })?.t).toBe('快速增长型')
    expect(lynchFor(lynch, { market: 'ndx', code: 'ARM' })?.t).toBe('快速增长型')
    expect(lynchFor(lynch, { market: 'us', code: 'NVDA' })?.t).toBe('快速增长型')
    expect(lynchFor(lynch, { market: 'hk', code: '700' })?.t).toBe('快速增长型')
    expect(lynchFor(lynch, { market: 'cn', code: '600519' })).toBeUndefined()
  })
})
