import { afterEach, expect, it, vi } from 'vitest'
import { createTextLoader, loadTextFilter, resetSiteTextCache } from './load'
import { buildTextFilter, selectTextShards } from './textFilter'
import { prepareShard, queryTerms, searchText } from './search'
import type { SiteIndex } from './types'

const index: SiteIndex = {
  version: 1, generatedAt: '2026-12-30', entries: [], clusters: [], edges: [],
  text: ['a', 'b', 'c', 'd'].map(file => ({ kind: 'note', file, chunks: 1 })),
}
const shard = (e: string) => Response.json({ chunks: [{ e, x: e }] })

afterEach(() => { vi.unstubAllGlobals(); resetSiteTextCache() })

it('每个词独立筛选，正文、标题、大小写和非 BMP 字符与全量检索一致', async () => {
  const files = [
    { e: 'a', x: '腾讯和 MSFT 的资料' },
    { e: 'b', x: '中文资料', h: '港股腾讯' },
    { e: 'c', x: 'ETF 指数' },
    { e: 'd', x: '𠮷野家' },
  ].map(chunk => ({ kind: 'note', chunks: [chunk] }))
  const bits = files.map(file => String.fromCharCode(...buildTextFilter(file)))
  const fetcher = vi.fn(async (url: string) => Response.json(files[index.text.findIndex(r => url.endsWith(r.file))]))
  vi.stubGlobal('fetch', fetcher)
  const all = files.flatMap(prepareShard)
  const { signal } = new AbortController()
  const load = createTextLoader(index, signal)
  for (const q of ['没这个词', '腾讯', '腾讯 资料', '资料 港股', '腾讯 msft', '中 文', 'etf', '𠮷野']) {
    const selection = selectTextShards(bits, queryTerms(q))
    const { chunks, failed } = await load(selection)
    expect(failed).toBe(0)
    expect(searchText(q, chunks, new Map())).toEqual(searchText(q, all, new Map()))
    if (q === '没这个词') expect(fetcher).not.toHaveBeenCalled()
    if (q === '腾讯') expect(fetcher).toHaveBeenCalledTimes(2)
  }
  expect(fetcher).toHaveBeenCalledTimes(4)
})

it('版本错误或损坏的筛选表不能排除任何正文', async () => {
  const text = JSON.stringify(Object.fromEntries(index.text.map(r => [r.file, btoa('\0'.repeat(8192))])))
  const fetcher = vi.fn(async () => new Response(text))
  vi.stubGlobal('fetch', fetcher)
  const { signal } = new AbortController()
  const stale = { ...index, textFilter: 'site-text-pairs-0000000000000000.json' }
  expect(await loadTextFilter(stale, signal)).toBeNull()
  expect(fetcher).toHaveBeenCalledTimes(1)
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  const id = Array.from(new Uint8Array(digest, 0, 8), n => n.toString(16).padStart(2, '0')).join('')
  const current = { ...index, textFilter: `site-text-pairs-${id}.json` }
  expect(await loadTextFilter(current, signal)).toHaveLength(4)
})

it('保留成功分片；只重试缺失或损坏的部分，仍按清单顺序给同分结果排序', async () => {
  let recovered = false
  const fetcher = vi.fn(async (url: string) => {
    if (!recovered && url.endsWith('/b')) return new Response('', { status: 404 })
    if (!recovered && url.endsWith('/c')) return Response.json({ unrelated: true })
    return shard(url.slice(-1))
  })
  vi.stubGlobal('fetch', fetcher)
  const { signal } = new AbortController()
  const load = createTextLoader(index, signal)
  const partial = await load()
  expect(partial.failed).toBe(2)
  expect(partial.chunks.map(c => c.e)).toEqual(['a', 'd'])
  recovered = true
  const all = await load()
  expect(all.failed).toBe(0)
  expect(all.chunks.map(c => c.e)).toEqual(['a', 'b', 'c', 'd'])
  expect(fetcher.mock.calls.map(([url]) => url.slice(-1))).toEqual(['a', 'b', 'c', 'd', 'b', 'c'])
})

it('退出后停止下载和排队，下次进入能继续搜索', async () => {
  const ctl = new AbortController()
  const fetcher = vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_, reject) => {
    init.signal?.addEventListener('abort', () => reject(init.signal?.reason))
  }))
  vi.stubGlobal('fetch', fetcher)
  const request = createTextLoader(index, ctl.signal)()
  expect(fetcher).toHaveBeenCalledTimes(3)
  ctl.abort()
  await expect(request).rejects.toMatchObject({ name: 'AbortError' })
  expect(fetcher).toHaveBeenCalledTimes(3)
  vi.stubGlobal('fetch', async (url: string) => shard(url))
  const next = await createTextLoader(index, new AbortController().signal)()
  expect(next.chunks).toHaveLength(4)
})

it('快速换词不重复取相同正文，进行中的请求总数最多三个', async () => {
  const finish = new Map<string, () => void>()
  const fetcher = vi.fn((url: string) => new Promise<Response>(resolve => {
    const file = url.slice(-1)
    finish.set(file, () => resolve(shard(file)))
  }))
  vi.stubGlobal('fetch', fetcher)
  const load = createTextLoader(index, new AbortController().signal)
  const old = expect(load('1110')).rejects.toMatchObject({ name: 'AbortError' })
  const current = load('0111')
  expect(fetcher).toHaveBeenCalledTimes(3)
  finish.get('a')!()
  await vi.waitFor(() => expect(finish.has('d')).toBe(true))
  for (const file of ['d', 'c', 'b']) finish.get(file)!()
  await old
  expect((await current).chunks.map(c => c.e)).toEqual(['b', 'c', 'd'])
  expect(fetcher).toHaveBeenCalledTimes(4)
})
