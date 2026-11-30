import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadCombinedStrategy, loadCombinedStrategyDataset, COMBINED_STRATEGY_URL, resetCombinedStrategyCache } from './load'
import { resetDataJsonCache } from '../../utils/dataJson'
import { combinedStrategyFixture } from './fixture'

afterEach(() => {
  resetCombinedStrategyCache()
  resetDataJsonCache()
  vi.restoreAllMocks()
})

describe('loadCombinedStrategy', () => {
  it('成功解析合法 JSON', async () => {
    const data = combinedStrategyFixture()
    const fetcher = vi.fn(async () => new Response(JSON.stringify(data), { status: 200 }))
    await expect(loadCombinedStrategy(fetcher as unknown as typeof fetch)).resolves.toMatchObject({
      ruleVersion: 'fusion-v1',
      current: { macroTier: 'lean-offense' },
    })
    expect(fetcher).toHaveBeenCalledWith(COMBINED_STRATEGY_URL, expect.objectContaining({ cache: 'no-cache' }))
  })

  it('HTTP 404 与静态托管回退成 HTML 都报「文件缺失」，其余 HTTP 错误带状态码', async () => {
    const missing = vi.fn(async () => new Response('nope', { status: 404 }))
    await expect(loadCombinedStrategy(missing as unknown as typeof fetch)).rejects.toThrow(/文件缺失/)
    const html = vi.fn(async () => new Response('<!doctype html><html></html>', { status: 200 }))
    await expect(loadCombinedStrategy(html as unknown as typeof fetch, true)).rejects.toThrow(/文件缺失/)
    const down = vi.fn(async () => new Response('', { status: 503 }))
    await expect(loadCombinedStrategy(down as unknown as typeof fetch, true)).rejects.toThrow(/HTTP 503/)
  })

  it('带统一外壳时返回数据日与是否过期', async () => {
    const data = {
      ...combinedStrategyFixture(),
      schemaVersion: 1, source: [{ id: 'macro-posture', url: null, fetchedAt: null }], asOf: '2026-11-02', generatedAt: '2026-11-03T00:00:00Z',
      frequency: 'daily', expectedLagDays: 5, calendar: 'us', units: {}, currency: null, status: 'complete',
    }
    const fetcher = vi.fn(async () => new Response(JSON.stringify(data), { status: 200 }))
    const { freshness } = await loadCombinedStrategyDataset(fetcher as unknown as typeof fetch)
    expect(freshness).toMatchObject({ asOf: '2026-11-02' })
    expect(typeof freshness?.stale).toBe('boolean')
  })

  it('结构异常抛错', async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ foo: 1 }), { status: 200 }))
    await expect(loadCombinedStrategy(fetcher as unknown as typeof fetch)).rejects.toThrow(/数据结构异常/)
  })
})
