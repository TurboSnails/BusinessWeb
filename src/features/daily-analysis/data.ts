import { z } from 'zod'
import type { DailySnapshot } from './types'
import { canReplaceSnapshot } from './quality.mjs'
import { loadDataJson } from '../../utils/dataJson'

const CACHE_KEY = 'businessweb.daily-analysis.snapshots.v1'
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const parsed = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value
})
const count = z.number().int().nonnegative().max(100000).nullable()
const amount = z.number().finite().nonnegative().nullable()
const rate = z.number().min(0).max(100).nullable()
const boardStock = z.object({ code: z.string().regex(/^\d{6}$/), name: z.string().max(80), boards: z.number().int().nonnegative().max(1000) })
const index = z.object({ symbol: z.string().regex(/^(sh|sz|bj)\d{6}$/), code: z.string().regex(/^\d{6}$/), name: z.string().max(80), date, price: z.number().positive(), change: z.number().finite() })
const flow = z.object({ name: z.string().max(80), amount: z.number().finite() })
const stockCount = z.number().int().min(0).max(100000)
const quickBreadth = z.object({ up: stockCount, flat: stockCount, down: stockCount })
const sentimentBreadth = z.object({
  asOf: date,
  breadth: z.discriminatedUnion('status', [
    z.object({ status: z.literal('ready'), up: stockCount, down: stockCount, flat: stockCount, suspended: stockCount, total: stockCount }),
    z.object({ status: z.literal('incomplete'), quick: quickBreadth }),
    z.object({ status: z.literal('error'), quick: quickBreadth }),
  ]),
})
// 完整的情绪面，每日复盘页「市场情绪」用。哪一块对不上就整份不带，不影响快照其它数据
const pctValue = z.number().finite().nullable()
const sentimentStock = z.object({ code: z.string().regex(/^\d{6}$/), name: z.string().max(80), pct: z.number().finite() })
const sentimentFailed = z.object({ status: z.literal('error'), reason: z.string().max(500), quick: quickBreadth.optional() })
const BUCKET_KEYS = ['limitUp', 'above7', 'from5To7', 'from3To5', 'from0To3', 'flat', 'from0ToMinus3', 'fromMinus3ToMinus5', 'fromMinus5ToMinus7', 'belowMinus7', 'limitDown'] as const
const sentimentFull = z.object({
  asOf: date,
  sources: z.array(z.object({ id: z.string().max(80), label: z.string().max(100), url: z.string().url().startsWith('https://'), date: date.nullable(), status: z.enum(['ready', 'partial', 'unavailable', 'undated']), note: z.string().max(500), fetchedAt: z.string().max(40) })).max(20),
  breadth: z.discriminatedUnion('status', [
    z.object({
      status: z.literal('ready'), total: stockCount, up: stockCount, down: stockCount, flat: stockCount, suspended: stockCount, medianPct: pctValue,
      buckets: z.object(Object.fromEntries(BUCKET_KEYS.map(k => [k, stockCount])) as Record<typeof BUCKET_KEYS[number], typeof stockCount>),
    }),
    z.object({ status: z.literal('incomplete'), reason: z.string().max(500), expected: stockCount, received: stockCount.nullable(), quick: quickBreadth.optional() }),
    sentimentFailed,
  ]),
  turnover: z.discriminatedUnion('status', [z.object({ status: z.literal('ready'), amount: z.number().finite().nonnegative(), vsPreviousPct: pctValue, vsFiveDayAveragePct: pctValue }), sentimentFailed]),
  limitUp: z.discriminatedUnion('status', [z.object({ status: z.literal('ready'), yesterdayCount: stockCount, averagePct: pctValue, redRate: rate, reLimitUpCount: stockCount, brokenCount: stockCount, sealRate: rate }), sentimentFailed]),
  drawdown: z.discriminatedUnion('status', [z.object({ status: z.literal('ready'), threshold: z.number().finite(), count: stockCount, consecutiveCount: stockCount.nullable(), stocks: z.array(sentimentStock).max(10000) }), sentimentFailed]),
  weight: z.discriminatedUnion('status', [z.object({
    status: z.literal('ready'), indices: z.array(z.object({ symbol: z.string().max(20), code: z.string().max(20), name: z.string().max(80), change: z.number().finite() })).max(20), blueChips: z.array(sentimentStock).max(100),
    averagePct: pctValue, marketMedianPct: pctValue, strength: z.enum(['strong', 'weak', 'equal']).nullable(),
  }), sentimentFailed]),
})
export const snapshotSchema = z.object({
  sentiment: z.unknown().optional(),
  quickBreadth: quickBreadth.optional().catch(undefined),
  schemaVersion: z.literal(1), dataDate: date, fetchedAt: z.string().datetime(), session: z.enum(['intraday', 'closed', 'previous']),
  metrics: z.object({ ztCount: count, ztOpen: count, ztSealRate: rate, dtCount: count, dtOpen: count, dtSealRate: rate, volume: amount, upCount: count, downCount: count, lbCount: count, maxBoard: count, lbRate: rate }),
  indices: z.array(index).max(3), upStocks: z.array(boardStock).max(10000),
  ladder: z.array(z.object({ boards: z.number().int().min(2).max(1000), stocks: z.array(boardStock).max(10000) })).max(1000),
  rankings: z.object({ amount: z.array(index.extend({ amount, turnover: amount })).max(5), turnover: z.array(index.extend({ amount, turnover: amount })).max(5) }),
  flows: z.object({ inflow: z.array(flow).max(5), outflow: z.array(flow).max(5) }),
  sources: z.array(z.object({ id: z.enum(['indices', 'limitUp', 'brokenUp', 'limitDown', 'amountRank', 'turnoverRank', 'flows']), label: z.string().max(100), url: z.string().url().startsWith('https://'), date: date.nullable(), status: z.enum(['ready', 'partial', 'unavailable', 'undated']), note: z.string().max(500) })).min(1).max(7),
}).transform(({ sentiment: raw, ...rest }): DailySnapshot => {
  const sentiment = sentimentBreadth.safeParse(raw).data
  const full = sentimentFull.safeParse(raw).data
  const snapshot = full && full.asOf === rest.dataDate ? { ...rest, sentiment: full } : rest
  // 情绪面单独采集。只采用同一交易日、家数能核对的完整统计，不跨来源拼接单边数据。
  const { metrics } = snapshot
  if (metrics.upCount !== null || metrics.downCount !== null || sentiment?.asOf !== snapshot.dataDate) return snapshot
  // 明细没取完时只带上沪深两市的家数，另放一个字段，不冒充全市场
  if (sentiment.breadth.status !== 'ready') return { ...snapshot, quickBreadth: sentiment.breadth.quick }
  const { total, up, down, flat, suspended } = sentiment.breadth
  if (!total || up + down + flat + suspended !== total) return snapshot
  return { ...snapshot, metrics: { ...metrics, upCount: up, downCount: down } }
})

export function mergeSnapshots(...groups: DailySnapshot[][]): DailySnapshot[] {
  const rows = new Map<string, DailySnapshot>()
  for (const snapshot of groups.flat()) {
    const previous = rows.get(snapshot.dataDate)
    // 同一份快照在旧版本缓存中可能没有保留涨跌家数或市场情绪。
    const restored = previous && previous.fetchedAt === snapshot.fetchedAt
      && ((previous.metrics.upCount === null && previous.metrics.downCount === null
        && snapshot.metrics.upCount !== null && snapshot.metrics.downCount !== null)
        || (!previous.sentiment && !!snapshot.sentiment))
    if (!previous || restored || canReplaceSnapshot(previous, snapshot)) rows.set(snapshot.dataDate, snapshot)
  }
  return [...rows.values()].sort((a, b) => b.dataDate.localeCompare(a.dataDate)).slice(0, 60)
}

export function loadDailySnapshots(): DailySnapshot[] {
  try {
    const body: unknown = JSON.parse(localStorage.getItem(CACHE_KEY) ?? '[]')
    if (!Array.isArray(body)) return []
    return mergeSnapshots(body.flatMap(row => {
      const parsed = snapshotSchema.safeParse(row)
      return parsed.success ? [parsed.data] : []
    }))
  } catch { return [] }
}

const archiveSchema = z.object({ schemaVersion: z.literal(1), snapshots: z.array(snapshotSchema).max(60) })

/**
 * archive：'full' 读近 60 个交易日的完整归档（每日复盘页要翻历史、画趋势）；
 * 'latest' 只读最新一个快照（观察盘只用 snapshots[0]，约 60 KB 而非近 1 MB），取不到时退回完整归档。
 */
export type DailyArchiveMode = 'full' | 'latest'

const SOURCE_NAME: Record<DailySnapshot['sources'][number]['id'], string> = {
  indices: '大盘指数', limitUp: '涨停', brokenUp: '炸板', limitDown: '跌停', amountRank: '成交额排名', turnoverRank: '换手率排名', flows: '行业资金',
}

/** 写清是哪几块没取到，别让人以为整页都不能看 */
function missingText(sources: DailySnapshot['sources']): string | null {
  const missing = sources.filter(source => source.status === 'unavailable' || source.status === 'partial').map(source => SOURCE_NAME[source.id])
  return missing.length ? `${missing.join('、')}这次没取全，过一会儿刷新再看；其余数据可以正常看。` : null
}

export async function loadDailyAnalysis(
  signal: AbortSignal,
  { archive: mode = 'full' }: { archive?: DailyArchiveMode } = {},
): Promise<{ snapshots: DailySnapshot[]; liveError: string | null }> {
  const base = (import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '')
  const get = async (url: string, timeout: number): Promise<unknown> => {
    const controller = new AbortController()
    const onParentAbort = () => controller.abort(signal.reason)
    signal.addEventListener('abort', onParentAbort, { once: true })
    if (signal.aborted) onParentAbort()
    // L13：实时复盘超时（观察盘用 10s）；用 setTimeout 等价 AbortSignal.timeout，便于测试 fake timers
    const timer = setTimeout(
      () => controller.abort(new DOMException('TimeoutError', 'TimeoutError')),
      timeout,
    )
    try {
      // no-cache：每次都向服务器确认，未变时走 304，不重复下载
      const response = await fetch(url, { signal: controller.signal, cache: 'no-cache', headers: { Accept: 'application/json' } })
      if (!response.ok) throw new Error(`行情服务 HTTP ${response.status}`)
      return await response.json()
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', onParentAbort)
    }
  }
  const loadArchive = async (which: DailyArchiveMode): Promise<DailySnapshot[]> => {
    const file = which === 'latest' ? 'daily-analysis-latest.json' : 'daily-analysis.json'
    try {
      // 静态归档与观察盘、复盘页共享请求与会话缓存（实时复盘走 /api，不缓存）；zod 解析产出新对象，不改共享结果
      return archiveSchema.parse(await loadDataJson<unknown>(file, { signal, timeoutMs: 8000 })).snapshots
    } catch (error) {
      if (which === 'full' || signal.aborted) throw error
      return loadArchive('full')
    }
  }
  const [live, archive] = await Promise.allSettled([
    get(`${base}/api/daily-analysis`, 10_000).then(body => snapshotSchema.parse(body)),
    loadArchive(mode),
  ])
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
  const snapshots = mergeSnapshots(loadDailySnapshots(), archive.status === 'fulfilled' ? archive.value : [], live.status === 'fulfilled' ? [live.value] : [])
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(snapshots)) } catch { /* 无法缓存不影响已取得的数据。 */ }
  const liveError = live.status === 'rejected'
    ? '最新数据获取失败，继续显示已保存的复盘；请稍后刷新。'
    : missingText(live.value.sources)
  return { snapshots, liveError }
}
