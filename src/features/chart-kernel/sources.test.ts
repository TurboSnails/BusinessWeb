import { describe, expect, it } from 'vitest'
import { COMPARE_PENDING_NOTE, NEW_SURFACE, compareAllowed, newSurfaceAllowed } from './sources'

describe('新入口开关（design 第 1.1 节）', () => {
  it('默认全部关闭：没有任何市场的来源过许可门槛', () => {
    for (const m of ['us', 'cn', 'hk'] as const) {
      expect(NEW_SURFACE[m]).toEqual({ standalonePage: false, compare: false })
      expect(newSurfaceAllowed(m, 'standalonePage')).toBe(false)
      expect(newSurfaceAllowed(m, 'compare')).toBe(false)
    }
    expect(compareAllowed(['us', 'us'])).toBe(false)
    expect(compareAllowed([])).toBe(false)
    expect(COMPARE_PENDING_NOTE).toBe('叠加比较待行情数据许可确认后开放')
  })

  it('开关对象不可在运行时改写', () => {
    expect(Object.isFrozen(NEW_SURFACE)).toBe(true)
    expect(Object.isFrozen(NEW_SURFACE.us)).toBe(true)
  })
})
