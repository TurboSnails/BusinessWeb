import { describe, expect, it } from 'vitest'
import type { RegistryRow } from '../research-registry/model'
import { realRegistry } from '../research-registry/realRegistry.fixture'
import { RANKING } from './data/strategy-ranking'
import { rankingIssue } from './ranking-evidence'

const { rows } = realRegistry
const update = (key: string, patch: Partial<RegistryRow>) =>
  rows.map(row => row.key === key ? { ...row, ...patch } : row)
const remove = (key: string) => rows.filter(row => row.key !== key)

describe('研究库排名与模拟方案的登记依据', () => {
  const ids = [...RANKING.map(rank => rank.id), 'l146', 'l147', 'plan', 'example-plan']

  it.each(ids)('%s 核对当前登记，缺少登记时暂停', id => {
    expect(rankingIssue(id, rows)).toBeNull()
    expect(rankingIssue(id, [])).toContain('缺少登记')
  })

  it.each([
    ['l004', 'L-003'],
    ['l093', 'L-093#2'],
    ['l093', 'L-108'],
    ['l098', 'L-128'],
    ['l098', 'L-111'],
    ['l141', 'L-141'],
    ['l152', 'L-155'],
    ['l152', 'L-156'],
    ['sellmay', 'L-133'],
    ['factors', 'L-038'],
    ['l146', 'L-146'],
    ['l147', 'L-147'],
    ['plan', 'L-157'],
    ['plan', 'L-093#2'],
    ['example-plan', 'L-113'],
  ])('%s 在 %s 缺失或原登记更换时暂停', (id, key) => {
    expect(rankingIssue(id, remove(key))).toContain(key)
    const original = rows.find(row => row.key === key)!
    for (const patch of [{ conclusion: original.conclusion + '。更正。' }, { sourceSha256: undefined }, { warnings: ['待核对'] }]) {
      expect(rankingIssue(id, update(key, patch))).toContain(key)
    }
  })

  it('不让其他市场、另一项组合或历史示例的变动牵连当前模拟方案', () => {
    expect(rankingIssue('l098', remove('L-093#2'))).toBeNull()
    expect(rankingIssue('l146', remove('L-147'))).toBeNull()
    expect(rankingIssue('l147', remove('L-146'))).toBeNull()
    expect(rankingIssue('plan', remove('L-113'))).toBeNull()
    expect(rankingIssue('l117', remove('L-125'))).toBeNull()
  })

  it('重复、调换或伪造登记键无法替代原登记', () => {
    const original = rows.find(row => row.key === 'L-093#2')!
    expect(rankingIssue('l093', [...rows, original])).toContain('编号异常重复')
    expect(rankingIssue('l093', [...remove(original.key), { ...original, key: 'L-093#3' }])).toContain('编号异常重复')
    expect(rankingIssue('l093', update('L-093#2', { verdict: '通过类' }))).toContain('L-093#2')
    expect(rankingIssue('unknown', rows)).toContain('尚未核对')
    expect(rankingIssue('constructor', rows)).toContain('尚未核对')
  })
})
