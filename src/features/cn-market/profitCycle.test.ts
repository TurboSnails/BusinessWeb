import { describe, expect, it } from 'vitest'
import { profitCycle } from './profitCycle'

describe('profitCycle', () => {
  it('pairs the latest month where both readings exist', () => {
    const r = profitCycle([['2026-10-31', 2.9], ['2026-11-30', 1.4]], [['2026-10-30', -6.92], ['2026-11-30', -8.19], ['2026-12-16', -9.43]])
    expect(r).toEqual({ month: '2026-11', ppiChange6: 1.4, epsYoy: -8.19, phase: '修复早期', downturn: false })
  })
  it('falls back to an earlier month when the newest PPI month has no earnings reading', () => {
    const r = profitCycle([['2026-10-31', -0.5], ['2026-11-30', 1]], [['2026-10-30', -2]])
    expect(r?.month).toBe('2026-10')
    expect(r?.phase).toBe('盈利下行')
    expect(r?.downturn).toBe(true)
  })
  it('labels the four phases and treats zero as not falling', () => {
    expect(profitCycle([['2026-01-31', 1]], [['2026-01-30', 1]])?.phase).toBe('盈利扩张')
    expect(profitCycle([['2026-01-31', -1]], [['2026-01-30', 1]])?.phase).toBe('盈利见顶')
    expect(profitCycle([['2026-01-31', 0]], [['2026-01-30', -1]])?.downturn).toBe(false)
    expect(profitCycle([], [])).toBeUndefined()
  })
})
