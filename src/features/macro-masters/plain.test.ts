import { expect, it } from 'vitest'
import { buildCycleView } from './cycleView'
import { crossPlain, dimensionsPlain, mastersPlain, nowPlain, regimePlain, scenariosPlain } from './plain'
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
  expect(plain.title).toBe('大师们看的数据，1 条要小心，2 条是好消息')
  expect(plain.rows.map(r => r.word)).toEqual(['公司赚钱还行，股价低于近 200 日均价', '照他的规则，先不拿股票', '1 条要小心，2 条好消息', '都很一般', '暂时没有数据'])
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

it('各块的一句话只复述已经算好的结果；没有数据时明说', () => {
  const empty = buildCycleView({})
  expect(nowPlain(empty)).toBe('数据不够，先不下结论。')
  expect(nowPlain({ ...empty, posture: { ...empty.posture, value: 'defense' }, phase: { ...empty.phase, id: 'correction' } })).toBe('公司赚钱还行，股价低于近 200 日均价。照他们的方法，短时间里要小心一点。')
  expect(dimensionsPlain(empty.dimensions)).toBe(`${empty.dimensions.length} 个方面里，${empty.dimensions.length} 个没有数据。`)
  type Cross = Parameters<typeof crossPlain>[0]
  expect(crossPlain({ riskOn: 3, riskOff: 2, flat: 1 } as Cross)).toBe('看了 6 样东西：3 样说明大家敢冒险，2 样说明大家在躲，1 样没动静。')
  expect(crossPlain({ riskOn: 0, riskOff: 0, flat: 0 } as Cross)).toBe('数据不够，先不下结论。')
  type Regime = Parameters<typeof regimePlain>
  expect(regimePlain({ id: 'overheat' } as Regime[0], { probit: { value: 14.2 } } as Regime[1])).toBe('经济在变好，物价涨得更快了。模型估计，一年后经济衰退的可能约 14%。')
  expect(regimePlain({ id: 'unknown' } as Regime[0], {} as Regime[1])).toBe('数据不够，先不下结论。')
  expect(scenariosPlain([{ id: 'soft', checks: [{ text: '', holds: true }, { text: '', holds: null }] }] as Parameters<typeof scenariosPlain>[0])).toBe('「经济平稳」2 条里对上 1 条。')
})
