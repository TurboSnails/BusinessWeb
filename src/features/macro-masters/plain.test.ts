import { expect, it } from 'vitest'
import { buildCycleView } from './cycleView'
import { mastersPlain } from './plain'
import type { CycleView, MasterTake, Reading } from './types'

const take = (slug: MasterTake['slug'], leans: MasterTake['items'][number]['lean'][], extra: Partial<MasterTake> = {}): MasterTake =>
  ({ slug, mode: 'checklist', headline: '', missing: '', items: leans.map(lean => ({ label: '', lean, basis: 'own', keys: [], text: '' })), ...extra })
const view = (masters: MasterTake[], id: CycleView['phase']['id'] = 'correction') => ({ ...buildCycleView({}), masters, phase: { ...buildCycleView({}).phase, id } })

it('只数条目：几条要小心、几条是好消息，只作方法参考的不进卡片', () => {
  const plain = mastersPlain(view([
    take('tudor-jones', ['caution', 'neutral'], { mode: 'rule', posture: 'defense' }),
    take('druckenmiller', ['caution', 'support', 'support']),
    take('dalio', ['neutral', 'neutral']),
    take('grantham', ['unknown']),
    take('soros', ['caution'], { mode: 'reference' }),
  ]))
  expect(plain.title).toBe('大师们看的数据，2 条要小心，2 条是好消息')
  expect(plain.rows.map(r => r.word)).toEqual(['公司赚钱还行，股价偏弱', '照他的规则，先不拿股票', '1 条要小心，2 条好消息', '都很一般', '暂时没有数据'])
  expect(plain.rows.some(r => r.id === 'soros')).toBe(false)
})

it('没有读数时不下结论', () => {
  const plain = mastersPlain(buildCycleView({}))
  expect(plain.rows[0].word).toBe('数据不够，先不下结论')
  expect(plain.rows.slice(1).every(r => r.word === '暂时没有数据')).toBe(true)
})

it('标普跌破 200 日均线时，琼斯那条说先不拿股票', () => {
  const spx = { key: 'spxVs200dma', label: '', value: -1, unit: '%', date: '2026-12-23', frequency: 'daily', stale: false } as unknown as Reading
  expect(mastersPlain(buildCycleView({ spxVs200dma: spx })).rows.find(r => r.id === 'tudor-jones')?.word).toBe('照他的规则，先不拿股票')
})
