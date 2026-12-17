import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadDailyAnalysis } from './data'
import { dailySnapshot } from './fixtures'

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })

function stubFetch(routes: Record<string, () => Response>) {
  const fetchMock = vi.fn(async (url: string) => {
    const hit = Object.entries(routes).find(([suffix]) => url.endsWith(suffix))
    return hit ? hit[1]() : new Response('<!doctype html>', { status: 200 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

const urls = (fetchMock: ReturnType<typeof stubFetch>) => fetchMock.mock.calls.map(([url]) => String(url))

afterEach(() => {
  vi.unstubAllGlobals()
  globalThis.localStorage?.clear()
})

describe('loadDailyAnalysis', () => {
  it("archive: 'latest' 只读最新快照文件，不下载完整归档；请求用 no-cache", async () => {
    const fetchMock = stubFetch({
      '/api/daily-analysis': () => json(dailySnapshot('2026-10-13')),
      'data/daily-analysis-latest.json': () => json({ schemaVersion: 1, snapshots: [dailySnapshot('2026-10-12')] }),
    })
    const result = await loadDailyAnalysis(new AbortController().signal, { archive: 'latest' })
    expect(result.snapshots.map(row => row.dataDate)).toEqual(['2026-10-13', '2026-10-12'])
    expect(urls(fetchMock).some(url => url.endsWith('data/daily-analysis.json'))).toBe(false)
    for (const [, init] of fetchMock.mock.calls as unknown as [string, RequestInit][]) expect(init.cache).toBe('no-cache')
  })

  it('最新快照文件取不到（静态托管兜底页）时退回完整归档', async () => {
    const fetchMock = stubFetch({
      '/api/daily-analysis': () => new Response('down', { status: 503 }),
      'data/daily-analysis.json': () => json({ schemaVersion: 1, snapshots: [dailySnapshot('2026-10-12'), dailySnapshot('2026-10-09')] }),
    })
    const result = await loadDailyAnalysis(new AbortController().signal, { archive: 'latest' })
    expect(result.snapshots.map(row => row.dataDate)).toEqual(['2026-10-12', '2026-10-09'])
    expect(urls(fetchMock).filter(url => url.includes('data/daily-analysis'))).toHaveLength(2)
  })

  it('默认读完整归档（每日复盘页要历史）', async () => {
    const fetchMock = stubFetch({
      '/api/daily-analysis': () => json(dailySnapshot('2026-10-12')),
      'data/daily-analysis.json': () => json({ schemaVersion: 1, snapshots: [dailySnapshot('2026-10-12'), dailySnapshot('2026-10-09')] }),
    })
    const result = await loadDailyAnalysis(new AbortController().signal)
    expect(result.snapshots).toHaveLength(2)
    expect(urls(fetchMock).some(url => url.endsWith('data/daily-analysis-latest.json'))).toBe(false)
  })

  it('实时 previous 快照不能覆盖同日已收盘归档（含 undated 资金流）', async () => {
    const closed = dailySnapshot('2026-12-17')
    closed.session = 'closed'
    closed.fetchedAt = '2026-12-17T07:15:00.000Z'
    closed.flows = { inflow: [{ name: '收盘资金流', amount: 1 }], outflow: [] }
    const live = dailySnapshot('2026-12-17')
    live.session = 'previous'
    live.fetchedAt = '2026-12-18T01:00:00.000Z'
    live.flows = { inflow: [{ name: '休市误采', amount: 99 }], outflow: [] }
    stubFetch({
      '/api/daily-analysis': () => json(live),
      'data/daily-analysis.json': () => json({ schemaVersion: 1, snapshots: [closed] }),
    })
    const result = await loadDailyAnalysis(new AbortController().signal)
    expect(result.snapshots[0].session).toBe('closed')
    expect(result.snapshots[0].flows.inflow[0]?.name).toBe('收盘资金流')
  })
})
