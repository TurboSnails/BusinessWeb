import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { DATA_JSON_CACHE_LIMIT, DataJsonError, DatasetLoadError, dataJsonUrl, datasetErrorText, isAbortError, isMissingDataError, loadDataJson, loadDataset, loadDataText, loadSiteText, resetDataJsonCache, siteFileUrl } from './dataJson'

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

  it('短时复用按请求完成时间计算，命中不续期，刷新和过期请求仍合并', async () => {
    vi.useFakeTimers()
    const { fetcher, spy } = okFetcher()
    const read = (fresh = false) => loadDataJson('same.json', { fetcher, maxAgeMs: 10_000, fresh })
    const first = await read()
    vi.advanceTimersByTime(9_999)
    expect(await read()).toBe(first)
    vi.advanceTimersByTime(1)
    const [second, shared] = await Promise.all([read(), read()])
    expect(second).not.toBe(first)
    expect(shared).toBe(second)
    expect(await read(true)).not.toBe(second)
    expect(spy).toHaveBeenCalledTimes(3)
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
      // 断线会自动再试一次，两次都失败才算这次读取失败
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(new Response('{"ok":true}', { status: 200 }))
    const fetcher = spy as unknown as typeof fetch
    const first = loadDataJson('x.json', { fetcher })
    await expect(first).rejects.toBeInstanceOf(DataJsonError)
    await expect(first).rejects.toMatchObject({ status: 404 })
    await expect(loadDataJson('x.json', { fetcher })).rejects.toThrow('网络没连上')
    await expect(loadDataJson('x.json', { fetcher })).resolves.toEqual({ ok: true })
    expect(spy).toHaveBeenCalledTimes(4)
  })

  it('断线或网关临时出错自动再请求一次；再失败才报错，404 不重试', async () => {
    const ok = () => new Response('{"n":1}', { status: 200 })
    const run = (...steps: (() => Response)[]) => {
      const spy = vi.fn(async () => (steps.length > 1 ? steps.shift()! : steps[0])())
      return { spy, result: loadDataJson('a.json', { fetcher: spy as unknown as typeof fetch }) }
    }
    const offline = () => { throw new TypeError('Failed to fetch') }
    const dropped = run(offline, ok)
    await expect(dropped.result).resolves.toEqual({ n: 1 })
    expect(dropped.spy).toHaveBeenCalledTimes(2)
    await expect(run(() => new Response('', { status: 503 }), ok).result).resolves.toEqual({ n: 1 })
    const dead = run(offline)
    await expect(dead.result).rejects.toThrow('网络没连上')
    expect(dead.spy).toHaveBeenCalledTimes(2)
    const gone = run(() => new Response('', { status: 404 }), ok)
    await expect(gone.result).rejects.toMatchObject({ status: 404 })
    expect(gone.spy).toHaveBeenCalledTimes(1)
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
  it('treats only 404 and the SPA index.html fallback as missing, not other invalid JSON or failures', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockResolvedValueOnce(new Response('<!doctype html>', { status: 200 }))
      .mockResolvedValueOnce(new Response('', { status: 500 }))
      .mockResolvedValueOnce(new Response('{"items":', { status: 200, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch
    const errors: unknown[] = []
    for (let i = 0; i < 4; i += 1) await loadDataJson('x.json', { fetcher }).catch((e: unknown) => errors.push(e))
    expect(errors.map(isMissingDataError)).toEqual([true, true, false, false])
    expect(isMissingDataError(new SyntaxError('bad JSON'))).toBe(false)
    expect(isMissingDataError(new TypeError('Failed to fetch'))).toBe(false)
  })
})

describe('loadDataset', () => {
  const meta = {
    schemaVersion: 2, source: [{ id: 'q', url: null, fetchedAt: null }], asOf: '2026-11-27', generatedAt: '2026-11-27T22:00:00Z',
    frequency: 'daily', expectedLagDays: 3, calendar: 'us', units: {}, currency: 'USD', status: 'complete',
  }
  const now = new Date('2026-11-30T18:00:00Z')
  const rows = z.array(z.object({ code: z.string() }))

  it('拆外壳、按 schema 校验载荷、按交易日历给出新鲜度', async () => {
    const { fetcher } = okFetcher(() => ({ ...meta, data: [{ code: 'AAA' }] }))
    const result = await loadDataset('us.json', rows, { fetcher, now })
    expect(result.data).toEqual([{ code: 'AAA' }])
    expect(result.meta?.asOf).toBe('2026-11-27')
    expect(result.freshness).toMatchObject({ asOf: '2026-11-27', lag: 0, stale: false })
  })

  it('数据日落后超过 expectedLagDays 时标过期', async () => {
    const { fetcher } = okFetcher(() => ({ ...meta, asOf: '2026-11-18', data: [] }))
    expect((await loadDataset('us.json', null, { fetcher, now })).freshness).toMatchObject({ stale: true, lag: 6 })
  })

  it('混合市场按各自日历判断，并保留 status=partial', async () => {
    const mixed = await loadDataset('lynch.json', null, {
      fetcher: okFetcher(() => ({ ...meta, currency: null, asOfByMarket: { us: '2026-11-27', cn: '2026-11-20', hk: '2026-11-27' }, data: [] })).fetcher,
      now,
    })
    expect(mixed.freshness).toMatchObject({ stale: true, partial: true })
    expect(mixed.freshness?.byMarket?.cn?.stale).toBe(true)
    expect(mixed.freshness?.byMarket?.us?.stale).toBe(false)
    expect(mixed.freshness?.detail).toContain('部分数据未更新')

    const partial = await loadDataset('dcf-prefill.json', null, { fetcher: okFetcher(() => ({ ...meta, status: 'partial', data: [] })).fetcher, now })
    expect(partial.freshness).toMatchObject({ stale: false, partial: true })
    expect(partial.freshness?.detail).toContain('部分数据未更新')
  })

  it('旧文件（没有外壳）照常读，meta 为 null；可给 legacyMeta 推算数据日', async () => {
    const { fetcher } = okFetcher(() => [{ code: 'AAA', date: '2026-11-27' }])
    const plain = await loadDataset('legacy.json', rows, { fetcher, now })
    expect([plain.meta, plain.freshness]).toEqual([null, null])
    const dated = await loadDataset('legacy.json', null, { fetcher, now, legacyMeta: () => ({ asOf: '2026-11-27', calendar: 'us', expectedLagDays: 3 }) })
    expect(dated.freshness?.stale).toBe(false)
  })

  it('非法日历日期无论来自外壳还是 legacyMeta 都归为 invalid', async () => {
    for (const asOf of ['2026-02-30', '2025-99-99']) {
      const enveloped = await loadDataset('invalid-date.json', null, { fetcher: okFetcher(() => ({ ...meta, asOf, data: [] })).fetcher, now }).catch((error: unknown) => error)
      expect(enveloped).toBeInstanceOf(DatasetLoadError)
      expect(enveloped).toMatchObject({ kind: 'invalid' })
    }
    const legacy = await loadDataset('legacy-invalid.json', null, {
      fetcher: okFetcher(() => []).fetcher, now,
      legacyMeta: () => ({ asOf: '2025-99-99', calendar: 'us', expectedLagDays: 3 }),
    }).catch((error: unknown) => error)
    expect(legacy).toMatchObject({ kind: 'invalid' })
  })

  it('404 与 HTML 回退报「文件缺失」，损坏 JSON 报「数据文件损坏」，结构不符报 invalid，其余 HTTP 错误带状态码', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response('', { status: 404 }))
      .mockResolvedValueOnce(new Response('<!doctype html><html></html>', { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...meta, data: [{ code: 1 }] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ...meta, asOf: '27/11/2026', data: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response('{"items":', { status: 200, headers: { 'content-type': 'application/json' } }))
      .mockResolvedValueOnce(new Response('', { status: 503 }))
      .mockResolvedValueOnce(new Response('', { status: 503 })) as unknown as typeof fetch
    const errors: DatasetLoadError[] = []
    for (const name of ['a.json', 'b.json', 'c.json', 'd.json', 'e.json', 'f.json']) await loadDataset(name, rows, { fetcher, now }).catch((e: DatasetLoadError) => errors.push(e))
    expect(errors.map(e => [e.kind, e.dataset])).toEqual([['missing', 'a.json'], ['missing', 'b.json'], ['invalid', 'c.json'], ['invalid', 'd.json'], ['invalid', 'e.json'], ['http', 'f.json']])
    expect(errors[0].message).toMatch(/文件缺失/)
    expect(errors[1].message).toMatch(/文件缺失/)
    expect(errors[2].message).toMatch(/0\.code/)
    expect(errors[4].message).toMatch(/数据文件损坏/)
    expect(errors.map(datasetErrorText)).toEqual(['数据文件缺失', '数据文件缺失', '数据结构异常', '数据结构异常', '数据文件损坏', '数据读取失败'])
  })

  it('调用方中止照常抛 AbortError（不包成数据错误）', async () => {
    const { fetcher } = deferredFetcher()
    const controller = new AbortController()
    const pending = loadDataset('slow.json', null, { fetcher, signal: controller.signal })
    controller.abort()
    await expect(pending).rejects.toSatisfy(isAbortError)
  })
})
