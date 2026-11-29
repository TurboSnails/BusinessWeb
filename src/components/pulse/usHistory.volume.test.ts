import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { loadMarketVolume, resetUsHistoryCache } from './usHistory'

const days = Array.from({ length: 30 }, (_, i) => {
  const d = new Date(Date.UTC(2026, 0, 5 + i))
  return d.toISOString().slice(0, 10)
}).filter(d => { const w = new Date(`${d}T00:00:00Z`).getUTCDay(); return w !== 0 && w !== 6 })
const volume = { series: { volume: { unit: '亿股', history: days.map(d => [d, 200]) } } }

beforeEach(() => resetUsHistoryCache())
afterEach(() => vi.unstubAllGlobals())

it('先读构建期切片 us-market-volume.json，拿到就不再下载完整的 us-market-data.json', async () => {
  const f = vi.fn(async (url: string) => new Response(JSON.stringify(url.endsWith('us-market-volume.json') ? volume : { series: {} })))
  vi.stubGlobal('fetch', f)
  const rows = await loadMarketVolume()
  expect(rows?.length).toBeGreaterThanOrEqual(20)
  expect(f.mock.calls.map(([u]) => String(u))).toEqual([expect.stringMatching(/data\/us-market-volume\.json$/)])
})

it('切片缺失（SPA 回退成网页）时回退到完整文件', async () => {
  const f = vi.fn(async (url: string) => url.endsWith('us-market-volume.json')
    ? new Response('<!doctype html>', { status: 200 })
    : new Response(JSON.stringify(volume)))
  vi.stubGlobal('fetch', f)
  const rows = await loadMarketVolume()
  expect(rows?.length).toBeGreaterThanOrEqual(20)
  expect(f.mock.calls.map(([u]) => String(u).split('/').pop())).toEqual(['us-market-volume.json', 'us-market-data.json'])
})
