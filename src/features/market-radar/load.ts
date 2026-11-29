// 读取 public/data/market-radar.json（manager 维护契约）。页面只用本次加载。
// 综合策略页只需要当前读数，读同时生成的 market-radar-summary.json（约 9 KB，完整文件约 1.5 MB）。
import { useCallback, useEffect, useState } from 'react'
import type { RadarFile, RadarSummaryFile } from './types'

export type LoadState<T> =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: T }

export type RadarState = LoadState<RadarFile>
export type RadarSummaryState = LoadState<RadarSummaryFile>

const BASE = (import.meta as { env?: Record<string, string | undefined> }).env?.BASE_URL ?? '/'
const DATA_BASE = `${BASE.endsWith('/') ? BASE : `${BASE}/`}data/`
export const RADAR_URL = `${DATA_BASE}market-radar.json`
export const RADAR_SUMMARY_URL = `${DATA_BASE}market-radar-summary.json`
const TIMEOUT_MS = 15_000
export const STALE_DATA_MESSAGE = '数据版本过旧，请稍后刷新'

function isRadarCurrent(current: unknown): current is RadarFile['current'] {
  if (!current || typeof current !== 'object') return false
  const counts = (current as RadarFile['current']).counts
  if (!counts || typeof counts !== 'object') return false
  if (typeof counts.total !== 'number' || typeof counts.scored !== 'number' || typeof counts.core !== 'number') {
    return false
  }
  if (!counts.heat || typeof counts.heat !== 'object' || !counts.status || typeof counts.status !== 'object') {
    return false
  }
  return Array.isArray((current as RadarFile['current']).dimensions)
}

function isRadar(body: unknown): body is RadarFile {
  if (!body || typeof body !== 'object') return false
  const file = body as Partial<RadarFile>
  if (typeof file.ruleVersion !== 'string' || typeof file.generatedAt !== 'string') return false
  if (!isRadarCurrent(file.current)) return false
  if (!Array.isArray(file.indicators) || !file.backtest || typeof file.backtest !== 'object') return false

  const backtest = file.backtest as RadarFile['backtest']
  if (!Array.isArray(backtest.curves)) return false

  const sample = file.indicators[0] as Partial<RadarFile['indicators'][number]> | undefined
  if (sample) {
    if (typeof sample.valueText !== 'string' || typeof sample.status !== 'string') return false
  }

  return true
}

function isRadarSummary(body: unknown): body is RadarSummaryFile {
  if (!body || typeof body !== 'object') return false
  const file = body as Partial<RadarSummaryFile>
  if (typeof file.ruleVersion !== 'string' || typeof file.generatedAt !== 'string') return false
  if (!isRadarCurrent(file.current) || !Array.isArray(file.indicators)) return false
  const sample = file.indicators[0] as Partial<RadarSummaryFile['indicators'][number]> | undefined
  if (sample && (typeof sample.id !== 'string' || typeof sample.inScore !== 'boolean')) return false
  return true
}

async function fetchJson<T>(url: string, guard: (body: unknown) => body is T, fetcher: typeof fetch): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const response = await fetcher(url, { cache: 'no-cache', signal: controller.signal })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const body: unknown = await response.json()
    if (!guard(body)) throw new Error(STALE_DATA_MESSAGE)
    return body
  } finally {
    clearTimeout(timer)
  }
}

export function loadRadar(fetcher: typeof fetch = fetch): Promise<RadarFile> {
  return fetchJson(RADAR_URL, isRadar, fetcher)
}

/** 完整文件投影成摘要（摘要缺失或格式过旧时的退路） */
export function toRadarSummary(file: RadarFile): RadarSummaryFile {
  return {
    generatedAt: file.generatedAt,
    ruleVersion: file.ruleVersion,
    current: file.current,
    indicators: file.indicators.map(({ id, dimension, label, inScore, score }) => ({ id, dimension, label, inScore, score })),
  }
}

/** 先读摘要；摘要取不到（尚未部署、静态托管兜底页返回 HTML 等）时退回完整文件。 */
export async function loadRadarSummary(fetcher: typeof fetch = fetch): Promise<RadarSummaryFile> {
  try {
    return await fetchJson(RADAR_SUMMARY_URL, isRadarSummary, fetcher)
  } catch {
    return toRadarSummary(await loadRadar(fetcher))
  }
}

/** 同一次页面会话内只请求一次；失败后允许 retry() 再拉。 */
function makeCachedHook<T>(load: (fetcher?: typeof fetch) => Promise<T>) {
  let cache: Promise<T> | null = null
  function useCached(fetcher?: typeof fetch): LoadState<T> & { retry: () => void } {
    const [state, setState] = useState<LoadState<T>>({ status: 'loading' })
    const [attempt, setAttempt] = useState(0)
    const retry = useCallback(() => {
      cache = null
      setState({ status: 'loading' })
      setAttempt(n => n + 1)
    }, [])
    useEffect(() => {
      let alive = true
      const request = fetcher || attempt > 0 ? load(fetcher) : (cache ??= load())
      request.then(
        data => { if (alive) setState({ status: 'ready', data }) },
        (error: unknown) => {
          if (!fetcher) cache = null
          if (alive) setState({ status: 'error', message: error instanceof Error ? error.message : String(error) })
        },
      )
      return () => { alive = false }
    }, [fetcher, attempt])
    return { ...state, retry }
  }
  return { useCached, reset: () => { cache = null } }
}

const radarHook = makeCachedHook(loadRadar)
const summaryHook = makeCachedHook(loadRadarSummary)

/** 市场雷达页：完整文件（含每项指标历史与回测）。 */
export const useMarketRadar: (fetcher?: typeof fetch) => RadarState & { retry: () => void } = radarHook.useCached

/** 只要当前读数的页面（综合策略）：摘要文件。 */
export const useMarketRadarSummary: (fetcher?: typeof fetch) => RadarSummaryState & { retry: () => void } = summaryHook.useCached

/** 测试用：清空模块级缓存 */
export function resetRadarCache(): void {
  radarHook.reset()
  summaryHook.reset()
}
