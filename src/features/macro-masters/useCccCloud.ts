import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Point } from '../us-market/model'

class CloudError extends Error {}
const endpoint = '/api/market-data/ccc-sync?device=1'
type Cloud = { status: 'loading' | 'locked' | 'error' | 'ready'; rows?: Point[]; error?: string }

async function request(method: 'GET' | 'POST' | 'DELETE', signal: AbortSignal, code?: string) {
  const response = await fetch(endpoint, {
    method, credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal,
    headers: code ? { Authorization: 'Bearer ' + code } : undefined,
  })
  if (response.status === 401) throw new CloudError('同步码无效，请核对后重试。')
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
    throw new CloudError('私有存档暂时不可用。')
  }
  return response.json()
}

function parseRows(result: Record<string, unknown>): Point[] {
  const rows = result.observations
  if (result.series !== 'BAMLH0A3HYC' || result.unit !== 'bp' || !Array.isArray(rows)
    || rows.length < 2400 || rows.length > 3000 || rows.at(-1)?.[0] !== result.asOf
    || !rows.every((r,i) => Array.isArray(r) && r.length === 2 && typeof r[0] === 'string'
      && /^\d{4}-\d{2}-\d{2}$/.test(r[0]) && Number.isFinite(Date.parse(r[0]))
      && new Date(r[0]).toISOString().slice(0,10) === r[0] && (!i || rows[i-1][0] < r[0])
      && Number.isInteger(r[1]) && r[1] > 0 && r[1] < 10000)) {
    throw new CloudError('云端历史校验失败。')
  }
  return rows
}

// 仅在主站请求。只读授权由浏览器随请求发送，历史和同步码均不写入本地存储。
export function useCccCloud(enabled: boolean) {
  const [cloud, setCloud] = useState<Cloud>({status:'loading'})
  const pending = useRef<AbortController | null>(null)
  const run = useCallback(async (action: 'read' | 'connect' | 'disconnect', code?: string) => {
    if (!enabled) return
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)])
    setCloud({status:'loading'})
    try {
      if (action === 'disconnect') {
        const result = await request('DELETE', signal)
        if (result.connected !== false) throw new CloudError('断开失败。')
        if (!controller.signal.aborted) setCloud({status:'locked'})
        return
      }
      if (action === 'connect') await request('POST', signal, code)
      const result = await request('GET', signal)
      if (controller.signal.aborted) return
      if (result.connected === false) {
        if (action === 'connect') throw new CloudError('未能记住授权，请允许主站使用 Cookie。')
        setCloud({status:'locked'})
      } else {
        setCloud({status:'ready', rows:parseRows(result)})
      }
    } catch (e) {
      if (controller.signal.aborted) return
      const error = action === 'disconnect' ? '未确认断开，请重试。'
        : e instanceof CloudError ? e.message : '暂时无法读取云端历史，请重试。'
      setCloud({status:'error',error})
    }
  }, [enabled])
  useEffect(() => {
    if (!enabled) return
    void run('read')
    return () => pending.current?.abort()
  }, [enabled, run])
  return useMemo(() => enabled ? { ...cloud, run } : undefined, [enabled, cloud, run])
}
