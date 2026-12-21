import { afterEach, describe, expect, it, vi } from 'vitest'
import { resetDataJsonCache } from '../../utils/dataJson'
import { loadKlineIndex } from './indexLoader'
import { KlineMissingError } from './loader'
import { klineErrorText, loadKlineBars, loadKlineTrack } from './trackLoader'
import { makeBars, makeIndex, timingTrack } from './fixtures'

const html = (): Response => new Response('<!doctype html><html></html>', { status: 200, headers: { 'content-type': 'text/html' } })
const json = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
afterEach(() => { resetDataJsonCache(); vi.unstubAllGlobals() })

describe('loader', () => {
  it('站点对缺失文件返回 HTML 200 时识别为「数据尚未生成」', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => html()))
    await expect(loadKlineIndex()).rejects.toBeTruthy()
    await expect(loadKlineTrack('nope')).rejects.toBeInstanceOf(KlineMissingError)
    await expect(loadKlineBars('nope')).rejects.toBeInstanceOf(KlineMissingError)
    expect(klineErrorText(new KlineMissingError())).toBe('数据尚未生成')
  })

  it('404 同样是未生成；非法 id 不发请求', async () => {
    const spy = vi.fn(async () => new Response('', { status: 404 }))
    vi.stubGlobal('fetch', spy)
    await expect(loadKlineTrack('x')).rejects.toBeInstanceOf(KlineMissingError)
    spy.mockClear()
    await expect(loadKlineTrack('../etc')).rejects.toBeInstanceOf(KlineMissingError)
    expect(spy).not.toHaveBeenCalled()
  })

  it('读到三类文件，按 strategy-kline/ 路径取；统一外壳被拆开', async () => {
    const urls: string[] = []
    const env = (data: unknown): unknown => ({ schemaVersion: 1, asOf: '2026-12-21', source: [{ id: 'fx', url: null, fetchedAt: null }], generatedAt: '2026-12-21T00:00:00Z', frequency: 'static', expectedLagDays: 0, status: 'complete', calendar: 'days', units: {}, currency: null, data })
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(url)
      return json(url.includes('index') ? env(makeIndex('fx')) : url.includes('bars') ? env(makeBars()) : env(timingTrack()))
    }))
    expect(Object.keys((await loadKlineIndex()).ranks)).toEqual(['fx'])
    expect((await loadKlineTrack('fx-timing')).view).toBe('timing')
    expect((await loadKlineBars('fx-usd')).shape).toBe('ohlc')
    expect(urls).toEqual(['/data/strategy-kline/index.json', '/data/strategy-kline/fx-timing.json', '/data/strategy-kline/bars/fx-usd.json'])
  })

  it('结构不符报「数据文件结构异常」，不当成未生成', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json({ hello: 1 })))
    const err = await loadKlineTrack('fx').catch(e => e)
    expect(err).not.toBeInstanceOf(KlineMissingError)
    expect(klineErrorText(err)).toBe('数据文件结构异常')
  })
})
