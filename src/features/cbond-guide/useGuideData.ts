import { useMinuteClock } from '../../utils/useMinuteClock'
import { useCallback, useEffect, useState } from 'react'
import { DatasetLoadError, loadDataset, type DatasetSchema } from '../../utils/dataJson'
import { alertsSchema, backtestSchema, forwardSchema, marketSchema } from './types'

type Failure = 'missing' | 'html' | 'invalid' | 'request'
type Result<T> = { kind: 'loading' } | { kind: 'ready'; data: T } | { kind: 'error'; reason: Failure }

const ERROR_TEXT: Record<Failure, string> = {
  missing: '数据尚未发布',
  html: '站点暂未返回数据',
  invalid: '数据无法识别',
  request: '暂时无法读取数据',
}

function failureOf(error: unknown): Failure {
  if (error instanceof DatasetLoadError) {
    if (error.kind === 'missing') return error.status === 404 ? 'missing' : 'html'
    if (error.kind === 'invalid') return 'invalid'
  }
  return 'request'
}

export function resultText(result: Result<unknown>): string {
  if (result.kind === 'loading') return '正在读取'
  return result.kind === 'error' ? ERROR_TEXT[result.reason] : ''
}

function useDataset<T>(path: string, schema: DatasetSchema<T>, refresh: number, fetcher?: typeof fetch) {
  const [result, setResult] = useState<Result<T>>({ kind: 'loading' })
  useEffect(() => {
    const controller = new AbortController()
    setResult({ kind: 'loading' })
    void loadDataset(path, schema, { fetcher, fresh: true, signal: controller.signal }).then(
      ({ data }) => { if (!controller.signal.aborted) setResult({ kind: 'ready', data }) },
      (error: unknown) => { if (!controller.signal.aborted) setResult({ kind: 'error', reason: failureOf(error) }) },
    )
    return () => controller.abort()
  }, [path, schema, refresh, fetcher])
  return result
}

export function useBondLists(fetcher?: typeof fetch) {
  const [request, setRequest] = useState({ refresh: 0, checked: new Date() })
  const now = useMinuteClock()
  const refresh = useCallback(() => {
    const checked = new Date()
    setRequest(previous => ({ refresh: previous.refresh + 1, checked }))
  }, [])

  useEffect(() => {
    const visible = () => { if (document.visibilityState === 'visible') refresh() }
    document.addEventListener('visibilitychange', visible)
    return () => document.removeEventListener('visibilitychange', visible)
  }, [refresh])

  return {
    forward: useDataset('cbond-forward/l093.json', forwardSchema, request.refresh, fetcher),
    alerts: useDataset('cbond-guide/alerts.json', alertsSchema, request.refresh, fetcher),
    refresh, checked: request.checked, now: now > request.checked ? now : request.checked, revision: request.refresh,
  }
}

export function useGuideData() {
  const lists = useBondLists()
  return {
    ...lists,
    backtest: useDataset('cbond-guide/backtest.json', backtestSchema, lists.revision),
    market: useDataset('cbond-guide/market.json', marketSchema, lists.revision),
  }
}
