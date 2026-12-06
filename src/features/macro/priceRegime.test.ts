import { describe, expect, it } from 'vitest'
import { priceRegime, type Close } from './priceRegime'

const series = (closes: number[]): Close[] => closes.map((close, i) => ({ date: `2020-01-${String(i + 1).padStart(2, '0')}`, close }))

describe('20% 规则的价格阶段', () => {
  it('从未走出 20% 的波动时不下结论', () => {
    expect(priceRegime(series([100, 110, 95, 105, 112]))).toBeNull()
    expect(priceRegime(series([100]))).toBeNull()
  })

  it('先涨 20% 记为上行段，起点是此前最低点；回落不足 20% 仍在上行段', () => {
    const r = priceRegime(series([100, 90, 100, 108, 120, 100]))!
    expect(r.regime).toBe('up')
    expect(r.start).toEqual({ date: '2020-01-02', close: 90, kind: 'trough', confirmedAt: '2020-01-04' })
    expect(r.extreme.close).toBe(120)
    expect(r.fromExtreme).toBeCloseTo(-16.667, 2)
    expect(r.sinceStart).toBeCloseTo(11.111, 2)
    expect(r.flipLevel).toBeCloseTo(96)
    expect(r.weeks).toBe(4)
  })

  it('自高点回落 20% 转入下行段，转折点记在高点而不是确认的那一周', () => {
    const r = priceRegime(series([100, 90, 120, 130, 110, 104, 100]))!
    expect(r.regime).toBe('down')
    expect(r.start).toMatchObject({ date: '2020-01-04', close: 130, kind: 'peak', confirmedAt: '2020-01-06' })
    expect(r.turns.map(t => t.kind)).toEqual(['trough', 'peak'])
    expect(r.extreme.close).toBe(100)
    expect(r.flipLevel).toBeCloseTo(120)
  })

  it('下行段自低点反弹 20% 再转回上行段', () => {
    const r = priceRegime(series([100, 75, 80, 70, 84, 90]))!
    expect(r.regime).toBe('up')
    expect(r.start).toMatchObject({ close: 70, kind: 'trough' })
    expect(r.turns.map(t => `${t.kind}:${t.close}`)).toEqual(['peak:100', 'trough:70'])
  })

  it('忽略非正数与非数字的收盘', () => {
    const r = priceRegime([...series([100, 80]), { date: '2020-02-01', close: Number.NaN }, { date: '2020-02-02', close: 0 }])!
    expect(r.regime).toBe('down')
    expect(r.last.close).toBe(80)
  })
})
