// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { importReport } from '../../features/valuation/storage'
import fixture from '../../features/valuation/report.fixture.json'
import { isPersonalDataKey } from '../../features/local-backup/keys'
import Results from './Results'

const show = (createdAt = fixture.createdAt) => render(<MemoryRouter><Results report={{ ...importReport(JSON.stringify(fixture)), createdAt }} onChange={() => {}} /></MemoryRouter>)
afterEach(() => { vi.restoreAllMocks(); localStorage.clear() })

it('每条引用都能定位到对应来源', () => {
  show()
  const links = screen.getAllByRole('link', { name: /来源 · sec/ })
  expect(document.querySelector(links[0].getAttribute('href')!)?.textContent).toContain('sec ·')
})

it('复查笔记自动进入整站备份，并与其他报告隔离', () => {
  const first = show()
  fireEvent.change(screen.getByRole('textbox', { name: /下次复查/ }), { target: { value: '核对口径' } })
  fireEvent.click(screen.getByText('保存复查笔记'))
  const key = Object.keys(localStorage).find(k => k.startsWith('businessweb.valuation.review.v1:'))!
  expect(isPersonalDataKey(key)).toBe(true)
  expect(isPersonalDataKey('businessweb.comprehensive-valuation.v1:US.AAPL')).toBe(true)
  first.unmount()
  const other = show('2027-01-01T00:00:00Z')
  expect(screen.queryByDisplayValue('核对口径')).toBeNull()
  other.unmount()
  show()
  expect(screen.getByDisplayValue('核对口径')).toBeTruthy()
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
  fireEvent.click(screen.getByText('保存复查笔记'))
  expect(screen.getByText(/写入失败/)).toBeTruthy()
})

it('调整假设更换时间戳时保留尚未保存的笔记，提示另存新版本', () => {
  const initial = importReport(JSON.stringify(fixture))
  const view = show()
  fireEvent.change(screen.getByRole('textbox', { name: /下次复查/ }), { target: { value: '复查估值' } })
  view.rerender(<MemoryRouter><Results originalCreatedAt={initial.createdAt} report={{ ...initial, createdAt: '2027-01-01T00:00:00Z' }} onChange={() => {}} /></MemoryRouter>)
  expect(screen.getByDisplayValue('复查估值')).toBeTruthy()
  expect(screen.getByText(/假设已调整/)).toBeTruthy()
  fireEvent.click(screen.getByText('保存复查笔记'))
  expect(Object.keys(localStorage).some(k => k.endsWith('2027-01-01T00:00:00Z'))).toBe(true)
})

it('不卸载工作台切换同一公司的历史报告时重新读取，不覆盖已有笔记', () => {
  const next = { ...importReport(JSON.stringify(fixture)), createdAt: '2027-01-01T01:00:00Z' }
  const key = 'businessweb.valuation.review.v1:us:AAPL:' + next.createdAt
  localStorage.setItem(key, '第二份笔记')
  const view = show()
  fireEvent.change(screen.getByRole('textbox', { name: /下次复查/ }), { target: { value: '第一份笔记' } })
  view.rerender(<MemoryRouter><Results report={next} onChange={() => {}} /></MemoryRouter>)
  expect(screen.queryByDisplayValue('第一份笔记')).toBeNull()
  expect(screen.getByDisplayValue('第二份笔记')).toBeTruthy()
  fireEvent.click(screen.getByText('保存复查笔记'))
  expect(localStorage.getItem(key)).toBe('第二份笔记')
})

it('保存笔记也保存报告，另一标签页修改笔记后不覆盖', () => {
  show()
  fireEvent.change(screen.getByRole('textbox', { name: /下次复查/ }), { target: { value: '复核' } })
  fireEvent.click(screen.getByText('保存复查笔记'))
  const key = Object.keys(localStorage).find(k => k.startsWith('businessweb.valuation.report.v2:'))!
  expect(isPersonalDataKey(key)).toBe(true)
  const note = key.replace('report.v2', 'review.v1')
  localStorage.setItem(note, '另一页')
  fireEvent.click(screen.getByText('保存复查笔记'))
  expect(localStorage.getItem(note)).toBe('另一页')
  expect(screen.getByText(/已在别处更改/)).toBeTruthy()
})
