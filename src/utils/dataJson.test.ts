import { afterEach, describe, expect, it, vi } from 'vitest'
import { DATA_JSON_CACHE_LIMIT, DataJsonError, dataJsonUrl, isAbortError, isMissingDataError, loadDataJson, loadDataText, loadSiteText, resetDataJsonCache, siteFileUrl } from './dataJson'

type Deferred = { resolve: (body: unknown) => void; reject: (error: unknown) => void; init?: RequestInit }

/** 每次调用都挂起，由测试手动 resolve/reject，便于观察并发与中止。 */
function deferredFetcher() {
  const calls: Deferred[] = []
  const fetcher = vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((resolve, reject) => {
    calls.push({
      init,
      resolve: body => resolve(new Response(JSON.stringify(body), { status: 200 })),
      reject,
    })
  }))
  return { fetcher: fetcher as unknown as typeof fetch, calls, spy: fetcher }
}

function okFetcher(body: (url: string) => unknown = url => ({ url })) {
  const spy = vi.fn(async (url: string) => new Response(JSON.stringify(body(url)), { status: 200 }))
  return { fetcher: spy as unknown as typeof fetch, spy }
}

afterEach(() => {
  resetDataJsonCache()
  vi.useRealTimers()
})

describe('loadDataJson', () => {
  it('resolves names against the base path and revalidates via ETag (no-cache)', async () => {
    const { fetcher, spy } = okFetcher()
    await loadDataJson('macro-us.json', { fetcher })
    expect(dataJsonUrl('macro-us.json')).toBe('/data/macro-us.json')
    expect(dataJsonUrl('/sub/x.json')).toBe('/data/sub/x.json')
    expect(spy).toHaveBeenCalledWith('/data/macro-us.json', expect.objectContaining({ cache: 'no-cache' }))
  })

  it('shares one in-flight request between concurrent callers', async () => {
    const { fetcher, calls, spy } = deferredFetcher()
    const a = loadDataJson('us-market-data.json', { fetcher })
    const b = loadDataJson('us-market-data.json', { fetcher })
    const other = loadDataJson('macro-us.json', { fetcher })
    expect(spy).toHaveBeenCalledTimes(2)
    calls[0].resolve({ series: { a: 1 } })
    calls[1].resolve({ series: {} })
    const [ra, rb] = await Promise.all([a, b, other])
    expect(ra).toEqual({ series: { a: 1 } })
    expect(rb).toBe(ra)
  })

  it('caches parsed results for the session; fresh bypasses the memory cache', async () => {
    const { fetcher, spy } = okFetcher()
    const first = await loadDataJson('macro-us.json', { fetcher })
    const second = await loadDataJson('macro-us.json', { fetcher })
    expect(second).toBe(first)
    expect(spy).toHaveBeenCalledTimes(1)
    const refreshed = await loadDataJson('macro-us.json', { fetcher, fresh: true })
    expect(spy).toHaveBeenCalledTimes(2)
    expect(refreshed).not.toBe(first)
    expect(await loadDataJson('macro-us.json', { fetcher })).toBe(refreshed)
  })

  it('evicts the least recently used file beyond the cache limit', async () => {
    const { fetcher, spy } = okFetcher()
    for (let i = 0; i < DATA_JSON_CACHE_LIMIT; i += 1) await loadDataJson(`f${i}.json`, { fetcher })
    await loadDataJson('f0.json', { fetcher }) // 命中并刷新最近使用顺序
    await loadDataJson('extra.json', { fetcher }) // 挤掉最久未用的 f1
    expect(spy).toHaveBeenCalledTimes(DATA_JSON_CACHE_LIMIT + 1)
    await loadDataJson('f0.json', { fetcher })
    expect(spy).toHaveBeenCalledTimes(DATA_JSON_CACHE_LIMIT + 1)
    await loadDataJson('f1.json', { fetcher })
    expect(spy).toHaveBeenCalledTimes(DATA_JSON_CACHE_LIMIT + 2)
  })

  it('aborting one caller does not cancel the shared request for others', async () => {
    const { fetcher, calls, spy } = deferredFetcher()
    const controller = new AbortController()
    const aborted = loadDataJson('us-market-data.json', { fetcher, signal: controller.signal })
    const kept = loadDataJson('us-market-data.json', { fetcher })
    controller.abort()
    await expect(aborted).rejects.toSatisfy(isAbortError)
    expect(calls[0].init?.signal?.aborted).toBe(false)
    calls[0].resolve({ ok: 1 })
    await expect(kept).resolves.toEqual({ ok: 1 })
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('a result finished after every caller aborted is still cached for the next caller', async () => {
    const { fetcher, calls, spy } = deferredFetcher()
    const controller = new AbortController()
    const aborted = loadDataJson('x.json', { fetcher, signal: controller.signal })
    controller.abort()
    await expect(aborted).rejects.toSatisfy(isAbortError)
    calls[0].resolve({ ok: 2 })
    await vi.waitFor(async () => expect(await loadDataJson('x.json', { fetcher })).toEqual({ ok: 2 }))
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('rejects immediately for an already-aborted signal, even on a cache hit', async () => {
    const { fetcher } = okFetcher()
    await loadDataJson('x.json', { fetcher })
    const controller = new AbortController()
    controller.abort()
    await expect(loadDataJson('x.json', { fetcher, signal: controller.signal })).rejects.toSatisfy(isAbortError)
  })

  it('does not cache failures, so a retry requests again', async () => {
    const spy = vi.fn()
      .mockResolvedValueOnce(new Response('missing', { status: 404 }))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(new Response('{"ok":true}', { status: 200 }))
    const fetcher = spy as unknown as typeof fetch
    const first = loadDataJson('x.json', { fetcher })
    await expect(first).rejects.toBeInstanceOf(DataJsonError)
    await expect(first).rejects.toMatchObject({ status: 404 })
    await expect(loadDataJson('x.json', { fetcher })).rejects.toThrow('Failed to fetch')
    await expect(loadDataJson('x.json', { fetcher })).resolves.toEqual({ ok: true })
    expect(spy).toHaveBeenCalledTimes(3)
  })

  it('does not cache invalid JSON', async () => {
    const spy = vi.fn()
      .mockResolvedValueOnce(new Response('<!doctype html>', { status: 200 }))
      .mockResolvedValueOnce(new Response('{"ok":1}', { status: 200 }))
    const fetcher = spy as unknown as typeof fetch
    await expect(loadDataJson('x.json', { fetcher })).rejects.toThrow()
    await expect(loadDataJson('x.json', { fetcher })).resolves.toEqual({ ok: 1 })
  })

  it('times out the shared request, rejects every waiter and allows a retry', async () => {
    vi.useFakeTimers()
    const spy = vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal!.reason))
    }))
    const fetcher = spy as unknown as typeof fetch
    const a = loadDataJson('slow.json', { fetcher, timeoutMs: 1000 })
    const b = loadDataJson('slow.json', { fetcher })
    const checks = Promise.all([
      expect(a).rejects.toMatchObject({ name: 'TimeoutError' }),
      expect(b).rejects.toMatchObject({ name: 'TimeoutError' }),
    ])
    await vi.advanceTimersByTimeAsync(1000)
    await checks
    void loadDataJson('slow.json', { fetcher }).catch(() => {})
    expect(spy).toHaveBeenCalledTimes(2)
  })

  it('keeps separate caches per injected fetcher, and resetDataJsonCache clears them', async () => {
    const one = okFetcher(() => ({ who: 1 }))
    const two = okFetcher(() => ({ who: 2 }))
    expect(await loadDataJson('x.json', { fetcher: one.fetcher })).toEqual({ who: 1 })
    expect(await loadDataJson('x.json', { fetcher: two.fetcher })).toEqual({ who: 2 })
    resetDataJsonCache()
    await loadDataJson('x.json', { fetcher: one.fetcher })
    expect(one.spy).toHaveBeenCalledTimes(2)
  })

  it('defaults to the global fetch at call time', async () => {
    const spy = vi.fn(async () => new Response('{"g":1}', { status: 200 }))
    vi.stubGlobal('fetch', spy)
    try {
      expect(await loadDataJson('x.json')).toEqual({ g: 1 })
      expect(await loadDataJson('x.json')).toEqual({ g: 1 })
      expect(spy).toHaveBeenCalledTimes(1)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('loadDataText / loadSiteText', () => {
  function textFetcher(body = 'line1\nline2\n') {
    const spy = vi.fn(async (_url: string, _init?: RequestInit) => new Response(body, { status: 200 }))
    return { fetcher: spy as unknown as typeof fetch, spy }
  }

  it('returns the raw text, revalidates via ETag and shares / caches like loadDataJson', async () => {
    const { fetcher, spy } = textFetcher()
    const [a, b] = await Promise.all([
      loadDataText('crypto-forward/l039.jsonl', { fetcher }),
      loadDataText('crypto-forward/l039.jsonl', { fetcher }),
    ])
    expect(a).toBe('line1\nline2\n')
    expect(b).toBe(a)
    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy).toHaveBeenCalledWith('/data/crypto-forward/l039.jsonl', expect.objectContaining({ cache: 'no-cache' }))
    await loadDataText('crypto-forward/l039.jsonl', { fetcher })
    expect(spy).toHaveBeenCalledTimes(1)
    await loadDataText('crypto-forward/l039.jsonl', { fetcher, fresh: true })
    expect(spy).toHaveBeenCalledTimes(2)
  })

  it('keeps text and JSON caches of the same file apart', async () => {
    const { fetcher, spy } = textFetcher('{"a":1}')
    expect(await loadDataText('x.json', { fetcher })).toBe('{"a":1}')
    expect(await loadDataJson('x.json', { fetcher })).toEqual({ a: 1 })
    expect(spy).toHaveBeenCalledTimes(2)
  })

  it('does not cache failures', async () => {
    const spy = vi.fn()
      .mockResolvedValueOnce(new Response('nope', { status: 404 }))
      .mockResolvedValueOnce(new Response('ok', { status: 200 }))
    const fetcher = spy as unknown as typeof fetch
    await expect(loadDataText('x.jsonl', { fetcher })).rejects.toMatchObject({ status: 404 })
    await expect(loadDataText('x.jsonl', { fetcher })).resolves.toBe('ok')
  })

  it('loadSiteText resolves against the site root', async () => {
    const { fetcher, spy } = textFetcher('# note')
    expect(siteFileUrl('/notes/a.md')).toBe('/notes/a.md')
    expect(await loadSiteText('notes/a.md', { fetcher })).toBe('# note')
    expect(spy).toHaveBeenCalledWith('/notes/a.md', expect.objectContaining({ cache: 'no-cache' }))
  })
})

describe('isMissingDataError', () => {
  it('treats 404 and the SPA index.html fallback (invalid JSON) as missing, other failures not', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockResolvedValueOnce(new Response('<!doctype html>', { status: 200 }))
      .mockResolvedValueOnce(new Response('', { status: 500 })) as unknown as typeof fetch
    const errors: unknown[] = []
    for (let i = 0; i < 3; i += 1) await loadDataJson('x.json', { fetcher }).catch((e: unknown) => errors.push(e))
    expect(errors.map(isMissingDataError)).toEqual([true, true, false])
    expect(isMissingDataError(new TypeError('Failed to fetch'))).toBe(false)
  })
})
