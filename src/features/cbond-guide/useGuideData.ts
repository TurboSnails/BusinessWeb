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

function useDataset<T>(path: string, schema: DatasetSchema<T>, refresh: number) {
  const [result, setResult] = useState<Result<T>>({ kind: 'loading' })
  useEffect(() => {
    const controller = new AbortController()
    setResult({ kind: 'loading' })
    void loadDataset(path, schema, { fresh: true, signal: controller.signal }).then(
      ({ data }) => { if (!controller.signal.aborted) setResult({ kind: 'ready', data }) },
      (error: unknown) => { if (!controller.signal.aborted) setResult({ kind: 'error', reason: failureOf(error) }) },
    )
    return () => controller.abort()
  }, [path, schema, refresh])
  return result
}

export function useGuideData() {
  const [request, setRequest] = useState({ refresh: 0, checked: new Date() })
  const [now, setNow] = useState(() => new Date())
  const refresh = useCallback(() => {
    const checked = new Date()
    setNow(checked)
    setRequest(previous => ({ refresh: previous.refresh + 1, checked }))
  }, [])

  useEffect(() => {
    const visible = () => { if (document.visibilityState === 'visible') refresh() }
    document.addEventListener('visibilitychange', visible)
    return () => document.removeEventListener('visibilitychange', visible)
  }, [refresh])

  useEffect(() => {
    // All date and action boundaries are at whole minutes in Beijing time.
    const timer = window.setTimeout(() => setNow(new Date()), 60_000 - (Date.now() % 60_000))
    return () => window.clearTimeout(timer)
  }, [now])

  return {
    forward: useDataset('cbond-forward/l093.json', forwardSchema, request.refresh),
    alerts: useDataset('cbond-guide/alerts.json', alertsSchema, request.refresh),
    backtest: useDataset('cbond-guide/backtest.json', backtestSchema, request.refresh),
    market: useDataset('cbond-guide/market.json', marketSchema, request.refresh),
    refresh, checked: request.checked, now,
  }
}
