import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchPlanBars, PLAN_ADJUST } from './bars'

afterEach(() => vi.unstubAllEnvs())

const json = (body: unknown) => new Response(JSON.stringify(body))

describe('fetchPlanBars', () => {
  it('请求按分红比例复权（adjust=tr），并解析 trday', async () => {
    vi.stubEnv('VITE_MARKET_DIRECT', 'false')
    expect(PLAN_ADJUST).toBe('tr')
    const fetchImpl = vi.fn(async (url: string) => {
      const params = new URL(url, 'https://example.test').searchParams
      expect(params.get('adjust')).toBe('tr')
      expect(params.get('factor')).toBeNull()
      return json({
        startFactor: 1,
        data: { sh510880: { trday: [['2024-05-20', 2.961, 2.988, 2.993, 2.961], ['2024-05-21', '2.983', '2.999', '3.003', '2.982']] } },
      })
    })
    const { bars, source } = await fetchPlanBars('510880', fetchImpl as unknown as typeof fetch)
    expect(source).toContain('按分红比例复权')
    expect(bars).toEqual([
      { date: '2024-05-20', open: 2.961, high: 2.993, low: 2.961, close: 2.988 },
      { date: '2024-05-21', open: 2.983, high: 3.003, low: 2.982, close: 2.999 },
    ])
  })

  it('代理只回前复权 / 后复权时拒绝静默混用', async () => {
    vi.stubEnv('VITE_MARKET_DIRECT', 'false')
    const fetchImpl = vi.fn(async () => json({ data: { sz159915: { qfqday: [['2024-05-20', '1', '1', '1', '1']] } } }))
    await expect(fetchPlanBars('159915', fetchImpl)).rejects.toThrow(/trday/)
  })

  it('分页：较早一页与较新一页重叠一天、带上 startFactor，按重叠日缩放拼接', async () => {
    vi.stubEnv('VITE_MARKET_DIRECT', 'false')
    const day = (i: number) => new Date(Date.UTC(2020, 0, 1) + i * 86_400_000).toISOString().slice(0, 10)
    // 较新一页 640 根（第 1000–1639 天），价格 = 2；较早一页 300 根（第 701–1000 天），自身尺度价格 = 1
    const newer = Array.from({ length: 640 }, (_, i) => [day(1000 + i), 2, 2, 2, 2])
    const older = Array.from({ length: 300 }, (_, i) => [day(701 + i), 1, 1, 1, 1])
    const calls: URLSearchParams[] = []
    const fetchImpl = vi.fn(async (url: string) => {
      const params = new URL(url, 'https://example.test').searchParams
      calls.push(params)
      return calls.length === 1 ? json({ startFactor: 3, data: { sh510300: { trday: newer } } }) : json({ startFactor: 3, data: { sh510300: { trday: older } } })
    })
    const { bars } = await fetchPlanBars('510300', fetchImpl as unknown as typeof fetch)
    expect(calls[1].get('end')).toBe(day(1000))
    expect(calls[1].get('factor')).toBe('3')
    expect(bars).toHaveLength(939)
    expect(bars[0]).toEqual({ date: day(701), open: 2, high: 2, low: 2, close: 2 })
  })

  it('直连腾讯：取不复权与前复权两份，本地合成比例复权（前复权减法 → 比例）', async () => {
    vi.stubEnv('VITE_MARKET_DIRECT', 'true')
    const days = Array.from({ length: 40 }, (_, i) => new Date(Date.UTC(2025, 0, 1) + i * 86_400_000).toISOString().slice(0, 10))
    // 第 30 天除息 0.2：不复权每天涨 0.01、除息日跳低 0.2；前复权（减法）把除息前的价格都减 0.2
    const rawClose = (i: number) => 4 + 0.01 * i - (i >= 30 ? 0.2 : 0)
    const qfqClose = (i: number) => rawClose(i) - (i < 30 ? 0.2 : 0)
    const rows = (f: (i: number) => number) => days.map((d, i) => [d, ...Array(4).fill(f(i).toFixed(3))])
    const fetchImpl = vi.fn(async (url: string) => {
      const param = new URL(url).searchParams.get('param')!
      return json({ data: { sh510880: param.endsWith(',qfq') ? { qfqday: rows(qfqClose) } : { day: rows(rawClose) } } })
    })
    const { bars } = await fetchPlanBars('510880', fetchImpl as unknown as typeof fetch)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(bars.at(-1)!.close).toBeCloseTo(rawClose(39), 6)
    // 除息前的涨幅按不复权的比例（4.29 / 4），不是前复权的减法比例（4.09 / 3.8）
    expect(bars[29].close / bars[0].close).toBeCloseTo(4.29 / 4, 5)
    // 除息日收益 = (不复权收盘 + 分红) / 前一天收盘
    expect(bars[30].close / bars[29].close).toBeCloseTo((rawClose(30) + 0.2) / rawClose(29), 5)
  })
})
