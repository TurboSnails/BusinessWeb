import { existsSync, readFileSync } from 'node:fs'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, useLocation, useNavigate, type NavigateFunction } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
// @ts-expect-error 共用的 Node 解析器没有 TypeScript 声明
import { buildRegistry } from '../../../scripts/lib/research-registry.mjs'
import StrategyLab, { routeOf } from '../../pages/StrategyLab'
import { TAB_LABEL, TAB_ORDER, labSearch, resolveLabTab } from '../../pages/StrategyLab.data'
import { resetDataJsonCache } from '../../utils/dataJson'
import ResearchRegistry from './ResearchRegistry'
import type { RegistryRow } from './model'
import { auditedSource } from './nature-audit'
import { registryLink } from '../strategy-lab/researchTriage'

const row = (key: string, over: Record<string, unknown> = {}) => ({
  key, id: key, line: 1, date: '2026-11-15', title: `研究 ${key}`, market: 'A股', method: null,
  confirm: null, explore: null, verdict: '不通过', conclusion: '没过门槛', links: [], structured: false, warnings: [], ...over,
})
const ROWS = [
  row('L-001', { title: '可转债双低轮动', conclusion: '扣费后亏', links: [{ label: '报告', path: 'docs/research/a/RESULTS.md' }] }),
  row('L-002', { title: '波动率目标', market: '美股', verdict: '部分成立', method: 'vol-target', date: '2025-03-01' }),
  row('L-003', { title: '港股趋势', market: '港股', verdict: '进行中', conclusion: '前推中' }),
]
const LIST = {
  schemaVersion: 1, source: [{ id: 'x', url: null, fetchedAt: null }], asOf: '2026-11-15', generatedAt: '2026-12-29T00:00:00Z',
  frequency: 'irregular', expectedLagDays: 45, calendar: 'days', units: {}, currency: null, status: 'complete',
  registryVersion: 3, ledgerSha256: 'a'.repeat(64), studiesSha256: null, rows: ROWS,
}
const TEXT = { ...LIST, rows: undefined, data: { 'L-001': '扣费后亏，完整原文里还提到缺口回补', 'L-002': '完整 2', 'L-003': '完整 3' } }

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
const audited = buildRegistry(readFileSync('docs/research/LEDGER.md', 'utf8'),
  readFileSync('docs/research/short-term-studies.csv', 'utf8'), { fileExists: existsSync }) as { rows: RegistryRow[]; texts: Record<string, string> }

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

  it.each([
    ['空行', [null]],
    ['日期类型错误', [row('L-001', { date: null })]],
    ['市场未登记', [row('L-001', { market: '火星' })]],
    ['结论枚举无效', [row('L-001', { verdict: '好' })]],
    ['链接不是原文链接对象', [row('L-001', { links: [null] })]],
    ['键与编号不符', [row('L-001', { id: 'L-002' })]],
    ['登记键异常重复', [row('L-001'), row('L-001')]],
    ['警告字段错误', [row('L-001', { warnings: [null] })]],
  ])('%s时拒绝坏索引，重试可恢复', async (_label, rows) => {
    fetchMock.mockImplementation(() => respond({ ...LIST, rows }))
    renderAt()
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(ids()).toEqual([])
    serve()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await ready()
  })

  it('旧索引可省略元信息，接受前推键和预留空日期', async () => {
    fetchMock.mockImplementation(() => respond({ rows: [
      { id: 'L-093', key: 'L-093', date: '2026-11-30', title: '双低历史', market: 'A股', verdict: '部分成立', conclusion: '部分成立', links: [] },
      { id: 'L-093', key: 'L-093#2', date: '', title: '双低前推', market: 'A股', verdict: '进行中', conclusion: '前推中', links: [] },
    ] }))
    renderAt()
    expect(await screen.findByTestId('rr-row-L-093#2')).toBeTruthy()
    expect(ids()).toEqual(['L-093', 'L-093#2'])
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

  it('空格分开的关键词可同时匹配研究方法、市场与结论分类，并叠加筛选', async () => {
    serve()
    renderAt('?tab=search&q=VOL-target+美股+部分成立&year=2025')
    const record = await screen.findByTestId('rr-row-L-002')
    fireEvent.click(within(record).getByRole('button', { name: /看全文/ }))
    expect(await within(record).findByText('完整 2')).toBeTruthy()
    expect(ids()).toEqual(['L-002'])
    fireEvent.change(screen.getByLabelText('市场'), { target: { value: 'A股' } })
    expect(ids()).toEqual([])
    fireEvent.change(screen.getByLabelText('市场'), { target: { value: '美股' } })
    expect(ids()).toEqual(['L-002'])
    fireEvent.change(screen.getByLabelText('结论'), { target: { value: '不通过' } })
    expect(ids()).toEqual([])
    fireEvent.change(screen.getByLabelText('结论'), { target: { value: '部分成立' } })
    expect(ids()).toEqual(['L-002'])
    fireEvent.change(screen.getByLabelText('年份'), { target: { value: '2026' } })
    expect(ids()).toEqual([])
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

  it('沿用通过类筛选键，区分历史未证伪、历史通过和旧结论', async () => {
    const harbor = audited.rows.find(record => record.key === 'L-098')!
    const list = { ...LIST, rows: [harbor,
      row('L-999', { verdict: '通过类', conclusion: '历史通过：门槛全部过线，见 报告' }),
      row('L-998', { verdict: '通过类', conclusion: '都「通过」：原报告' }),
      row('L-997', { verdict: '通过类', conclusion: '另有新样本过线才记「历史通过」' }),
    ] }
    fetchMock.mockImplementation(() => respond(list))
    renderAt('?tab=search&verdict=通过类')
    const result = await screen.findByTestId('rr-row-L-098')
    expect(within(result).getByText('历史未证伪')).toBeTruthy()
    expect(within(result).getByText('在已用过的历史样本上达到预设门槛。')).toBeTruthy()
    expect(within(screen.getByTestId('rr-row-L-999')).getByText('历史通过')).toBeTruthy()
    expect(within(screen.getByTestId('rr-row-L-999')).getByText(/仍待前推验证/)).toBeTruthy()
    expect(within(screen.getByTestId('rr-row-L-998')).getByText('历史过线类')).toBeTruthy()
    expect(within(screen.getByTestId('rr-row-L-997')).getByText('历史过线类')).toBeTruthy()
    expect(screen.getByTestId('rr-sum').textContent).toBe('历史过线类 4')
    expect(location).toBe('?tab=search&verdict=通过类')
  })

  it('精确定位 L-042 时直接显示历史和后续分项，保留汇总结论', async () => {
    const style = audited.rows.find(record => record.key === 'L-042')!
    const list = { ...LIST, ...auditedSource, rows: [style] }
    const full = { ...TEXT, ...auditedSource, data: { [style.key]: audited.texts[style.key] } }
    fetchMock.mockImplementation((url: string) => respond(String(url).includes('registry-text') ? full : list))
    renderAt('?tab=search&q=%3DL-042')
    const result = within(await screen.findByTestId('rr-row-L-042'))
    expect(result.getByText('部分成立')).toBeTruthy()
    expect(result.getByText(/相关风格 ETF 的部分同期收益已在雷达展示/)).toBeTruthy()
    const parts = within(result.getByRole('list', { name: 'L-042 分项判定' }))
    expect(parts.getByText(/历史检验 · R1/)).toBeTruthy()
    expect(parts.getByText('方向一致，幅度不足')).toBeTruthy()
    expect(parts.getByText('登记判为锁箱确认')).toBeTruthy()
    expect(result.getByRole('link', { name: '确认门槛与代理数据披露' }).getAttribute('href'))
      .toMatch(/\/blob\/[a-f0-9]{40}\/docs\/research\/style-rotation-2026-11-28\/confirm\/PREREG-confirm\.md$/)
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

  it('按性质筛选未归类项，保留原结论计数，支持深链接和清空', async () => {
    const sample = audited.rows.filter(record => ['L-014', 'L-038', 'L-059'].includes(record.key))
    const list = { ...LIST, ...auditedSource, rows: [...ROWS, ...sample] }
    const data = { ...TEXT.data, ...Object.fromEntries(sample.map(record => [record.key, audited.texts[record.key]])) }
    fetchMock.mockImplementation((url: string) => respond(String(url).includes('registry-text') ? { ...TEXT, ...auditedSource, data } : list))
    renderAt('?tab=search&nature=分项判定')
    const review = await screen.findByTestId('rr-row-L-038')
    expect(ids()).toEqual(['L-038'])
    expect(within(review).getByText(/K1、K2 证据不足，K3 不通过/)).toBeTruthy()
    expect(screen.getByTestId('rr-sum').textContent).toContain('未能归类 3')
    const nature = screen.getByLabelText<HTMLSelectElement>('未归类记录性质')
    expect(nature.value).toBe('分项判定')
    expect(screen.getByLabelText<HTMLSelectElement>('结论').value).toBe('未能归类')
    expect(within(nature).getByRole('option', { name: '复核或描述（1）' })).toBeTruthy()
    expect(within(nature).getByRole('option', { name: '分项判定（1）' })).toBeTruthy()
    fireEvent.change(nature, { target: { value: '撤回或停止' } })
    expect(ids()).toEqual(['L-059'])
    expect(location).toBe('?tab=search&nature=撤回或停止&verdict=未能归类')
    fireEvent.change(screen.getByLabelText('结论'), { target: { value: '不通过' } })
    expect(ids()).toEqual(['L-001'])
    expect(nature.value).toBe('')
    fireEvent.change(nature, { target: { value: '复核或描述' } })
    expect(ids()).toEqual(['L-014'])
    fireEvent.change(screen.getByLabelText('结论'), { target: { value: '' } })
    expect(nature.value).toBe('')
    expect(ids()).toHaveLength(6)
    fireEvent.change(nature, { target: { value: '复核或描述' } })
    fireEvent.click(screen.getByRole('button', { name: '清除筛选' }))
    expect(ids()).toHaveLength(6)
    expect(location).toBe('?tab=search')
    expect(fetchMock.mock.calls.every(([url]) => !String(url).includes('registry-text'))).toBe(true)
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

  it.each([
    ['旧版全文', { ...TEXT, registryVersion: 2 }],
    ['全文版本缺失', { ...TEXT, registryVersion: undefined }],
    ['登记簿哈希', { ...TEXT, ledgerSha256: 'b'.repeat(64) }],
    ['短线明细哈希', { ...TEXT, studiesSha256: 'c'.repeat(64) }],
    ['短线明细哈希字段缺失', { ...TEXT, studiesSha256: undefined }],
    ['全文编号', { ...TEXT, data: { 'L-001': TEXT.data['L-001'], 'L-002': '完整 2', 'L-003#2': '错配全文' } }],
  ])('%s不匹配时保留列表，展开与搜索都不用旧全文', async (_label, full) => {
    fetchMock.mockImplementation((url: string) => respond(String(url).includes('registry-text') ? full : LIST))
    renderAt()
    const item = await ready()
    fireEvent.click(within(item).getByRole('button', { name: /看全文/ }))
    expect((await within(item).findByRole('alert')).textContent).toContain('未能对应')
    expect(within(item).getByText('扣费后亏')).toBeTruthy()
    expect(within(item).queryByText(/缺口回补/)).toBeNull()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '缺口回补' } })
    expect(await screen.findByTestId('rr-empty')).toBeTruthy()
    expect(ids()).toEqual([])
  })

  it('旧版列表仍可读，重试从服务器获取同一版本的列表和全文', async () => {
    const oldList = { ...LIST, registryVersion: 2 }
    fetchMock.mockImplementation((url: string) => respond(String(url).includes('registry-text') ? TEXT : oldList))
    renderAt()
    const item = await ready()
    fireEvent.click(within(item).getByRole('button', { name: /看全文/ }))
    const problem = await within(item).findByRole('alert')
    serve()
    fireEvent.click(within(problem).getByRole('button', { name: '重试' }))
    expect(ids()).toEqual(['L-003', 'L-001', 'L-002'])
    expect(await within(item).findByText(/缺口回补/)).toBeTruthy()
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('registry-text'))).toHaveLength(2)
    expect(fetchMock.mock.calls.filter(([url]) => !String(url).includes('registry-text'))).toHaveLength(2)
  })
})

describe('「研究中」的页签', () => {
  it('从研究地图进入待复核列表，再按前推键精确定位，旧筛选不会残留', async () => {
    fetchMock.mockImplementation((url: string) => respond(String(url).includes('registry-text')
      ? { ...TEXT, ...auditedSource, data: audited.texts } : { ...LIST, ...auditedSource, rows: audited.rows }))
    render(<MemoryRouter initialEntries={['/invest/strategy-lab?tab=map']}><Probe /><StrategyLab /></MemoryRouter>)
    fireEvent.click(await screen.findByRole('link', { name: /核对尚未明确的历史登记/ }, { timeout: 5000 }))
    await screen.findByTestId('rr-row-L-007', {}, { timeout: 5000 })
    expect(screen.getByRole('tab', { name: '查研究' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByLabelText<HTMLSelectElement>('未归类记录性质').value).toBe('待复核')
    expect(ids()).toContain('L-009')
    expect(ids()).not.toContain('L-144')
    expect(ids()).not.toContain('L-014')
    expect(fetchMock.mock.calls.every(([url]) => !String(url).includes('registry-text'))).toBe(true)
    act(() => { void go(registryLink('L-093#2')) })
    const forward = await screen.findByTestId('rr-row-L-093#2')
    expect(ids()).toEqual(['L-093#2'])
    expect(screen.getByLabelText<HTMLSelectElement>('未归类记录性质').value).toBe('')
    fireEvent.click(within(forward).getByRole('button', { name: /看全文/ }))
    await within(forward).findByText(audited.texts['L-093#2'])
    act(() => { void go(registryLink('L-038')) })
    const record = await screen.findByTestId('rr-row-L-038')
    const candidates = await within(record).findByRole('list', { name: 'L-038 分项判定' })
    expect(within(candidates).getAllByRole('listitem')).toHaveLength(3)
    fireEvent.click(within(record).getByRole('button', { name: /看全文/ }))
    expect(within(record).getAllByRole('list', { name: 'L-038 分项判定' })).toHaveLength(1)
  })

  it('能按候选代码和原判查找，展开后分别核对撤下与前推', async () => {
    fetchMock.mockImplementation((url: string) => respond(String(url).includes('registry-text')
      ? { ...TEXT, ...auditedSource, data: audited.texts } : { ...LIST, ...auditedSource, rows: audited.rows }))
    renderAt('?tab=search&nature=分项判定&q=turnover_vol_20d 撤下')
    const record = await screen.findByTestId('rr-row-L-038')
    expect(ids()).toEqual(['L-038'])
    fireEvent.click(within(record).getByRole('button', { name: /看全文/ }))
    const parts = within(record).getByRole('list', { name: 'L-038 分项判定' })
    expect(within(parts).getAllByRole('listitem')).toHaveLength(3)
    expect(parts.textContent).toContain('不通过，撤下')
    expect(within(record).getByRole('link', { name: '核对分项报告' }).getAttribute('href')).toContain('/factorlab-confirm-2026Q4/RESULTS-cn.md')
  })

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
