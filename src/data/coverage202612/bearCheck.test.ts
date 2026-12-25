import { describe, expect, it } from 'vitest'
import { reviewedStudies } from './holdings'
import { bearCheck } from './bearCheck'

const studies = new Map((['cn', 'hk', 'us', 'adr'] as const)
  .flatMap(market => reviewedStudies(market)).map(study => [study.key, study]))

describe('12 月 26 日复核过的坏年景', () => {
  it('两轮查过的 72 只股票各占一行', () => {
    expect(bearCheck).toHaveLength(72)
    expect(new Set(bearCheck.map(row => row.key)).size).toBe(bearCheck.length)
  })

  it.each(bearCheck)('$key 的悲观盈利不超过上限', ({ key, ttm, worstDrop, floorDrop, maxBear }) => {
    const study = studies.get(key)
    expect(study?.model.method).toBe('PE')
    expect(ttm).toBeGreaterThan(0)
    expect(worstDrop ?? 0).toBeGreaterThanOrEqual(0)
    expect(worstDrop ?? 0).toBeLessThanOrEqual(0.5)
    expect(floorDrop).toBe(Math.max(0.1, (worstDrop ?? 0) / 2))
    expect(maxBear).toBeCloseTo(ttm * (1 - floorDrop), 10)
    expect(study!.model.cases[0].driver).toBeLessThanOrEqual(maxBear * 1.01)
  })

  it.each([
    ['adr:EDU', 2.8], ['hk:09901', 0.28],
    ['hk:02057', 10.6], ['adr:ZTO', 1.58],
    ['adr:INFY', 0.72],
  ] as const)('%s 还受经营假设约束', (key, ceiling) => {
    expect(studies.get(key)!.model.cases[0].driver).toBeLessThanOrEqual(ceiling)
  })

  it.each(['cn:300308', 'hk:03308'])('%s 倍数里只加可用现金', key => {
    const cases = studies.get(key)!.model.cases
    // 每档倍数取一位小数，先按同样精度计算上限。
    const operatingMultiples = [11, 16, 20]
    cases.forEach(({ driver, multiple }, index) => {
      const ceiling = Number((operatingMultiples[index] + 38.6 / driver).toFixed(1))
      expect(multiple).toBeLessThanOrEqual(ceiling)
    })
  })
})
