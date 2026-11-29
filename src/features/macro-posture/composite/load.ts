// 读取 public/data/macro-posture.json（manager 维护）。页面、监测页签、大师页共用。
import { useEffect, useState } from 'react'
import { loadDataJson } from '../../../utils/dataJson'
import type { CompositeFile, CompositeState, TierDef, TierId } from './types'

const BASE = (import.meta as { env?: Record<string, string | undefined> }).env?.BASE_URL ?? '/'
export const COMPOSITE_URL = `${BASE.endsWith('/') ? BASE : `${BASE}/`}data/macro-posture.json`
const TIMEOUT_MS = 15_000

function isComposite(body: unknown): body is CompositeFile {
  if (!body || typeof body !== 'object') return false
  const file = body as Partial<CompositeFile>
  return typeof file.ruleVersion === 'string' && Array.isArray(file.tiers) && !!file.current
    && Array.isArray(file.outer) && !!file.backtest
}

export async function loadComposite(fetcher?: typeof fetch, fresh = false): Promise<CompositeFile> {
  // 与市场雷达、综合策略、大师页等共享请求与会话缓存（只读，不得原地修改）
  const body = await loadDataJson<unknown>('macro-posture.json', { fetcher, fresh, timeoutMs: TIMEOUT_MS })
  if (!isComposite(body)) throw new Error('数据结构异常')
  return body
}

let cache: Promise<CompositeFile> | null = null

/** 同一次页面会话内只请求一次；失败后允许下次重试（清缓存 + 递增 attempt）。 */
export function useCompositePosture(fetcher?: typeof fetch, attempt = 0): CompositeState {
  const [state, setState] = useState<CompositeState>({ status: 'loading' })
  useEffect(() => {
    let alive = true
    setState({ status: 'loading' })
    // attempt>0 时强制绕过会话缓存
    const request = fetcher || attempt > 0 ? loadComposite(fetcher, attempt > 0) : (cache ??= loadComposite())
    request.then(
      data => { if (alive) setState({ status: 'ready', data }) },
      (error: unknown) => {
        if (!fetcher) cache = null
        if (alive) setState({ status: 'error', message: error instanceof Error ? error.message : String(error) })
      },
    )
    return () => { alive = false }
  }, [fetcher, attempt])
  return state
}

/** 清掉模块缓存，配合页面侧 attempt 递增做同页重试 */
export function invalidateCompositeCache(): void {
  cache = null
}

export function tierDef(file: CompositeFile, id: TierId | null | undefined): TierDef | undefined {
  return id ? file.tiers.find(tier => tier.id === id) : undefined
}

/** 测试用：清空模块级缓存 */
export function resetCompositeCache(): void {
  cache = null
}
