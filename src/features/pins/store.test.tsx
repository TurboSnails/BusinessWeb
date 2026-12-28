import { afterEach, describe, expect, it } from 'vitest'
import { PIN_LIMIT, PINS_KEY, pinLabel, removePin, togglePin } from './store'

const saved = () => JSON.parse(localStorage.getItem(PINS_KEY) ?? '[]') as Array<{ path: string; label: string }>
afterEach(() => localStorage.clear())

describe('常用', () => {
  it('放进去、再点一次拿出来', () => {
    expect(togglePin({ path: '/dcf', label: '算内在价值' })).toBe('added')
    expect(saved()).toEqual([{ path: '/dcf', label: '算内在价值' }])
    expect(togglePin({ path: '/dcf', label: '算内在价值' })).toBe('removed')
    expect(saved()).toEqual([])
  })
  it('放满以后不再收，旧的都还在', () => {
    for (let i = 0; i < PIN_LIMIT; i++) togglePin({ path: `/p${i}`, label: `页面${i}` })
    expect(togglePin({ path: '/more', label: '多出来的' })).toBe('full')
    expect(saved()).toHaveLength(PIN_LIMIT)
    removePin('/p0')
    expect(togglePin({ path: '/more', label: '多出来的' })).toBe('added')
  })
  it('存的内容坏了就当没有；站外地址不收', () => {
    localStorage.setItem(PINS_KEY, '{坏')
    expect(togglePin({ path: '/a', label: '甲' })).toBe('added')
    localStorage.setItem(PINS_KEY, JSON.stringify([{ path: '//evil.example', label: 'x' }, { path: '/b', label: '乙' }]))
    togglePin({ path: '/c', label: '丙' })
    expect(saved().map(p => p.path)).toEqual(['/b', '/c'])
  })
  it('名字：登记过的页面用站内短名，其余用浏览器标题去掉站名', () => {
    expect(pinLabel('/candidates', '随便｜Live')).not.toContain('Live')
    expect(pinLabel('/research-notes/us/NVDA', '英伟达｜Live')).toBe('英伟达')
  })
})
