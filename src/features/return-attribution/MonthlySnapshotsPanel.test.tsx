// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, expect, it } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import InvestmentReturns from '../../pages/InvestmentReturns'
import { example } from './book'
import { readSnapshots, saveSnapshot, SNAPSHOT_KEY } from './monthlySnapshots'
import { STORAGE_KEY } from './storage'

beforeEach(() => { localStorage.clear() })
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

it('从账本主动保存，未展开不渲染私有金额，覆盖或重核均需要明确确认', () => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(example))
  render(<MemoryRouter><InvestmentReturns /></MemoryRouter>)
  click('月末快照与收益')
  expect(localStorage.getItem(SNAPSHOT_KEY)).toBeNull()
  click('存为 2026-06 月末快照')
  const original = localStorage.getItem(SNAPSHOT_KEY)
  expect(original).toBeTruthy()
  const panel = within(screen.getByRole('region', { name: '月末快照与收益' }))
  expect(panel.queryByText('11,584.80')).toBeNull()
  expect(document.body.textContent).not.toContain('11,584.80')
  click('显示金额')
  expect(panel.getByText('11,584.80')).toBeTruthy()
  click('隐藏金额')
  click('存为 2026-06 月末快照')
  expect(localStorage.getItem(SNAPSHOT_KEY)).toBe(original)
  click('取消覆盖')
  click('存为 2026-06 月末快照')
  click('确认覆盖 2026-06 快照')
  expect(readSnapshots(localStorage).snapshots).toHaveLength(1)
})

it('补录后可重核历史估值；只覆盖该月快照，当前账本原文不变', () => {
  const oldRaw = JSON.stringify(example)
  localStorage.setItem(STORAGE_KEY, oldRaw)
  const old = saveSnapshot(localStorage, example, { ledgerRaw: oldRaw, archiveRaw: null, today: example.asOf, overwrite: false })
  const book = { ...example, asOf: '2026-07-31', entries: example.entries.map((e, i) => i ? e : { ...e, amount: '11000.00' }) }
  const liveRaw = JSON.stringify(book)
  localStorage.setItem(STORAGE_KEY, liveRaw)
  render(<MemoryRouter><InvestmentReturns /></MemoryRouter>)
  click('月末快照与收益')
  click('查看估值并重核 2026-06')
  expect((screen.getByLabelText('估值日') as HTMLInputElement).disabled).toBe(true)
  click('确认覆盖历史快照')
  const [updated] = readSnapshots(localStorage).snapshots
  expect(updated.asOf).toBe(example.asOf)
  expect(updated.ledgerFingerprint).not.toBe(old.snapshots[0].ledgerFingerprint)
  expect(updated.totals.ending).toBe('1258480')
  expect(localStorage.getItem(STORAGE_KEY)).toBe(liveRaw)
})

it('快照损坏后保留原始内容，页面禁用保存', () => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(example))
  localStorage.setItem(SNAPSHOT_KEY, 'bad-json')
  render(<MemoryRouter><InvestmentReturns /></MemoryRouter>)
  click('月末快照与收益')
  expect(screen.getByRole('alert').textContent).toContain('损坏')
  expect((screen.getByRole('button', { name: '存为 2026-06 月末快照' }) as HTMLButtonElement).disabled).toBe(true)
  expect(localStorage.getItem(SNAPSHOT_KEY)).toBe('bad-json')
})
