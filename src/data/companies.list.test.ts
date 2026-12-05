// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Company } from './companies'

// companyCore 用假实现：能看出列表走精简载荷时没有加载手工研究页分包
const resolveMarket = vi.fn((_m?: unknown): Promise<unknown> => Promise.reject(new Error('chunk failed')))
vi.mock('./companyCore', () => ({ resolveMarket: (...args: unknown[]) => resolveMarket(...(args as [])) }))
vi.mock('../features/company-valuation/model', () => ({ loadCompanyValuations: async () => new Map() }))

const co = (code: string, extra: Partial<Company> = {}): Company => ({
  code, name: code, market: 'us', sector: '信息技术', batch: 't', rating: '观察', headline: '', metrics: [['价格锚点', '1']], thesis: ['t'], risk: [], next: [], asOf: '', ...extra,
})
const AAPL = co('AAPL')
const WEC = co('WEC', { name: 'WEC能源' })
const slimRow = (code: string) => ({ code, name: code, market: 'us', sector: '信息技术', batch: 't', rating: '观察', headline: '', asOf: '' })
const listPayload = { schemaVersion: 3, market: 'us', datasetMeta: null, companies: [slimRow('AAPL'), slimRow('WEC')] }

const fakeCore = () => resolveMarket.mockImplementation(async () => ({
  base: [AAPL],
  merge: (g: Company[]) => [AAPL, ...g.filter(x => x.code !== 'AAPL')],
}))
const okJson = (data: unknown) => ({ ok: true, status: 200, json: async () => data }) as unknown as Response
const status = (n: number) => ({ ok: false, status: n, json: async () => ({}) }) as unknown as Response
const htmlPage = () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token <') } }) as unknown as Response

beforeEach(() => { vi.resetModules(); resolveMarket.mockReset(); fakeCore() })
afterEach(() => vi.unstubAllGlobals())

describe('公司库列表：精简载荷优先', () => {
  it('载荷有效时只请求 data/list/us.json，不加载全量公司 JSON 和手工研究分包', async () => {
    const fetchMock = vi.fn(async (url: string) => (String(url).endsWith('data/list/us.json') ? okJson(listPayload) : status(500)))
    vi.stubGlobal('fetch', fetchMock)
    const { useCompanyList } = await import('./companies')
    const { result } = renderHook(() => useCompanyList('us'))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current).toMatchObject({ partial: false, failed: false })
    expect(result.current.list.map(c => c.code)).toEqual(['AAPL', 'WEC'])
    expect(fetchMock.mock.calls.map(c => String(c[0]))).toEqual(['/data/list/us.json'])
    expect(resolveMarket).not.toHaveBeenCalled()
  })

  it('列表缓存与详情 / 其它入口隔离：之后 loadCompanies 仍拿完整公司（含 metrics、thesis）', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (String(url).endsWith('data/list/us.json') ? okJson(listPayload) : okJson([WEC]))))
    const { loadCompanyListResult, loadCompanies } = await import('./companies')
    const slim = await loadCompanyListResult('us')
    expect((slim.list[0] as Record<string, unknown>).metrics).toBeUndefined()
    const list = await loadCompanies('us')
    expect(list.find(c => c.code === 'WEC')?.thesis).toEqual(['t'])
    expect(list.find(c => c.code === 'AAPL')?.metrics).toEqual([['价格锚点', '1']])
  })

  it.each([
    ['HTTP 404', () => status(404)],
    ['HTML 200（应用壳）', htmlPage],
    ['旧格式数组', () => okJson([WEC])],
  ])('载荷不可用（%s）时回退全量路径，结果与原先相同', async (_label, failing) => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (String(url).includes('data/list/') ? failing() : okJson([WEC]))))
    const { loadCompanyListResult } = await import('./companies')
    const result = await loadCompanyListResult('us')
    expect(result.partial).toBe(false)
    expect(result.list.map(c => c.code)).toEqual(['AAPL', 'WEC'])
  })

  it('载荷与补全 JSON 都失败：partial + 手工公司；同页 retry 重新请求精简载荷并恢复', async () => {
    let healthy = false
    const fetchMock = vi.fn(async (url: string) => (healthy && String(url).endsWith('data/list/us.json') ? okJson(listPayload) : status(503)))
    vi.stubGlobal('fetch', fetchMock)
    const { useCompanyList } = await import('./companies')
    const { result } = renderHook(() => useCompanyList('us'))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current).toMatchObject({ partial: true, failed: false })
    expect(result.current.list.map(c => c.code)).toEqual(['AAPL'])
    healthy = true
    act(() => result.current.retry())
    await waitFor(() => expect(result.current.partial).toBe(false))
    expect(result.current.list.map(c => c.code)).toEqual(['AAPL', 'WEC'])
    // 完整结果之后走缓存，重新挂载不再请求
    const calls = fetchMock.mock.calls.length
    const again = renderHook(() => useCompanyList('us'))
    expect(again.result.current.loading).toBe(false)
    expect(again.result.current.list.map(c => c.code)).toEqual(['AAPL', 'WEC'])
    expect(fetchMock.mock.calls.length).toBe(calls)
  })

  it('载荷失败且手工研究分包也失败：failed，列表为空', async () => {
    resolveMarket.mockReset()
    resolveMarket.mockImplementation(() => Promise.reject(new Error('chunk failed')))
    vi.stubGlobal('fetch', vi.fn(async () => status(404)))
    const { useCompanyList } = await import('./companies')
    const { result } = renderHook(() => useCompanyList('us'))
    await waitFor(() => expect(result.current.loading).toBe(false))
    expect(result.current).toMatchObject({ failed: true, list: [] })
  })

  it('enabled=false 不发请求', async () => {
    const fetchMock = vi.fn(async () => okJson(listPayload))
    vi.stubGlobal('fetch', fetchMock)
    const { useCompanyList } = await import('./companies')
    const { result } = renderHook(() => useCompanyList('us', false))
    expect(result.current.list).toEqual([])
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
