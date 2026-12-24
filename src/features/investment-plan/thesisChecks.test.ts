import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { holdingStudies } from '../../data/coverage202612/holdings'
import { OWNER_LINES } from './ownerPortfolio'
import { OWNER_THESES } from './ownerTheses'
import { needsRecheck, newRuleFrom, THESIS_CHECKS, thesisConcerns, type ThesisCheck } from './thesisChecks'

const long = OWNER_LINES.filter(l => OWNER_THESES[l.code]?.book === 'long').map(l => l.code)

it('与研究记录逐条对应：公司、条件、实际值、披露日、来源一致', () => {
  const md = readFileSync('docs/research/holdings-exit-rules-2026-12-24/README.md', 'utf8')
  const rows = [...md.matchAll(/^\| ([A-Z]+) \| ([^|]+?)(?:（新）)? \| ([^|]+) \| [^|]+ \| \[(\d{4}-\d\d-\d\d)\]\(([^)]+)\) \|$/gm)].map(m => m.slice(1, 6).join(' '))
  expect(rows).toEqual(THESIS_CHECKS.map(c => [c.code, c.item, c.latest, c.reported, c.source].join(' ')))
})

it('除白银外每只长线持仓都有对照，且逐条就是 ownerTheses 里写的那句', () => {
  expect(long.filter(code => !THESIS_CHECKS.some(c => c.code === code))).toEqual([])
  for (const code of long) {
    const items = THESIS_CHECKS.filter(c => c.code === code).map(c => c.item)
    expect(items.join('，或') + '。', code).toBe(OWNER_THESES[code].check.replaceAll('；或', '，或'))
  }
})

it('认错条件都能对照数字：没有一条要「复核」「对照」却不写多少', () => {
  for (const code of long) expect(OWNER_THESES[code].check, code).not.toMatch(/复核|对照|核对|明显|是否/)
  expect(THESIS_CHECKS.filter(c => c.verdict === 'unclear' || c.verdict === 'no-data')).toEqual([])
})

it('研究页「证伪条件」与这里同一句，不留两套标准', () => {
  const studies = (['us', 'adr', 'ndx'] as const).flatMap(holdingStudies)
  const same = long.filter(code => code !== 'NTRA')
  for (const code of same) expect(studies.find(s => s.key.endsWith(':' + code))?.discipline.invalid, code).toBe(OWNER_THESES[code].check)
})

it('有比整理日更新的财报，或预计财报日已到，都要重新核对', () => {
  expect(needsRecheck('MSFT', '2026-10-28', '2026-12-24')).toBe(false)
  expect(needsRecheck('MSFT', '2027-01-27', '2027-01-28')).toBe(true)
  expect(needsRecheck('CBRS', null, '2027-03-17')).toBe(false)
  expect(needsRecheck('CBRS', null, '2027-03-18')).toBe(true)
})

it('先不加仓：碰到的在前，刚写成数字的等下次财报对过；没动过条件的不列', () => {
  const list = thesisConcerns()
  expect(list.map(c => [c.code, c.kind, c.due])).toEqual([
    ['GOOG', 'hit-new', '2027-02-03'],
    ['TSM', 'pending', '2027-01-14'], ['MSFT', 'pending', '2027-01-27'], ['RKLB', 'pending', '2027-02-25'],
    ['MRVL', 'pending', '2027-03-04'], ['CBRS', 'pending', '2027-03-18'],
  ])
  expect(newRuleFrom('TSM')).toBe('2027-01-14')
  expect(newRuleFrom('AVGO')).toBeNull()
})

it('已生效的条件碰到排最前；对过一次、去掉「新」以后就不再列', () => {
  const hit = THESIS_CHECKS.map((c): ThesisCheck => (c.code === 'AXP' ? { ...c, verdict: 'hit' } : c))
  expect(thesisConcerns(hit)[0]).toMatchObject({ code: 'AXP', kind: 'hit' })
  const checked = THESIS_CHECKS.map((c): ThesisCheck => (c.code === 'TSM' ? { ...c, isNew: undefined } : c))
  expect(thesisConcerns(checked).some(c => c.code === 'TSM')).toBe(false)
})
