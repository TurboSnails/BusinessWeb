import { describe, expect, it } from 'vitest'
import { toneClass } from './labels'

describe('toneClass', () => {
  it('攻守利好 / 利空用语义类 is-good / is-bad，不复用涨跌方向的 is-positive', () => {
    expect(toneClass('positive')).toBe('is-good')
    expect(toneClass('negative')).toBe('is-bad')
    expect(toneClass('caution')).toBe('is-caution')
    expect(toneClass('neutral')).toBe('is-neutral')
    expect(toneClass('unknown')).toBe('is-unknown')
  })
})
