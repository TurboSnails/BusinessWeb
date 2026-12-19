import { describe, expect, it, vi } from 'vitest'
import { candlesUrl } from '../../company-chart/candles'
import { candleToBar, createCandlesSource } from './candlesSource'

const rows = [
  ['2026-12-14', '10', '11', '11.5', '9.5', '100'],
  ['2026-12-15', '11', '12', '12.5', '10.5', '200'],
  ['2026-12-18', '12', '11', '12.2', '10.8', '150'],
  ['2026-12-21', '11', '13', '13.5', '10.9', '300'],
]
const okFetch = () => vi.fn(async () => new Response(JSON.stringify({ data: { sh600519: { qfqday: rows } } }), { status: 200 }))

describe('kind=candles 适配器（紧凑模式）', () => {
  it('请求与原公司详情 LwChart 完全相同（candlesUrl），日 / 周线切换、多次取数只发一次请求', async () => {
    const fetchImpl = okFetch()
    const src = createCandlesSource('sh600519', { fetchImpl })
    const [a, b] = await Promise.all([src.bars('sh600519', '1d'), src.bars('sh600519', '1d')])
    const week = await src.bars('sh600519', '1w')
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(String((fetchImpl.mock.calls[0] as unknown[])[0])).toBe(candlesUrl('sh600519'))
    expect(String((fetchImpl.mock.calls[0] as unknown[])[0])).toMatch(/kind=candles&symbol=sh600519&begin=\d{4}-\d{2}-\d{2}&end=/)
    expect(a.bars).toHaveLength(4)
    expect(b.bars).toEqual(a.bars)
    expect(week.bars).toHaveLength(2) // 两个自然周
    expect(week.bars[0]).toMatchObject({ o: 10, c: 11, h: 12.5, l: 9.5, v: 450 })
    expect(a).toMatchObject({ hasMore: false, timezone: 'UTC', adjustment: 'qfq', source: 'tencent' })
    expect(src.result()?.rows).toHaveLength(4)
  })

  it('不翻页、不给分钟线：带 before 或其他周期返回空页，也不再请求', async () => {
    const fetchImpl = okFetch()
    const src = createCandlesSource('sh600519', { fetchImpl })
    await src.bars('sh600519', '1d')
    expect((await src.bars('sh600519', '1d', 1_700_000_000)).bars).toEqual([])
    expect((await src.bars('sh600519', '5m')).bars).toEqual([])
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('失败后可重试；超时给出中文', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response('x', { status: 502 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { sh600519: { qfqday: rows } } }), { status: 200 }))
    const src = createCandlesSource('sh600519', { fetchImpl })
    await expect(src.bars('sh600519', '1d')).rejects.toThrow('行情服务暂时不可用')
    expect((await src.bars('sh600519', '1d')).bars).toHaveLength(4)

    const hang = vi.fn((_u: string, init?: RequestInit) => new Promise<Response>((_r, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
    }))
    const slow = createCandlesSource('sh600519', { fetchImpl: hang as unknown as typeof fetch, timeoutMs: 10 })
    await expect(slow.bars('sh600519', '1d')).rejects.toThrow('行情请求超时')
  })

  it('日期按交易日落在 UTC 0 点', () => {
    expect(candleToBar({ date: '2026-12-18', open: 1, high: 2, low: 0.5, close: 1.5, volume: 9 }).t).toBe(Date.UTC(2026, 11, 18) / 1000)
  })
})
