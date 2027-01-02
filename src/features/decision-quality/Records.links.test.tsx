import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Verification } from './useReports'
import { example } from './example'
import { rowsOf, type Row } from './model'
import type { Check } from './reportRules'

const useReports = vi.fn()
vi.mock('./useReports', () => ({ useReports: (...args: unknown[]) => useReports(...args) }))

const { Records } = await import('./Records')

const today = '2099-01-01'
const sample = example()
const rows = rowsOf(sample.items, sample.book)
const noop = () => undefined

function emptyVerification(): Verification {
  return { facts: [], warnings: [], results: [] }
}

function reportsFor(list: Row[], patch?: (row: Row) => Verification | undefined) {
  const map = new Map<string, Verification>()
  for (const row of list) map.set(row.key, patch?.(row) ?? emptyVerification())
  return map
}

function mount(path: string, opts?: { demo?: boolean; rows?: Row[]; reports?: Map<string, Verification> }) {
  const data = opts?.rows ?? rows
  useReports.mockReturnValue({
    reports: opts?.reports ?? reportsFor(data),
    loading: false,
    problem: '',
    retry: noop,
  })
  const router = createMemoryRouter([{
    path: '/',
    element: <Records rows={data} today={today} demo={opts?.demo ?? false}
      onEdit={noop} onRemove={noop} onGoal={noop} />,
  }], { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(() => {
  cleanup()
  useReports.mockReset()
  vi.restoreAllMocks()
})

it('?filter=due 直达到期筛选，点击全部清除参数并保留无关参数', () => {
  const router = mount('/?from=home&filter=due')
  expect(screen.getByRole('button', { name: /到期/ }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByRole('heading', { level: 2, name: /到期/ })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /^全部 / }))
  expect(router.state.location.search).toBe('?from=home')
})

it('非法 filter / 同时带 check 时回退，只保留合法一方', async () => {
  const router = mount('/?filter=nope&x=1')
  await act(async () => undefined)
  expect(router.state.location.search).toBe('?x=1')
  cleanup()
  const both = mount('/?filter=due&check=miss&x=1')
  await act(async () => undefined)
  expect(both.state.location.search).toBe('?check=miss&x=1')
  expect(screen.getByRole('heading', { level: 2, name: /未达目标/ })).toBeTruthy()
})

it('点击页内筛选写入 URL；check 与 filter 互斥', () => {
  const router = mount('/?keep=1')
  fireEvent.click(screen.getByRole('button', { name: /未评估/ }))
  expect(router.state.location.search).toBe('?keep=1&filter=unreviewed')
  const withTargets = reportsFor(rows, row => ({
    facts: [],
    warnings: [],
    results: row.targets.length
      ? [{ target: row.targets[0], original: false, check: { state: 'miss' as Check['state'], reason: 'x' } }]
      : [],
  }))
  cleanup()
  const next = mount('/?filter=due', { reports: withTargets })
  fireEvent.click(screen.getByRole('button', { name: /未达目标/ }))
  expect(next.state.location.search).toBe('?check=miss')
  expect(screen.queryByRole('button', { name: /到期/ })?.getAttribute('aria-pressed')).not.toBe('true')
})

it('?check=all 定位财报验证并只显示含目标记录；无目标时仍可清除', () => {
  const router = mount('/?check=all')
  expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
  expect(screen.getByRole('heading', { level: 2, name: /含财报目标/ }).textContent).toMatch(/2 条/)
  expect(screen.getAllByRole('article')).toHaveLength(2)
  expect(router.state.location.search).toBe('?check=all')
  fireEvent.click(screen.getByRole('button', { name: '清除筛选' }))
  expect(router.state.location.search).toBe('')
  cleanup()
  mount('/?check=all', { rows: rowsOf(sample.items, { version: 1, reviews: sample.book.reviews }) })
  expect(screen.getByRole('heading', { level: 2, name: /含财报目标 · 0/ })).toBeTruthy()
  expect(screen.getByRole('button', { name: '清除筛选' })).toBeTruthy()
  expect(screen.getByText('没有符合条件的决策。')).toBeTruthy()
})

it('demo 忽略 URL 且不写入，本地筛选仍可用', () => {
  const router = mount('/?filter=due&check=miss', { demo: true })
  expect(screen.getByRole('button', { name: /^全部 / }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByRole('heading', { level: 2, name: /全部/ })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /偏离计划/ }))
  expect(router.state.location.search).toBe('?filter=due&check=miss')
  expect(screen.getByRole('button', { name: /偏离计划/ }).getAttribute('aria-pressed')).toBe('true')
  expect(within(screen.getByRole('heading', { level: 2, name: /偏离计划/ })).getByText(/偏离计划/)).toBeTruthy()
})

it('已归档判断仍列出并标已归档，到期筛选不含归档项', () => {
  const archived = rowsOf(sample.items.map(item => item.code === 'DEMO4' ? { ...item, archivedAt: '2026-12-10T00:00:00.000Z', archiveReason: 'sold' as const } : item), sample.book)
  mount('/?filter=due', { rows: archived })
  expect(screen.queryByText('DEMO4')).toBeNull()
  cleanup()
  mount('/?filter=archived', { rows: archived })
  expect(screen.getByRole('heading', { name: /DEMO4/ })).toBeTruthy()
  expect(screen.getAllByText(/已归档/).length).toBeGreaterThan(0)
})

it('浏览器返回后按新 URL 同步，不留旧条件', async () => {
  const router = mount('/?filter=due')
  expect(screen.getByRole('button', { name: /到期/ }).getAttribute('aria-pressed')).toBe('true')
  await act(async () => { await router.navigate('/?filter=unreviewed') })
  expect(screen.getByRole('button', { name: /未评估/ }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByRole('heading', { level: 2, name: /未评估/ })).toBeTruthy()
  await act(async () => { await router.navigate(-1) })
  expect(screen.getByRole('button', { name: /到期/ }).getAttribute('aria-pressed')).toBe('true')
  await act(async () => { await router.navigate('/') })
  expect(screen.getByRole('button', { name: /^全部 / }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.queryByRole('button', { name: '清除筛选' })).toBeNull()
})

it('从首页直达重复错误，切换筛选清除标签，保留其他参数', () => {
  const router = mount('/?from=home&mistake=evidence')
  expect(screen.getByRole('heading', {name: '忽略反面证据 · 2 条决策'})).toBeTruthy()
  expect(screen.getAllByRole('article')).toHaveLength(2)
  fireEvent.click(screen.getByRole('button',{ name:/^偏离计划 / }))
  expect(router.state.location.search).toBe('?from=home&filter=deviated')
  expect(screen.getAllByRole('article')).toHaveLength(1)
})

it('错误标签只读白名单，财报验证优先', () => {
  const router = mount('/?mistake=constructor')
  expect(router.state.location.search).toBe('')
  cleanup()
  const both = mount('/?mistake=evidence&check=all')
  expect(both.state.location.search).toBe('?check=all')
})
