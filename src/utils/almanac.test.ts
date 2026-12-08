import { describe, expect, it } from 'vitest'
import { cnDate, greeting, solarTerm, termLabel } from './almanac'

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h)

describe('almanac', () => {
  it('中文日期带星期', () => {
    expect(cnDate(at(2026, 12, 8))).toBe('12 月 8 日 · 星期二')
  })

  it('按钟点问好，深夜劝睡', () => {
    expect(greeting(at(2026, 12, 8, 7)).hello).toBe('早上好。')
    expect(greeting(at(2026, 12, 8, 21)).hello).toBe('晚上好。')
    expect(greeting(at(2026, 12, 8, 2)).line).toMatch(/去睡/)
  })

  it.each([
    [2026, 12, 7, '大雪', 1],
    [2026, 12, 8, '大雪', 2],
    [2026, 12, 22, '冬至', 1],
    [2026, 12, 21, '大雪', 15],
    [2026, 2, 4, '立春', 1],
    [2024, 2, 4, '立春', 1],
    [2025, 12, 21, '冬至', 1],
    [2027, 1, 1, '冬至', 11],
    [2026, 6, 21, '夏至', 1],
  ])('%i-%i-%i 是%s第 %i 天', (y, m, d, name, day) => {
    expect(solarTerm(at(y, m, d))).toEqual({ name, day })
  })

  it('交节当天写「今日」，之后写第几天', () => {
    expect(termLabel({ name: '大雪', day: 1 })).toBe('今日大雪')
    expect(termLabel({ name: '大雪', day: 2 })).toBe('大雪第二天')
  })
})
