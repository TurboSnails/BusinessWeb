import { expect, it } from 'vitest'
import { realRegistry } from '../research-registry/realRegistry.fixture'
import { IN_PLAN } from '../strategy-lab/data/plan-use'
import { rankingIssue } from '../strategy-lab/ranking-evidence'
import { ownerIssues, ownerRankSources } from './ownerEvidence'

const { rows } = realRegistry
const ok = { plan: null, broad: null, posture: null }
it('模拟配置、研究库及方案复核使用同一组依据，不因非关联登记的变化暂停', () => {
  expect(Object.keys(ownerRankSources).sort()).toEqual([...IN_PLAN].sort())
  expect(ownerIssues(rows)).toEqual(ok)
  expect(ownerIssues(rows.filter(r => r.id !== 'L-111'))).toEqual(ok)
  for (const key of ['L-004', 'L-007', 'L-010', 'L-014', 'L-015', 'L-028', 'L-056', 'L-078', 'L-086',
    'L-093', 'L-093#2', 'L-112', 'L-149', 'L-152', 'L-155', 'L-156', 'L-157', 'L-158']) {
    for (const inputs of [rows.filter(r => r.key !== key), rows.map(r => r.key === key ? { ...r, sourceSha256: undefined } : r)]) {
      const problem = ownerIssues(inputs).plan
      expect(problem, key).toContain(key)
      expect(rankingIssue('plan', inputs)).toBe(problem)
    }
  }
})
it('单项可独立核查，登记读取中或整体来源异常时停用全部判断', () => {
  const missingBroad = ownerIssues(rows.filter(r => r.key !== 'L-056'))
  expect(missingBroad.posture).toBeNull()
  expect(missingBroad.broad).toContain('L-056')
  const missingUs = ownerIssues(rows.filter(r => r.key !== 'L-007'))
  expect(missingUs.posture).toContain('L-007')
  expect(missingUs.broad).toBeNull()
  expect(ownerIssues(rows.filter(r => r.key !== 'L-093#2'))).toMatchObject({ broad: null, posture: null })
  expect(Object.values(ownerIssues(rows, '正在刷新'))).toEqual(['正在刷新', '正在刷新', '正在刷新'])
})
