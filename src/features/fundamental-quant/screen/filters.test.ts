import { describe, expect, it } from 'vitest'
import { FLAG } from '../types'
import { SCREEN_MINI } from './__fixtures__/screen-mini'
import { applyScreenFilters, DEFAULT_FILTERS, parseScreenFilters, writeScreenFilters } from './filters'
import { expandRows } from './rows'

describe('screen filters', () => {
  const rows = expandRows(SCREEN_MINI)

  it('默认主口径 + 前 20%', () => {
    const out = applyScreenFilters(rows, DEFAULT_FILTERS)
    expect(out.map(r => r.code).sort()).toEqual(['300750', '600519'])
  })

  it('全部 + 含池外/最小 30% 显示亏损与缺失行', () => {
    const out = applyScreenFilters(rows, {
      ...DEFAULT_FILTERS,
      list: 'all',
      showOut: true,
      showMin30: true,
    })
    expect(out.some(r => (r.flags & FLAG.LOSS) !== 0)).toBe(true)
    expect(out.some(r => r.mcap == null)).toBe(true)
  })

  it('同分保留研究引擎的名次，不按代码重排名单', () => {
    const tied = applyScreenFilters(rows, DEFAULT_FILTERS).map(row => ({
      ...row, scores: { ...row.scores, cn_multi4: 99 }, ranks: { ...row.ranks, cn_multi4: row.code === '600519' ? 1 : 2 },
    }))
    expect(applyScreenFilters(tied, DEFAULT_FILTERS).map(r => r.code)).toEqual(['600519', '300750'])
    expect(applyScreenFilters(tied, { ...DEFAULT_FILTERS, dir: 'asc' }).map(r => r.code)).toEqual(['300750', '600519'])
  })

  it('parse / write 往返', () => {
    const params = new URLSearchParams('preset=cn_vqs&list=all&out=1&sq=茅台&exFin=1&f8=5&researched=1')
    const filters = parseScreenFilters(params, SCREEN_MINI.presets.map(p => p.key))
    expect(filters.preset).toBe('cn_vqs')
    expect(filters.showOut).toBe(true)
    expect(filters.excludeFin).toBe(true)
    expect(filters.f8Min).toBe(5)
    expect(filters.researchedOnly).toBe(true)
    const written = writeScreenFilters(new URLSearchParams('tab=screen&from=x'), filters)
    expect(written.get('preset')).toBe('cn_vqs')
    expect(written.get('list')).toBe('all')
    expect(written.get('out')).toBe('1')
    expect(written.get('researched')).toBe('1')
    expect(written.get('from')).toBe('x')
  })

  it('?tier=0 自动打开含最小 30%', () => {
    const filters = parseScreenFilters(new URLSearchParams('tier=0'), SCREEN_MINI.presets.map(p => p.key))
    expect(filters.sizeTier).toBe('0')
    expect(filters.showMin30).toBe(true)
  })

  it('只看有研究的按代码集合过滤', () => {
    const out = applyScreenFilters(rows, {
      ...DEFAULT_FILTERS,
      list: 'all',
      researchedOnly: true,
    }, { researchedCodes: new Set(['600519']) })
    expect(out.map(r => r.code)).toEqual(['600519'])
  })
})
