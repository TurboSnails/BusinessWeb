import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { loadDataJson } from '../../utils/dataJson'
import { DailyActions } from './DailyActions'
import { sources } from './daily'

vi.mock('../../utils/dataJson', async original => ({ ...await original<typeof import('../../utils/dataJson')>(), loadDataJson: vi.fn() }))

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.resetAllMocks()
})

it('首页优先显示到期事项，自动更新、手动重试和离开页面互不干扰', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-30T12:00:00Z'))
  const load = vi.mocked(loadDataJson)
  let online = true
  load.mockImplementation(async name => {
    if (name !== 'ths-tab-cbond-issues.json' || !online) throw new TypeError('offline')
    return {
      schemaVersion: 1, source: [{ id: 'calendar', url: null, fetchedAt: null }],
      generatedAt: '2026-12-30T11:00:00Z', asOf: '2026-12-30', calendar: 'cn', currency: null,
      frequency: 'daily', expectedLagDays: 1, status: 'complete', units: {},
      issues: [{ name: '示例转债', lotDate: '2026-12-30' }],
    }
  })
  const count = Object.keys(sources).length
  const { container, unmount, rerender } = render(<MemoryRouter><DailyActions compact enabled={false} /></MemoryRouter>)
  expect(load).not.toHaveBeenCalled()
  expect(screen.getByLabelText('策略行动清单')).toBeTruthy()
  rerender(<MemoryRouter><DailyActions compact enabled /></MemoryRouter>)
  await act(async () => {})
  expect(container.querySelectorAll('details')).toHaveLength(6)
  expect(screen.getByText(/示例转债/)).toBeTruthy()
  expect(load).toHaveBeenCalledTimes(count)
  expect(load).toHaveBeenCalledWith('combined-strategy.json', expect.objectContaining({ maxAgeMs: 10_000, fresh: false }))
  fireEvent.click(screen.getByText('展开全部 11 项'))
  expect(container.querySelectorAll('details')).toHaveLength(11)
  online = false
  await act(async () => vi.advanceTimersByTimeAsync(15 * 60_000))
  expect(load).toHaveBeenCalledTimes(count * 2)
  expect(load).toHaveBeenCalledWith('combined-strategy.json', expect.objectContaining({ fresh: true }))
  expect(screen.queryByText(/示例转债/)).toBeNull()
  expect(screen.getByText(/一天期预计计息/)).toBeTruthy()
  online = true
  await act(async () => { fireEvent.click(screen.getByLabelText('刷新策略信号')) })
  expect(screen.getByText(/示例转债/)).toBeTruthy()
  expect(load).toHaveBeenLastCalledWith('ths-tab-cbond-issues.json', expect.objectContaining({ fresh: true }))
  unmount()
  await vi.advanceTimersByTimeAsync(20 * 60_000)
  expect(load).toHaveBeenCalledTimes(count * 3)
})
