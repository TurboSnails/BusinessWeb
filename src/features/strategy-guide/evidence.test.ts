import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
// @ts-expect-error 复用研究登记的 Node 解析器
import { buildRegistry } from '../../../scripts/lib/research-registry.mjs'
import type { RegistryRow } from '../research-registry/model'
import { decisionSources, evidenceIssues } from './evidence'

const source = (name: string) => readFileSync('docs/research/' + name, 'utf8')
const rows: RegistryRow[] = buildRegistry(source('LEDGER.md'), source('short-term-studies.csv'), { fileExists: existsSync }).rows
const change = (key: string, patch: Partial<RegistryRow>) => rows.map(r => r.key === key ? { ...r, ...patch } : r)

describe('按目标核对证据', () => {
  it('六个目标都能找到已核对的依据，缺一条就提示对应编号', () => {
    expect(Object.keys(decisionSources)).toHaveLength(6)
    for (const ids of Object.values(decisionSources)) {
      expect(evidenceIssues(rows, ids)).toEqual([])
      for (const id of ids) {
        const key = 'L-' + String(id).padStart(3, '0')
        expect(evidenceIssues(rows.filter(r => r.key !== key), ids)).toContain('缺少登记 ' + key)
      }
    }
  })
  it.each<[string, Partial<RegistryRow>]>([
    ['L-093', { sourceSha256: 'c'.repeat(64) }], ['L-093#2', { sourceSha256: undefined }],
    ['L-078', { conclusion: rows.find(r => r.key === 'L-078')!.conclusion + '更正' }],
    ['L-093#2', { verdict: '不通过' }], ['L-093#2', { verdict: '通过类' }],
    ['L-093', { conclusion: 'C1 不通过，C2 部分成立' }], ['L-093', { links: [] }],
    ['L-093', { market: '港股' }], ['L-093#2', { date: '2026-12-01' }],
    ['L-093#2', { warnings: ['异常'] }], ['L-157', { conclusion: '原结果撤回' }],
  ])('关键记录 %s 变化后不沿用原结论，即使标签更高', (key, patch) => {
    const ids = key === 'L-078' ? decisionSources.bear : decisionSources.bonds
    expect(evidenceIssues(change(key, patch), ids).join()).toContain(key)
  })
  it('只影响依赖该来源的目标，不能用重复行或其他前推顶替', () => {
    const stale = change('L-086', { verdict: '部分成立' })
    expect(evidenceIssues(stale, decisionSources.bear).join()).toContain('L-086')
    expect(evidenceIssues(stale, decisionSources.bonds)).toEqual([])
    const second = rows.find(r => r.key === 'L-093#2')!
    expect(evidenceIssues([...rows, { ...second, key: 'L-093#3' }], decisionSources.bonds)).toContain('L-093 编号异常重复')
    expect(evidenceIssues([...rows, second], decisionSources.bonds)).toContain('L-093 编号异常重复')
    expect(evidenceIssues(change('L-093#2', { links: rows.find(r => r.key === 'L-086')!.links }), decisionSources.bonds).join()).toContain('L-093#2')
  })
})
