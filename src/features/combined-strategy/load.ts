// 读取 public/data/combined-strategy.json（manager 维护契约）。页面只用本次加载。
import { useCallback, useEffect, useState } from 'react'
import { loadDataset } from '../../utils/dataJson'
import type { DatasetFreshness } from '../../utils/datasetEnvelope'
import type { CombinedStrategyFile } from './types'

export type CombinedStrategyState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: CombinedStrategyFile; freshness?: DatasetFreshness | null }

const BASE = (import.meta as { env?: Record<string, string | undefined> }).env?.BASE_URL ?? '/'
export const COMBINED_STRATEGY_URL = `${BASE.endsWith('/') ? BASE : `${BASE}/`}data/combined-strategy.json`
const TIMEOUT_MS = 15_000

function isCombinedStrategy(body: unknown): body is CombinedStrategyFile {
  if (!body || typeof body !== 'object') return false
  const file = body as Partial<CombinedStrategyFile>
  return file.ruleVersion === 'fusion-v1'
    && typeof file.generatedAt === 'string'
    && Boolean(file.current && typeof file.current === 'object')
    && Array.isArray(file.matrix)
    && Boolean(file.fusion && typeof file.fusion === 'object')
    && Array.isArray(file.timeline)
}

/** fresh：跳过会话缓存（重试时用，格式不对的文件已被解析缓存，不跳过会一直读到同一份） */
export async function loadCombinedStrategy(fetcher?: typeof fetch, fresh = false): Promise<CombinedStrategyFile> {
  return (await loadCombinedStrategyDataset(fetcher, fresh)).data
}

type Loaded = { data: CombinedStrategyFile; freshness: DatasetFreshness | null }

/** 同 loadCombinedStrategy，另带数据日与是否过期（统一外壳 + 交易日历）。文件缺失报「文件缺失」。 */
export async function loadCombinedStrategyDataset(fetcher?: typeof fetch, fresh = false): Promise<Loaded> {
  const { data, freshness } = await loadDataset<unknown>('combined-strategy.json', null, { fetcher, fresh, priority: 'high', timeoutMs: TIMEOUT_MS })
  if (!isCombinedStrategy(data)) throw new Error('数据结构异常')
  return { data, freshness }
}

let cache: Promise<Loaded> | null = null

/** 同一次页面会话内只请求一次；失败后允许 retry() 再拉。 */
export function useCombinedStrategy(fetcher?: typeof fetch): CombinedStrategyState & { retry: () => void } {
  const [state, setState] = useState<CombinedStrategyState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => {
    cache = null
    setState({ status: 'loading' })
    setAttempt(n => n + 1)
  }, [])
  useEffect(() => {
    let alive = true
    const request = fetcher ? loadCombinedStrategyDataset(fetcher, attempt > 0) : (cache ??= loadCombinedStrategyDataset(undefined, attempt > 0))
    request.then(
      ({ data, freshness }) => { if (alive) setState({ status: 'ready', data, freshness }) },
      (error: unknown) => {
        if (!fetcher) cache = null
        if (alive) setState({ status: 'error', message: error instanceof Error ? error.message : String(error) })
      },
    )
    return () => { alive = false }
  }, [fetcher, attempt])
  return { ...state, retry }
}

/** 测试用：清空模块级缓存 */
export function resetCombinedStrategyCache(): void {
  cache = null
}
