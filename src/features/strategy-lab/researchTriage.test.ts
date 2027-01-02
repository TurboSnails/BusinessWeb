import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
// @ts-expect-error 站点和 labkit 共用的 Node 解析器没有 TS 声明
import { buildRegistry } from '../../../scripts/lib/research-registry.mjs'
import type { RegistryRow } from '../research-registry/model'
import { historicalLinks, nextReview, priorityChecks, registryLink, triage } from './researchTriage'

const read = (name: string) => readFileSync('docs/research/' + name, 'utf8')
const rows: RegistryRow[] = buildRegistry(read('LEDGER.md'), read('short-term-studies.csv'), { fileExists: existsSync }).rows
const asOf = '2027-01-01'
const reviewed = (list: RegistryRow[]) => priorityChecks(list, asOf)
const credit = rows.find(r => r.key === 'L-415')!
describe('研究优先级', () => {
  it('从实际登记提取机读研究，区分原判、下一步和日期', () => {
    const queue = triage(rows, asOf)
    expect(queue.find(r => r.row.id === 'L-413')).toMatchObject({ group: '待复核', row: { verdict: '线索' } })
    expect(queue.find(r => r.row.id === 'L-415')).toMatchObject({ group: '冷却中', row: { verdict: '不通过' } })
    expect(queue.find(r => r.row.id === 'L-412')?.action).toContain('新规后')
    expect(queue.find(r => r.row.id === 'L-413')?.action).toContain('平均持股比例')
    expect(queue.find(r => r.row.id === 'L-413')?.action).toContain('年化差的重抽样区间跨零')
    const oil = rows.find(r => r.key === 'L-413')!
    expect(nextReview({ ...oil, sourceSha256: 'a'.repeat(64) }, asOf).action).not.toContain('重抽样区间')
    expect(queue.find(r => r.row.id === 'L-415')?.action).toContain('6 个月')
    expect(nextReview({ ...credit, method: 'other' }, asOf).action).not.toContain('6 个月')
    expect(nextReview(credit, '2027-03-28').action).toContain('2027-03-29')
    expect(nextReview(credit, '2027-03-29').group).toBe('已否决')
    expect(queue).toHaveLength(rows.length)
    expect(queue.find(r => r.row.key === 'L-093')).toMatchObject({ group: '待复核', related: ['L-093#2'] })
    expect(queue.find(r => r.row.key === 'L-093#2')?.group).toBe('按计划前推')
    expect(new URL(registryLink('L-093#2'), 'https://example.org').searchParams.get('q')).toBe('=L-093#2')
  })
  it('沿用逐项复核，保留旧登记原判，区分撤回、待登记、前推和历史过线', () => {
    const queue = triage(rows, asOf)
    const entry = (key: string) => queue.find(r => r.row.key === key)!
    expect(entry('L-059')).toMatchObject({ group: '已停止', row: { verdict: '未能归类' } })
    expect(entry('L-044').group).toBe('待预注册')
    expect(entry('L-044').action).toMatch(/短样本误报风险.*冻结前不解封/)
    expect(entry('L-046').group).toBe('已暂停')
    expect(entry('L-050').group).toBe('仅作资料')
    expect(entry('L-005').group).toBe('分项复核')
    expect(entry('L-007').group).toBe('待核对')
    expect(entry('L-009').action).toContain('先后无法核实')
    expect(entry('L-132').group).toBe('仅作探索')
    expect(entry('L-043').group).toBe('先观察')
    expect(entry('L-066').related).toEqual(['L-069'])
    expect(entry('L-069').group).toBe('按计划前推')
    expect(entry('L-037')).toMatchObject({ group: '待复核', related: ['L-157'], row: { verdict: '通过类' } })
    expect(entry('L-037').action).toContain('未过')
    expect(entry('L-045').action).toContain('退市')
    expect(entry('L-098').related).toEqual(['L-111', 'L-157'])
    expect(entry('L-105').group).toBe('已否决')
    expect(entry('L-105').action).not.toMatch(/冷却已结束|2027-/)
    for (const key of ['L-163', 'L-191', 'L-208']) {
      expect(entry(key)).toMatchObject({ group: '仅作资料', basis: '复核或描述', row: { verdict: '未能归类' } })
    }
    for (const key of ['L-056', 'L-057', 'L-207']) expect(entry(key).group).toBe('已否决')
    expect(queue.filter(r => r.group === '冷却中').every(r => r.row.structured)).toBe(true)
  })

  it('缺少关联复核、摘要变化、同号冲突、来源不明时不沿用旧行动', () => {
    const pair = rows.filter(r => r.id === 'L-093')
    const original = rows.find(r => r.id === 'L-037')!
    const report = rows.find(r => r.id === 'L-157')!
    for (const entries of [[pair[1]], [pair[0]], [...pair, { ...pair[1], key: 'L-093#3' }],
      [pair[0], { ...pair[1], links: [] }], [original], [{ ...original, sourceSha256: undefined }, report],
      [original, { ...report, conclusion: '已变更' }], [{ ...original, date: '2027-01-02' }, report]]) {
      expect(triage(entries, asOf).filter(r => r.row.key !== 'L-157').every(r => r.group === '待核对')).toBe(true)
    }
    for (const id of ['L-044', 'L-059', 'L-123']) {
      const row = rows.find(r => r.key === id)!
      expect(triage([{ ...row, title: '有改动' }], asOf)[0].group).toBe('待核对')
    }
    expect(nextReview({ ...credit, title: '有改动' }, asOf).action).not.toContain('6 个月')
    expect(reviewed(rows.map(row => row.id === 'L-157' ? { ...row, conclusion: '撤回' } : row)))
      .toMatchObject({ draft: false, prepare: false })
  })

  it('旧登记有独立入口，双低前推精确到同号中的方案', () => {
    expect(historicalLinks(rows).map(link => link.key)).toEqual(['L-044', 'L-093#2'])
    const cbond = rows.find(r => r.key === 'L-093#2')!
    expect(historicalLinks([...rows, cbond]).map(link => link.key)).toEqual(['L-044'])
    expect(historicalLinks([{ ...cbond, links: [] }])).toEqual([])
  })
  it('无效或冲突的资料退回核对，探索通过只作线索', () => {
    for (const patch of [{ date: '2027-02-29' }, { date: '2027-01-02' }, { method: null }, { warnings: ['缺列'] },
      { confirm: -1 }, { explore: null }, { confirm: 0, explore: 0 }, { structured: false }, { method: '  ' }]) {
      expect(nextReview({ ...credit, ...patch }, asOf).group).toBe('待核对')
    }
    expect(triage([credit, { ...credit, key: credit.key + '#2' }], asOf).map(r => r.group)).toEqual(['待核对', '待核对'])
    const pass = { ...credit, verdict: '通过类' as const }
    expect(nextReview(pass, asOf).action).toContain('仅作线索')
    expect(nextReview({ ...pass, confirm: 1 }, asOf).action).toContain('季度校正')
  })
  it('同题登记出现时暂停旧建议，无关的新增登记不影响已复核依据', () => {
    expect(reviewed(rows)).toEqual({ rebalancing: undefined, factorFollowup: undefined, prepare: true, draft: true })
    const unrelated = { ...credit, id: 'L-999', key: 'L-999' }
    expect(reviewed([...rows, unrelated])).toMatchObject({ prepare: true, draft: true })
    for (const title of ['趋势为负时推迟再平衡', '标普补仓暂缓研究', 'Strategic Rebalancing', '标普趋势转弱时延迟年度回补买单']) {
      const later = { ...unrelated, title }
      expect(reviewed([...rows, later])).toMatchObject({ rebalancing: later, prepare: false, draft: true })
    }
    for (const method of ['trend-delayed-rebalancing', 'delayed-rebalancing', 'ＴＲＥＮＤ__ＤＥＬＡＹＥＤ_ＲＥＢＡＬＡＮＣＩＮＧ']) {
      expect(reviewed([...rows, { ...unrelated, method }]).prepare).toBe(false)
    }
    expect(reviewed([...rows, { ...unrelated, title: '美国高股息投资组合回补', method: 'dividend-rebuy' }]))
      .toMatchObject({ prepare: true, draft: true })
    expect(reviewed([...rows, { ...unrelated, title: '低波动基金净回购跟踪' }]).draft).toBe(true)
    for (const title of ['L-044 预注册与冻结', 'R9 低特质波动确认', 'R9 高盈利收益率预注册', 'R9 净回购确认']) {
      const followup = { ...unrelated, title }
      const updated = [...rows, followup]
      expect(reviewed(updated)).toMatchObject({ factorFollowup: followup, prepare: true, draft: false })
      expect(triage(updated, asOf).find(r => r.row.key === 'L-044')).toMatchObject({ group: '待核对', related: ['L-999'] })
    }
    expect(reviewed([...rows, { ...unrelated, method: 'r9-resvar-confirmation' }]).draft).toBe(false)
    expect(reviewed([...rows, { ...unrelated, method: 'R9_RESVAR_Confirmation' }]).draft).toBe(false)
  })

  it('早于选题复核、日期异常或含未来登记时，暂停排期且不引用未来条目', () => {
    for (const day of ['2026-12-31', '2027-02-29', '']) {
      expect(priorityChecks(rows, day)).toMatchObject({ prepare: false, draft: false })
      expect(triage(rows, day).find(e => e.row.key === 'L-044')?.group).toBe('待核对')
    }
    for (const date of ['', '2027-01-02', '2026-02-29']) {
      const added = { ...credit, date, id: 'L-999', key: 'L-999', title: '延迟年度再平衡及 R9 净回购确认' }
      const updated = [...rows, added]
      expect(priorityChecks(updated, asOf)).toEqual({
        dateProblem: expect.stringContaining('登记日期'),
        prepare: false, draft: false, rebalancing: undefined, factorFollowup: undefined,
      })
      expect(triage(updated, asOf).find(e => e.row.key === 'L-044')?.related).toBeUndefined()
      if (date === '2027-01-02') {
        expect(priorityChecks(updated, date)).toMatchObject({ rebalancing: added, factorFollowup: added })
      }
    }
  })

  it('关键登记有新版本、缺失、解析冲突或重复时停止对应建议', () => {
    const revise = (id: string, patch: Partial<RegistryRow>) => rows.map(r => r.id === id ? { ...r, ...patch } : r)
    expect(reviewed(revise('L-105', { sourceSha256: 'a'.repeat(64) }))).toMatchObject({ prepare: false, draft: true })
    expect(reviewed(revise('L-155', { sourceSha256: undefined })).prepare).toBe(false)
    for (const id of ['L-095', 'L-180', 'L-279', 'L-396']) {
      expect(reviewed(revise(id, { verdict: '通过类' }))).toMatchObject({ prepare: false, draft: true })
    }
    expect(reviewed(revise('L-155', { warnings: ['缺列'] })).prepare).toBe(false)
    expect(reviewed(revise('L-042', { sourceSha256: 'a'.repeat(64) }))).toMatchObject({ prepare: true, draft: false })
    expect(reviewed(revise('L-044', { sourceSha256: 'a'.repeat(64) })).draft).toBe(false)
    expect(reviewed(revise('L-044', { verdict: '不通过' })).draft).toBe(false)
    expect(reviewed(rows.filter(r => r.id !== 'L-157'))).toMatchObject({ prepare: false, draft: false })
    expect(reviewed([...rows, { ...rows.find(r => r.id === 'L-044')!, key: 'L-044#2' }]).draft).toBe(false)
    expect(reviewed([])).toMatchObject({ prepare: false, draft: false })
  })

  it('即使两个选题的直接依据都在，仍会因查重范围缺页暂停旧排期', () => {
    const truncated = rows.filter(row => Number(row.id.slice(2)) <= 396)
    expect(reviewed(truncated)).toMatchObject({ prepare: false, draft: false })

    const appended = { ...credit, id: 'L-416', key: 'L-416' }
    const missingWithinReview = [...rows.filter(row => row.key !== 'L-398'), appended]
    expect(missingWithinReview).toHaveLength(rows.length)
    expect(reviewed(missingWithinReview)).toMatchObject({ prepare: false, draft: false })
    expect(triage(missingWithinReview, asOf).find(r => r.row.key === 'L-044')?.group).toBe('待核对')
    const filledGap = { ...credit, id: 'L-116', key: 'L-116' }
    expect(reviewed([...rows.filter(row => row.key !== 'L-398'), filledGap]))
      .toMatchObject({ prepare: false, draft: false })
    expect(reviewed([...rows, filledGap])).toMatchObject({ prepare: true, draft: true })
  })

  it('E2 使用的原组合腿有新结论时，仅暂停 E2 的补数据建议', () => {
    for (const key of ['L-004', 'L-093', 'L-149']) {
      const revised = rows.map(row => row.key === key ? { ...row, conclusion: '原口径已撤回' } : row)
      expect(reviewed(revised)).toMatchObject({ prepare: false, draft: true })
    }
  })
})
