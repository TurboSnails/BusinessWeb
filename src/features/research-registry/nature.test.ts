import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
// @ts-expect-error 共用的 Node 解析器没有 TypeScript 声明
import { buildRegistry } from '../../../scripts/lib/research-registry.mjs'
import { reviewNatures, reviewStagedFindings } from './nature'
import { auditedGroups, auditedStages } from './nature-audit'
import { candidateReviews, reportBase } from './candidateReviews'
import type { RegistryRow } from './model'

const { rows, texts } = buildRegistry(readFileSync('docs/research/LEDGER.md', 'utf8'),
  readFileSync('docs/research/short-term-studies.csv', 'utf8'), { fileExists: existsSync }) as { rows: RegistryRow[]; texts: Record<string, string> }
const audit = rows.find(row => row.key === 'L-014')!
const shortAudit = rows.find(row => row.key === 'L-178')!

describe('研究登记未归类性质', () => {
  it('按登记口径区分性质，保留逐候选的差异', () => {
    const reviews = reviewNatures(rows, texts)
    expect(reviews.get('L-014')?.nature).toBe('复核或描述')
    expect(reviews.get('L-178')).toEqual({ nature: '复核或描述', reason: '短线明细记零确认、零新增候选。' })
    expect(reviews.get('L-132')).toEqual({ nature: '探索', reason: '确认预算已用完，原文只按探索处理。' })
    expect(reviews.get('L-127')).toEqual({ nature: '撤回或停止', reason: '冻结后仅一个区域满足数据质量门槛，按方案未计算收益。' })
    expect(reviews.get('L-157')?.nature).toBe('审计含探索')
    expect(reviews.get('L-038')?.nature).toBe('分项判定')
    expect(reviews.get('L-038')?.reason).toContain('K3 不通过')
    expect(reviews.get('L-144')?.reason).toContain('H3 无法判定')
    expect(reviews.get('L-163')).toMatchObject({ nature: '复核或描述', reason: expect.stringContaining('事后诊断') })
    expect(reviews.get('L-191')).toMatchObject({ nature: '复核或描述', reason: expect.stringContaining('参照组') })
    expect(reviews.get('L-208')).toMatchObject({ nature: '复核或描述', reason: expect.stringContaining('零新规则') })
    expect(reviews.has('L-207')).toBe(false)
  })

  it('摘要、日期、结论全文有变动，或出现重复、警告与新记录时回到待复核', () => {
    const fresh: RegistryRow = { ...audit, key: 'L-999', id: 'L-999' }
    const amended = [
      [{ ...audit, conclusion: '变更' }],
      [{ ...audit, date: '2026-11-26' }],
      [{ ...audit, warnings: ['登记格式异常'] }],
      [audit, { ...audit, key: 'L-014#2', verdict: '不通过' as const }],
      [fresh],
    ]
    for (const variant of amended) {
      expect(reviewNatures(variant, null).get(variant[0].key)?.nature).toBe('待复核')
    }
    expect(reviewNatures([audit], { [audit.key]: `${texts[audit.key]} 后记` }).get(audit.key)?.reason).toContain('全文有变动')
  })

  it('逐行核对来源，有变动或缺失时只让对应项回到待复核', () => {
    const updated = reviewNatures([audit, { ...shortAudit, sourceSha256: 'b'.repeat(64) }], null)
    expect(updated.get(audit.key)?.nature).toBe('复核或描述')
    expect(updated.get(shortAudit.key)?.nature).toBe('待复核')
    expect(reviewNatures([{ ...audit, sourceSha256: undefined }], texts).get(audit.key)?.nature).toBe('待复核')
  })

  it('保留候选原判和待核问题，对照组别不替代正式确认', () => {
    const reviews = reviewNatures(rows, texts)
    const parts = (key: string) => reviews.get(key)?.breakdown?.parts
    expect([...reviews].filter(([, review]) => review.breakdown)).toHaveLength(13)
    expect(parts('L-038')?.map(([, verdict]) => verdict)).toEqual(['方向一致、证据不足', '方向一致、证据不足', '不通过，撤下'])
    expect(parts('L-144')?.map(([, verdict]) => verdict)).toEqual(['不通过', '不通过', '无法判定'])
    expect(parts('L-041')?.map(([, verdict]) => verdict)).toEqual(['不稳定', '不通过', '仅作探索'])
    expect(parts('L-071')?.at(-1)?.[1]).toBe('仅作探索')
    expect(parts('L-012')?.[0]?.[1]).toContain('不可直接执行')
    for (const key of ['L-007', 'L-009']) {
      expect(reviews.get(key)?.nature).toBe('待复核')
      expect(reviews.get(key)?.reason).toContain('先后')
    }
    for (const key of ['L-144', 'L-146', 'L-147']) expect(reviews.get(key)?.nature).toBe('探索')
  })

  it('完整登记或摘要变化时不再展示旧分项说明', () => {
    const r = rows.find(r => r.key === 'L-038')!
    for (const variant of [[{ ...r, sourceSha256: 'b'.repeat(64) }], [r, { ...r, key: 'L-038#2' }], [{ ...r, verdict: '不通过' as const }]]) {
      expect(reviewNatures(variant, null).get(r.key)?.breakdown).toBeUndefined()
    }
    expect(reviewNatures([r], { [r.key]: '改判' }).get(r.key)?.breakdown).toBeUndefined()
  })

  it('分项明细均有可追溯的报告，清单无遗漏或额外编号', () => {
    expect(reportBase).toMatch(/\/blob\/[a-f0-9]{40}\/docs\/research\/$/)
    expect(Object.keys(candidateReviews).sort()).toEqual([...auditedGroups.byItem, ...auditedStages].map(([key]) => key).sort())
    for (const { report, parts, references = [] } of Object.values(candidateReviews)) {
      expect(parts.length).toBeGreaterThan(1)
      expect(new Set(parts.map(([name]) => name)).size).toBe(parts.length)
      for (const path of [report, ...references.map(([, path]) => path)]) {
        expect(path).not.toContain('..')
        expect(existsSync('docs/research/' + path), path).toBe(true)
      }
    }
  })

  it('核对 L-042 的历史和后续确认分项，来源有变化时停用旧审阅', () => {
    const style = rows.find(row => row.key === 'L-042')!
    expect(style.verdict).toBe('部分成立')
    expect(reviewNatures(rows, texts).has(style.key)).toBe(false)
    const review = reviewStagedFindings(rows, texts).get(style.key)
    expect(review?.breakdown?.parts.map(([, outcome]) => outcome))
      .toEqual(['通过', '通过', '方向一致，幅度不足', '登记判为锁箱确认'])
    expect(review?.reason).toContain('相关风格 ETF 的部分同期收益已在雷达展示')
    expect(reviewStagedFindings(rows, null).get(style.key)).toEqual(review)

    for (const variant of [[{ ...style, sourceSha256: 'b'.repeat(64) }], [style, { ...style, key: 'L-042#2' }]]) {
      expect(reviewStagedFindings(variant, null).get(style.key)).toMatchObject({ nature: '待复核' })
      expect(reviewStagedFindings(variant, null).get(style.key)?.breakdown).toBeUndefined()
    }
    expect(reviewStagedFindings([style], { [style.key]: '改判' }).get(style.key)).toMatchObject({ nature: '待复核' })
  })

  it('当前审阅范围逐条匹配，加载判定全文前后计数一致', () => {
    const initial = reviewNatures(rows, null)
    expect(reviewNatures(rows, texts)).toEqual(initial)
    const scope = Object.values(auditedGroups).flat().map(([key]) => key)
    expect(new Set(scope).size).toBe(112)
    const totals = new Map<string, number>()
    for (const key of scope) {
      const nature = initial.get(key)?.nature
      expect(nature, key).toBeDefined()
      if (nature) totals.set(nature, (totals.get(nature) ?? 0) + 1)
    }
    expect(Object.fromEntries(totals)).toEqual({ 分项判定: 8, 复核或描述: 69, 探索: 28, 撤回或停止: 4, 审计含探索: 1, 待复核: 2 })
  })
})
