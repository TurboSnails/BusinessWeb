// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest'
import { companyDraft, emptyDraft, loadDraft, saveDraft } from './draft'
beforeEach(() => localStorage.clear())
it('保存完整草稿并恢复，损坏的数据安全回退', () => {
  const draft = emptyDraft()
  draft.notes[0] = '经营证据'
  draft.multiples.evidence.pb = 'ROE与资产质量'
  expect(saveDraft(draft)).toBe(true)
  expect(loadDraft()).toEqual(draft)
  localStorage.setItem('businessweb.comprehensive-valuation.v1', JSON.stringify({ ...draft, multiples: { rows: null } }))
  expect(loadDraft()).toEqual(emptyDraft())
})
it('存储满时明确报告失败', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
  expect(saveDraft(emptyDraft())).toBe(false)
  vi.restoreAllMocks()
})

it('公司页排除未采用的示例，专属草稿改动后不会回退到另一份通用假设', () => {
  const draft = { ...emptyDraft(), company: 'AAPL' }
  saveDraft(draft)
  expect(companyDraft('us', 'AAPL')).toBeNull()
  draft.multiples.adopted = 'pe'
  saveDraft(draft)
  expect(companyDraft('us', 'AAPL')?.company).toBe('AAPL')
  localStorage.setItem('businessweb.comprehensive-valuation.v1:US.AAPL', '{bad')
  expect(companyDraft('us', 'AAPL')).toBeNull()
  saveDraft({ ...draft, company: '' }, 'US.AAPL')
  expect(companyDraft('us', 'AAPL')).toBeNull()
  saveDraft({ ...emptyDraft(), company: '美股 AAPL' }, 'US.AAPL')
  expect(companyDraft('ndx', 'AAPL')).toBeNull()
  saveDraft({ ...draft, company: '美股 AAPL' }, 'US.AAPL')
  expect(companyDraft('ndx', 'AAPL')?.company).toBe('AAPL')
})
