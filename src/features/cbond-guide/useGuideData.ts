import { useMinuteClock } from '../../utils/useMinuteClock'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { DatasetLoadError, loadDataJson, loadDataset, type DatasetSchema, type LoadDataJsonOptions } from '../../utils/dataJson'
import { registryProblem } from '../research-registry/model'
import { useRegistryList } from '../research-registry/useRegistry'
import { forwardFile, forwardMap } from '../strategy-guide/forwardEvidence'
import { alertsSchema, backtestSchema, forwardSchema, marketSchema } from './types'

type Failure = 'missing' | 'html' | 'invalid' | 'request'
type Result<T> = { kind: 'loading'; previous?: T } | { kind: 'ready'; data: T } | { kind: 'error'; reason: Failure }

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

function datasetLoader<T>(path: string, schema: DatasetSchema<T>) {
  return async (options: LoadDataJsonOptions) => (await loadDataset(path, schema, options)).data
}

async function loadForward(options: LoadDataJsonOptions) {
  const path = forwardFile('cbond') + '.json'
  // 共享同一请求。名单显示用校验后的字段，前推复核用完整账本。
  const [parsed, original] = await Promise.allSettled([loadDataset(path, forwardSchema, options), loadDataJson(path, options)])
  if (parsed.status === 'rejected') throw parsed.reason
  if (original.status === 'rejected') throw original.reason
  return { data: parsed.value.data, raw: original.value }
}

const loadAlerts = datasetLoader('cbond-guide/alerts.json', alertsSchema)
const loadBacktest = datasetLoader('cbond-guide/backtest.json', backtestSchema)
const loadMarket = datasetLoader('cbond-guide/market.json', marketSchema)

function useDataset<T>(load: (options: LoadDataJsonOptions) => Promise<T>, refresh: number, fetcher?: typeof fetch): Result<T> {
  const [snapshot, setSnapshot] = useState<{ refresh: number; fetcher: typeof fetch | undefined; result: Result<T> }>()
  useEffect(() => {
    const controller = new AbortController()
    const settle = (result: Result<T>) => {
      if (!controller.signal.aborted) setSnapshot({ refresh, fetcher, result })
    }
    void load({ fetcher, fresh: true, signal: controller.signal }).then(
      data => settle({ kind: 'ready', data }),
      (error: unknown) => settle({ kind: 'error', reason: failureOf(error) }),
    )
    return () => controller.abort()
  }, [load, refresh, fetcher])
  if (snapshot?.fetcher !== fetcher || !snapshot) return { kind: 'loading' }
  if (snapshot.refresh === refresh) return snapshot.result
  return { kind: 'loading', previous: snapshot.result.kind === 'ready' ? snapshot.result.data : undefined }
}

export function useBondLists(fetcher?: typeof fetch, refreshRegistry?: () => void) {
  const [request, setRequest] = useState({ refresh: 0, checked: new Date() })
  const now = useMinuteClock()
  const refresh = useCallback(() => {
    const checked = new Date()
    setRequest(previous => ({ refresh: previous.refresh + 1, checked }))
    refreshRegistry?.()
  }, [refreshRegistry])

  useEffect(() => {
    const visible = () => { if (document.visibilityState === 'visible') refresh() }
    document.addEventListener('visibilitychange', visible)
    return () => document.removeEventListener('visibilitychange', visible)
  }, [refresh])

  const forward = useDataset(loadForward, request.refresh, fetcher)
  return {
    forward: forward.kind === 'ready' ? { kind: 'ready' as const, data: forward.data.data }
      : forward.kind === 'loading' ? { kind: 'loading' as const, previous: forward.previous?.data } : forward,
    rawForward: forward.kind === 'ready' ? forward.data.raw : forward.kind === 'loading' ? undefined : null,
    alerts: useDataset(loadAlerts, request.refresh, fetcher),
    refresh, checked: request.checked, now: now > request.checked ? now : request.checked, revision: request.refresh,
  }
}

export function useGuideData() {
  const registry = useRegistryList()
  const lists = useBondLists(undefined, registry.retry)
  const { forward, rawForward, now } = lists
  const { data, error, loading } = registry
  const evidence = useMemo(() => {
    if (loading || forward.kind === 'loading') return undefined
    const issue = error || !data ? '登记簿暂时无法读取' : registryProblem(data)
    return forwardMap({ cbond: rawForward }, now, ['cbond'], { rows: data?.rows ?? [], issue }).cbond
  }, [rawForward, forward.kind, now, data, error, loading])

  return {
    ...lists,
    evidence,
    backtest: useDataset(loadBacktest, lists.revision),
    market: useDataset(loadMarket, lists.revision),
  }
}
