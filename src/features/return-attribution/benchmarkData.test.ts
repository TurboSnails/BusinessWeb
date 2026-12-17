import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetDataJsonCache } from '../../utils/dataJson'
import { buildAllReturnBenchmarks } from '../../../vite-plugins/returnBenchmarks.mjs'
import { BENCHMARKS, loadBenchmark } from './benchmarkData'

const dataRoot = resolve(__dirname, '../../../public/data')
const bundlePath = resolve(__dirname, '../../../public/index-panorama/data-bundle.js')

const jsonResponse = (body: unknown, ok = true, status = ok ? 200 : 404) =>
  Response.json(body, { status })

const readData = (rel: string) => JSON.parse(readFileSync(resolve(dataRoot, rel), 'utf8')) as unknown

const panoramaPayloads = () => buildAllReturnBenchmarks(readFileSync(bundlePath, 'utf8'))

beforeEach(() => {
  resetDataJsonCache()
})

afterEach(() => {
  resetDataJsonCache()
  vi.unstubAllGlobals()
})

describe('BENCHMARKS', () => {
  it('csi300 为首，含 panorama 五只并保留 sse/hsi/spy/qqq；basis 口径固定', () => {
    expect(BENCHMARKS[0]?.id).toBe('csi300')
    expect(BENCHMARKS.map(b => b.id)).toEqual([
      'csi300', 'csi500', 'chinext', 'spx', 'ixic', 'sse', 'hsi', 'spy', 'qqq',
    ])
    for (const b of BENCHMARKS) {
      expect(['CNY', 'USD', 'HKD']).toContain(b.currency)
      if (b.id === 'spy' || b.id === 'qqq') expect(b.basis).toBe('ETF 复权收盘（含分红）')
      else expect(b.basis).toBe('价格指数，不含分红')
    }
  })
})

describe('loadBenchmark 防错', () => {
  it('未知 id / 已中止', async () => {
    await expect(loadBenchmark('nope', new AbortController().signal)).rejects.toThrow(/未知基准/)
    const ac = new AbortController()
    ac.abort()
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({})))
    await expect(loadBenchmark('sse', ac.signal)).rejects.toSatisfy(
      (e: unknown) => e instanceof DOMException || (e instanceof Error && e.name === 'AbortError'),
    )
  })

  it('指数日线：缺字段、空、乱序、重复、坏价', async () => {
    const bad = async (daily: unknown) => {
      resetDataJsonCache()
      vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ indexes: { sse: { daily } } })))
      return loadBenchmark('sse', new AbortController().signal)
    }
    await expect(bad(undefined)).rejects.toThrow(/daily/)
    await expect(bad([])).rejects.toThrow(/空/)
    await expect(bad([['2026-01-02', 100], ['2026-01-01', 101]])).rejects.toThrow(/升序/)
    await expect(bad([['2026-01-02', 100], ['2026-01-02', 101]])).rejects.toThrow(/重复/)
    await expect(bad([['2026-01-02', 0]])).rejects.toThrow(/价格无效/)
    await expect(bad([['2026-01-02', null]])).rejects.toThrow(/价格无效/)
    await expect(bad([['not-a-date', 100]])).rejects.toThrow(/日期无效/)
  })

  it('ETF：错标的、长度不一致', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: RequestInfo | URL) => {
        const u = String(url)
        if (u.includes('fx.json')) {
          return jsonResponse({ history: { dates: ['2026-01-02'], series: { USD: [7.1] } } })
        }
        return jsonResponse({ symbol: 'QQQ', dates: ['2026-01-02'], adjClose: [100] })
      }),
    )
    await expect(loadBenchmark('spy', new AbortController().signal)).rejects.toThrow(/标的不符/)

    resetDataJsonCache()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: RequestInfo | URL) => {
        const u = String(url)
        if (u.includes('fx.json')) {
          return jsonResponse({ history: { dates: ['2026-01-02'], series: { USD: [7.1] } } })
        }
        return jsonResponse({ symbol: 'SPY', currency: 'USD', dates: ['2026-01-02', '2026-01-03'], adjClose: [100] })
      }),
    )
    await expect(loadBenchmark('spy', new AbortController().signal)).rejects.toThrow(/长度不一致/)
  })

  it('ETF 非美元报价不能再按美元中间价折算', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo | URL) => String(url).includes('fx.json')
      ? jsonResponse({ history: { dates: ['2026-01-02'], series: { USD: [7.1] } } })
      : jsonResponse({ symbol: 'SPY', currency: 'CNY', dates: ['2026-01-02'], adjClose: [710] })))
    await expect(loadBenchmark('spy', new AbortController().signal)).rejects.toThrow(/币种不符/)
  })

  it('panorama 文件 id 不符则拒', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({
        id: 'csi500',
        prices: [['2020-01-10', 100]],
        source: 'x',
      })),
    )
    await expect(loadBenchmark('csi300', new AbortController().signal)).rejects.toThrow(/标的不符/)
  })

  it('人民币基准 fx 为空；外币读中间价并跳过 null', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: RequestInfo | URL) => {
        const u = String(url)
        if (u.includes('index-history')) {
          return jsonResponse({
            indexes: {
              sse: { daily: [['2026-01-02', 3000], ['2026-01-03', 3010]] },
              hsi: { daily: [['2026-01-02', 20000], ['2026-01-03', 20100]] },
            },
          })
        }
        return jsonResponse({
          history: {
            dates: ['2026-01-02', '2026-01-03', '2026-01-06'],
            series: { HKD: [0.9, null, 0.91], USD: [7.1, 7.2, 7.0] },
          },
        })
      }),
    )
    const sse = await loadBenchmark('sse', new AbortController().signal)
    expect(sse.fx).toEqual([])
    expect(sse.prices).toEqual([['2026-01-02', 3000], ['2026-01-03', 3010]])
    expect(sse.source).toMatch(/上证/)

    resetDataJsonCache()
    const hsi = await loadBenchmark('hsi', new AbortController().signal)
    expect(hsi.fx).toEqual([['2026-01-02', 0.9], ['2026-01-06', 0.91]])
    expect(hsi.source).toMatch(/人民币中间价 HKD/)
  })
})

describe('仓库真实样本', () => {
  const stubRealAndPanorama = () => {
    const panos = panoramaPayloads()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: RequestInfo | URL) => {
        const u = String(url)
        const m = u.match(/return-benchmark-([a-z0-9]+)\.json/i)
        if (m) {
          const payload = panos[m[1].toLowerCase()]
          if (!payload) return jsonResponse({}, false, 404)
          return jsonResponse(payload)
        }
        const name = u.replace(/^.*\/data\//, '')
        try {
          return jsonResponse(readData(name))
        } catch {
          return jsonResponse({}, false, 404)
        }
      }),
    )
  }

  it('csi300 为首项真实日线；周六空点已剔除', async () => {
    stubRealAndPanorama()
    const signal = new AbortController().signal
    const csi = await loadBenchmark('csi300', signal)
    expect(csi.fx).toEqual([])
    expect(csi.prices[0]).toEqual(['2005-01-04', 982.794])
    expect(csi.prices.at(-1)?.[0]).toBe(panoramaPayloads().csi300.prices.at(-1)?.[0])
    expect(csi.prices.length).toBeGreaterThan(5000)
    expect(csi.prices.some(([d]) => d === '2020-01-11')).toBe(false)
    expect(csi.source).toMatch(/未标注|未验证/)

    const spx = await loadBenchmark('spx', signal)
    expect(spx.fx.length).toBeGreaterThan(0)
    expect(spx.source).toMatch(/人民币中间价 USD/)
    expect(spx.prices.length).toBeGreaterThan(5000)
  })

  it('sse / hsi / spy / qqq 仍可用', async () => {
    stubRealAndPanorama()
    const signal = new AbortController().signal

    const sse = await loadBenchmark('sse', signal)
    expect(sse.fx).toEqual([])
    expect(sse.prices.length).toBeGreaterThan(200)
    expect(sse.source).toMatch(/上证/)

    const hsi = await loadBenchmark('hsi', signal)
    expect(hsi.prices.length).toBeGreaterThan(200)
    expect(hsi.fx.length).toBeGreaterThan(20)

    const spy = await loadBenchmark('spy', signal)
    expect(spy.prices[0][1]).toBeGreaterThan(0)
    expect(spy.prices.length).toBeGreaterThan(1000)
    expect(spy.source).toMatch(/SPY ETF/)

    const qqq = await loadBenchmark('qqq', signal)
    expect(qqq.prices.length).toBeGreaterThan(1000)
    expect(qqq.source).toMatch(/QQQ ETF/)
  })
})
