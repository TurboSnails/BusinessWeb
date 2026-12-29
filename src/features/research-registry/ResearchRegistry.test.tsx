import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate, type NavigateFunction } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import StrategyLab, { routeOf } from '../../pages/StrategyLab'
import { TAB_LABEL, TAB_ORDER, labSearch, resolveLabTab } from '../../pages/StrategyLab.data'
import { resetDataJsonCache } from '../../utils/dataJson'
import ResearchRegistry from './ResearchRegistry'

const row = (key: string, over: Record<string, unknown> = {}) => ({
  key, id: key, line: 1, date: '2026-11-15', title: `研究 ${key}`, market: 'A股', method: null,
  confirm: null, explore: null, verdict: '不通过', conclusion: '没过门槛', links: [], structured: false, warnings: [], ...over,
})
const ROWS = [
  row('L-001', { title: '可转债双低轮动', conclusion: '扣费后亏', links: [{ label: '报告', path: 'docs/research/a/RESULTS.md' }] }),
  row('L-002', { title: '波动率目标', market: '美股', verdict: '部分成立', date: '2025-03-01' }),
  row('L-003', { title: '港股趋势', market: '港股', verdict: '进行中', conclusion: '前推中' }),
]
const LIST = {
  schemaVersion: 1, source: [{ id: 'x', url: null, fetchedAt: null }], asOf: '2026-11-15', generatedAt: '2026-12-29T00:00:00Z',
  frequency: 'irregular', expectedLagDays: 45, calendar: 'days', units: {}, currency: null, status: 'complete',
  ledgerSha256: 'a', rows: ROWS,
}
const TEXT = { ...LIST, ledgerSha256: undefined, rows: undefined, data: { 'L-001': '扣费后亏，完整原文里还提到缺口回补', 'L-002': '完整 2', 'L-003': '完整 3' } }

const respond = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))
const fetchMock = vi.fn()
const serve = () => fetchMock.mockImplementation((url: string) => respond(String(url).includes('registry-text') ? TEXT : LIST))

let location = ''
let go: NavigateFunction
function Probe(): null {
  location = decodeURIComponent(useLocation().search)
  go = useNavigate()
  return null
}
function renderAt(search = '?tab=search'): void {
  render(<MemoryRouter initialEntries={[`/invest/strategy-lab${search}`]}><Probe /><ResearchRegistry /></MemoryRouter>)
}
const ids = () => screen.queryAllByTestId(/^rr-row-/).map(el => el.getAttribute('data-testid')!.slice(7))
const ready = () => screen.findByTestId('rr-row-L-001')

beforeEach(() => { resetDataJsonCache(); fetchMock.mockReset(); vi.stubGlobal('fetch', fetchMock) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('查研究', () => {
  it('说明不是买卖建议；先显示加载中，再列出全部并给出条数', async () => {
    serve()
    renderAt()
    expect(screen.getByRole('status').textContent).toContain('加载')
    await ready()
    expect(screen.getByTestId('rr-lead').textContent).toContain('不是买卖建议')
    expect(ids()).toEqual(['L-003', 'L-001', 'L-002'])
    expect(screen.getByTestId('rr-count').textContent).toContain('3 条')
    expect(fetchMock.mock.calls.every(([url]) => !String(url).includes('registry-text'))).toBe(true)
  })

  it('加载失败显示原因，重试能恢复', async () => {
    fetchMock.mockImplementation(() => respond({}, 404))
    renderAt()
    expect((await screen.findByRole('alert')).textContent).toContain('暂时取不到')
    serve()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await ready()
  })

  it('搜索编号、题目、结论，写进地址栏；没有命中时说明并可清除', async () => {
    serve()
    renderAt()
    await ready()
    const box = screen.getByRole('searchbox')
    fireEvent.change(box, { target: { value: '可转债' } })
    await waitFor(() => expect(ids()).toEqual(['L-001']))
    expect(location).toBe('?tab=search&q=可转债')
    fireEvent.change(box, { target: { value: 'l-002' } })
    await waitFor(() => expect(ids()).toEqual(['L-002']))
    // 列表里只有截短的结论，搜索时再取全文
    fireEvent.change(box, { target: { value: '缺口回补' } })
    await waitFor(() => expect(ids()).toEqual(['L-001']))
    fireEvent.change(box, { target: { value: '没有这个词' } })
    await waitFor(() => expect(screen.getByTestId('rr-empty')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: '清除筛选' }))
    expect(ids()).toHaveLength(3)
    expect(location).toBe('?tab=search')
  })

  it('市场、结论、年份筛选；地址栏带筛选进来直接生效，后退回到上一组', async () => {
    serve()
    renderAt('?tab=search&verdict=不通过')
    await ready()
    expect(ids()).toEqual(['L-001'])
    fireEvent.change(screen.getByLabelText('结论'), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('市场'), { target: { value: '美股' } })
    fireEvent.change(screen.getByLabelText('年份'), { target: { value: '2025' } })
    expect(ids()).toEqual(['L-002'])
    expect(location).toBe('?tab=search&market=美股&year=2025')
    go(-1)
    await waitFor(() => expect(location).toBe('?tab=search&market=美股'))
    expect((screen.getByLabelText('年份') as HTMLSelectElement).value).toBe('')
  })

  it('地址栏里认不出的值当没填：不会出现空列表却显示「全部」', async () => {
    serve()
    renderAt('?tab=search&verdict=foo&market=火星&year=20')
    await ready()
    expect(ids()).toHaveLength(3)
    expect(screen.queryByRole('button', { name: '清除筛选' })).toBeNull()
    for (const label of ['市场', '结论', '年份']) expect((screen.getByLabelText(label) as HTMLSelectElement).value).toBe('')
  })

  it('清除筛选后焦点落到搜索框', async () => {
    serve()
    renderAt('?tab=search&verdict=不通过')
    await ready()
    const clear = screen.getByRole('button', { name: '清除筛选' })
    clear.focus()
    fireEvent.click(clear)
    expect(document.activeElement).toBe(screen.getByRole('searchbox'))
  })

  it('计数表的格子是按钮：点一下按市场和结论筛选，再点取消', async () => {
    serve()
    renderAt()
    await ready()
    expect(screen.getByTestId('rr-sum').textContent).toMatch(/不通过 \d+/)
    const summary = screen.getByText('按市场和结论看数量')
    expect(summary.closest('details')?.open).toBe(false)
    summary.closest('details')!.open = true
    const table = screen.getByRole('table', { name: '按市场和结论计数' })
    const cell = () => within(table).getByRole('button', { name: 'A股 不通过 1 条' })
    expect(cell().getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(cell())
    expect(ids()).toEqual(['L-001'])
    expect(cell().getAttribute('aria-pressed')).toBe('true')
    expect(location).toBe('?tab=search&market=A股&verdict=不通过')
    fireEvent.click(cell())
    expect(ids()).toHaveLength(3)
    expect(location).toBe('?tab=search')
  })

  it('电脑上数量表直接铺开，不用点', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {} }))
    serve()
    renderAt()
    await ready()
    expect(screen.getByText('按市场和结论看数量').closest('details')?.open).toBe(true)
  })

  it('展开一行才取全文，并给出报告链接', async () => {
    serve()
    renderAt()
    await ready()
    const item = screen.getByTestId('rr-row-L-001')
    const toggle = within(item).getByRole('button', { name: /看全文/ })
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(await within(item).findByText(/缺口回补/)).toBeTruthy()
    expect(within(item).getByRole('link', { name: '报告' }).getAttribute('href')).toBe('https://github.com/TurboSnails/BusinessWeb/blob/main/docs/research/a/RESULTS.md')
  })
})

describe('「研究中」的页签', () => {
  it('?tab=search 落到「查研究」，带着筛选参数也认', async () => {
    expect(TAB_LABEL.search).toBe('查研究')
    expect(TAB_ORDER).toContain('search')
    expect(resolveLabTab('search')).toEqual({ tab: 'search', topic: null })
    expect(labSearch({ tab: 'search', topic: null })).toBe('?tab=search')
    expect(routeOf('search', '')).toEqual({ tab: 'search', topic: null })
    serve()
    render(<MemoryRouter initialEntries={['/invest/strategy-lab?tab=search&verdict=进行中']}><Probe /><StrategyLab /></MemoryRouter>)
    await screen.findByTestId('rr-row-L-003', {}, { timeout: 5000 })
    expect(ids()).toEqual(['L-003'])
    expect(screen.getByRole('tab', { name: '查研究' }).getAttribute('aria-selected')).toBe('true')
    expect(location).toBe('?tab=search&verdict=进行中')
  })
})
