import { describe, expect, it } from 'vitest'
import table from '../../../public/data/jixing-table.json'
import global from '../../../public/data/jixing-global.json'
import { PICKS, valuationPlain } from './valuationPlain'

const T = (o: Record<string, number | null>) => ({ rows: Object.entries(o).map(([code, pePct]) => ({ code, pePct })) })
const G = (spx: number | null, hsi: number | null) => ({ hk: { rows: [{ key: 'hsi', valPct: hsi }] }, global: { rows: [{ key: 'spx_cape', valPct: spx }] } })

describe('valuationPlain', () => {
  it('七成以上算偏贵、三成以下算便宜，两份数据的单位各自换算', () => {
    const { title, rows } = valuationPlain(T({ '000300': 0.48, '000905': 0.7, '399006': 0.038, H30269: 0.3 }), G(85.4, 68.6))
    expect(title).toBe('便宜的：创业板指、红利低波；偏贵的：标普 500、中证 500')
    expect(rows.map(r => [r.label, r.word, r.tone])).toEqual([
      ['标普 500', '偏贵\n近 10 年里，85% 的日子比现在便宜', 'bad'], ['沪深 300', '一般\n近 10 年里，48% 的日子比现在便宜', 'mid'],
      ['中证 500', '偏贵\n近 10 年里，70% 的日子比现在便宜', 'bad'], ['创业板指', '便宜\n近 10 年里，4% 的日子比现在便宜', 'good'],
      ['红利低波', '便宜\n近 10 年里，30% 的日子比现在便宜', 'good'], ['恒生指数', '一般\n近 5 年里，69% 的日子比现在便宜', 'mid'],
    ])
  })
  it('缺数据写没有数据，不当成便宜', () => {
    expect(valuationPlain(null, null)).toMatchObject({ title: '估值数据没到齐，先不下结论' })
    const { title, rows } = valuationPlain(T({ '000300': null }), G(50, null))
    expect(title).toBe('没有明显便宜的')
    expect(rows.filter(r => r.tone === 'missing')).toHaveLength(5)
  })
  it('六个指数的代码在两份数据里都还在（改名或下架会先在这里报）', () => {
    const keys = [...table.rows.map(r => r.code), ...global.hk.rows.map(r => r.key), ...global.global.rows.map(r => r.key)]
    expect(PICKS.filter(p => !keys.includes(p.key))).toEqual([])
  })
})

it('按每行自己的收盘日、估算标记和样本窗口说明结论', () => {
  const result = valuationPlain({ asOf: '2026-12-25', rows: [{ code: '000300', date: '2026-12-24', pePct: 0.48 }] }, {
    asOf: '2026-12-24',
    global: { rows: [{ key: 'spx_cape', date: '2026-12-23', estimated: true, continued: true, valPct: 87.1, window: { start: '2017-01-01' } }] },
    hk: { rows: [{ key: 'hsi', date: '2026-12-24', valPct: 68.6, window: { start: '2021-12-30' } }] },
  })
  expect(result.note).toContain('恒指按最近公布的全年利润算')
  expect(result.note).toContain('标普 500 按 12 月 23 日的估算值，沪深 300、恒生指数按 12 月 24 日收盘')
  expect(result.rows[0]).toMatchObject({ label: '标普 500', word: '偏贵\n近 10 年里，87% 的日子比现在便宜' })
  expect(result.rows.at(-1)?.word).toBe('一般\n近 5 年里，69% 的日子比现在便宜')
})
