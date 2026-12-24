import { describe, expect, it } from 'vitest'
import table from '../../../public/data/jixing-table.json'
import global from '../../../public/data/jixing-global.json'
import { PICKS, valuationPlain } from './valuationPlain'

const T = (o: Record<string, number | null>) => ({ rows: Object.entries(o).map(([code, pePct]) => ({ code, pePct })) })
const G = (spx: number | null, hsi: number | null) => ({ hk: { rows: [{ key: 'hsi', valPct: hsi }] }, global: { rows: [{ key: 'spx_cape', valPct: spx }] } })

describe('valuationPlain', () => {
  it('七成以上算偏贵、三成以下算便宜，两份数据的单位各自换算', () => {
    const { title, rows } = valuationPlain(T({ '000300': 0.48, '000905': 0.7, '399006': 0.038, H30269: 0.3 }), G(85.4, 68.6))
    expect(title).toBe('现在便宜的：创业板指、红利低波；偏贵的：标普 500、中证 500')
    expect(rows.map(r => [r.label, r.word, r.tone])).toEqual([
      ['标普 500', '偏贵，比 10 年里 85% 的时候贵', 'bad'], ['沪深 300', '一般，比 10 年里 48% 的时候贵', 'mid'],
      ['中证 500', '偏贵，比 10 年里 70% 的时候贵', 'bad'], ['创业板指', '便宜，比 10 年里 4% 的时候贵', 'good'],
      ['红利低波', '便宜，比 10 年里 30% 的时候贵', 'good'], ['恒生指数', '一般，比 5 年里 69% 的时候贵', 'mid'],
    ])
  })
  it('缺数据写没有数据，不当成便宜', () => {
    expect(valuationPlain(null, null)).toMatchObject({ title: '估值数据没到齐，先不下结论' })
    const { title, rows } = valuationPlain(T({ '000300': null }), G(50, null))
    expect(title).toBe('现在没有明显便宜的')
    expect(rows.filter(r => r.tone === 'missing')).toHaveLength(5)
  })
  it('六个指数的代码在两份数据里都还在（改名或下架会先在这里报）', () => {
    const keys = [...table.rows.map(r => r.code), ...global.hk.rows.map(r => r.key), ...global.global.rows.map(r => r.key)]
    expect(PICKS.filter(p => !keys.includes(p.key))).toEqual([])
  })
})
