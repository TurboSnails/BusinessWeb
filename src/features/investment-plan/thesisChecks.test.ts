import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { OWNER_LINES } from './ownerPortfolio'
import { OWNER_THESES } from './ownerTheses'
import { needsRecheck, THESIS_CHECKS, thesisConcerns } from './thesisChecks'

it('与整理表逐条对应：公司、披露日、来源一致', () => {
  const md = readFileSync('docs/research/holdings-refresh-2026-12-22/tables.md', 'utf8').split('## 证伪条件的最新实际值')[1].split('\n## ')[0]
  const rows = [...md.matchAll(/^\| [^|]*（([A-Z]+)） \| ([^|]+) \|[^|]+\| \[(\d{4}-\d\d-\d\d)\]\(([^)]+)\) \|$/gm)].map(m => [m[1], m[3], m[4]])
  expect(rows).toHaveLength(18)
  expect(THESIS_CHECKS.map(c => [c.code, c.reported, c.source].join(' ')).sort()).toEqual(rows.map(r => r.join(' ')).sort())
})

it('除白银外每只长线持仓都有对照', () => {
  const long = OWNER_LINES.filter(l => OWNER_THESES[l.code]?.book === 'long').map(l => l.code)
  expect(long.filter(code => !THESIS_CHECKS.some(c => c.code === code))).toEqual([])
})

it('Cerebras 最大客户占比是说不清，不是碰到', () => {
  expect(THESIS_CHECKS.find(c => c.code === 'CBRS' && c.item.includes('最大客户'))?.verdict).toBe('unclear')
})

it('有比整理日更新的财报，或预计财报日已到，都要重新核对', () => {
  expect(needsRecheck('MSFT', '2026-10-28', '2026-12-24')).toBe(false)
  expect(needsRecheck('MSFT', '2027-01-27', '2027-01-28')).toBe(true)
  expect(needsRecheck('CBRS', null, '2027-03-17')).toBe(false)
  expect(needsRecheck('CBRS', null, '2027-03-18')).toBe(true)
})

it('待办只列碰到和说不清的，每家一条，碰到的在前，都以先不加仓收尾', () => {
  const list = thesisConcerns()
  expect(list.map(c => c.code).sort()).toEqual(['CBRS', 'MRVL', 'MSFT', 'RKLB', 'TSM'])
  expect(list.every(c => c.text.endsWith('先不加仓') && c.name)).toBe(true)
  const hit = THESIS_CHECKS.map(c => (c.code === 'AXP' ? { ...c, verdict: 'hit' as const } : c))
  expect(thesisConcerns(hit)[0]).toMatchObject({ code: 'AXP', text: expect.stringContaining('已经碰到认错条件') })
})
