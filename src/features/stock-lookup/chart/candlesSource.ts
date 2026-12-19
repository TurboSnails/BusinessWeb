// 紧凑模式的数据适配器：读 /api/grid-market?kind=candles（company-chart/candles.ts 的 fetchCandles，与原公司详情 LwChart
// 完全相同的请求：同一来源、日线近 3 年）。周线由前端按自然周聚合，不再发请求；不调用 lookup-bars、不往前翻页、不取分钟线。
// 一个适配器实例只发一次请求（React StrictMode 下工作台的取数副作用会跑两遍，也只发一次）；失败后清掉缓存，重试时重新请求。
import { aggregateCandles, type HistoryCandle } from '../../../components/pulse/chinaHistory'
import { fetchCandles, type CandlesResult } from '../../company-chart/candles'
import type { Bar, BarsPage, StockLookupApi, Timeframe } from '../types'

/** 与原 LwChart 相同的超时 */
export const CANDLES_TIMEOUT_MS = 12_000

/** 日期 YYYY-MM-DD → 当日 00:00 UTC 秒；配合 timezone 'UTC'，横轴与读数显示的就是这个交易日 */
export function candleToBar(row: HistoryCandle): Bar {
  const [y, m, d] = row.date.split('-').map(Number)
  return { t: Date.UTC(y, m - 1, d) / 1000, o: row.open, h: row.high, l: row.low, c: row.close, v: row.volume }
}

export interface CandlesSource extends Pick<StockLookupApi, 'bars'> {
  /** 已取到的原始结果（来源、复权、取数时间），供图注与数据日期使用 */
  result(): CandlesResult | null
}

export function createCandlesSource(candleSymbol: string, opts: {
  fetchImpl?: typeof fetch
  timeoutMs?: number
  onLoad?: (r: CandlesResult) => void
} = {}): CandlesSource {
  let pending: Promise<CandlesResult> | null = null
  let done: CandlesResult | null = null
  const load = (): Promise<CandlesResult> => {
    if (pending) return pending
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? CANDLES_TIMEOUT_MS)
    pending = fetchCandles(candleSymbol, controller.signal, opts.fetchImpl)
      .then(r => { done = r; opts.onLoad?.(r); return r })
      .catch(e => {
        pending = null
        throw controller.signal.aborted ? new Error('行情请求超时') : e
      })
      .finally(() => clearTimeout(timer))
    return pending
  }
  return {
    result: () => done,
    async bars(_symbol: string, tf: Timeframe, before?: number): Promise<BarsPage> {
      const r = await load()
      const empty = before != null || (tf !== '1d' && tf !== '1w')
      const rows = empty ? [] : tf === '1w' ? aggregateCandles(r.rows, 'week') : r.rows
      return {
        symbol: candleSymbol,
        tf,
        bars: rows.map(candleToBar),
        hasMore: false,
        timezone: 'UTC',
        adjustment: r.adjustment === 'qfq' ? 'qfq' : r.adjustment === 'split' ? 'split' : 'none',
        source: r.source,
      }
    },
  }
}
