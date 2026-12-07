import { useEffect, useRef, useState } from 'react'
import { DatasetLoadError, loadDataset } from '../../../utils/dataJson'
import { historySchema, latestSchema, liveSchema, type History, type Latest, type Live, type Quote } from './types'

const API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '')
type FileState<T> = { state: 'loading' | 'missing' | 'error' } | { state: 'ready'; data: T }
type RefreshState = 'idle' | 'loading' | 'ok' | 'error'
type LiveState = Live & { currentIds: Set<string> }
const errorState = (error: unknown) =>
  error instanceof DatasetLoadError && error.kind === 'missing' ? 'missing' : 'error'

export function useGpuRent() {
  const [latest, setLatest] = useState<FileState<Latest>>({ state: 'loading' })
  const [history, setHistory] = useState<FileState<History>>({ state: 'loading' })
  const [live, setLive] = useState<LiveState | null>(null)
  const [refreshState, setRefreshState] = useState<RefreshState>('idle')
  const requestRef = useRef<AbortController | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    void loadDataset('gpu-rent/latest.json', latestSchema, { signal }).then(
      ({ data }) => { if (!signal.aborted) setLatest({ state: 'ready', data }) },
      error => { if (!signal.aborted) setLatest({ state: errorState(error) }) },
    )
    void loadDataset('gpu-rent/history.json', historySchema, { signal }).then(
      ({ data }) => { if (!signal.aborted) setHistory({ state: 'ready', data }) },
      error => { if (!signal.aborted) setHistory({ state: errorState(error) }) },
    )
    return () => {
      controller.abort()
      requestRef.current?.abort()
    }
  }, [])

  async function refresh() {
    if (requestRef.current) return
    const request = new AbortController()
    requestRef.current = request
    setRefreshState('loading')
    const timer = setTimeout(() => request.abort(), 60_000)
    try {
      const res = await fetch(`${API_BASE}/api/ai-token-economics?view=gpu-live`, {
        cache: 'no-store',
        signal: request.signal,
      })
      if (!res.ok) throw new Error('refresh failed')
      const body = liveSchema.parse(await res.json())
      if (!body.series.length) throw new Error('no prices')
      setLive(previous => {
        const series = new Map(previous?.series.map(quote => [quote.id, quote]))
        const currentIds = new Set<string>()
        for (const quote of body.series) {
          const existing = series.get(quote.id)
          if (existing && Date.parse(existing.observedAt) > Date.parse(quote.observedAt)) continue
          series.set(quote.id, quote)
          currentIds.add(quote.id)
        }
        return { ...body, series: [...series.values()], currentIds }
      })
      setRefreshState('ok')
    } catch {
      setRefreshState('error')
    } finally {
      clearTimeout(timer)
      requestRef.current = null
    }
  }

  const saved = latest.state === 'ready' ? latest.data : null
  const quotes = new Map<string, Quote>(saved?.series.map(quote => [quote.id, quote]))
  const refreshedSources = new Map<string, Quote>()
  for (const quote of live?.series ?? []) {
    const previous = quotes.get(quote.id)
    if (previous && Date.parse(previous.observedAt) > Date.parse(quote.observedAt)) continue
    quotes.set(quote.id, quote)
    if (!live?.currentIds.has(quote.id)) continue
    const fromSource = refreshedSources.get(quote.source)
    if (!fromSource || Date.parse(quote.observedAt) > Date.parse(fromSource.observedAt)) {
      refreshedSources.set(quote.source, quote)
    }
  }

  return {
    latestState: latest.state, historyState: history.state,
    saved, history: history.state === 'ready' ? history.data : null, series: [...quotes.values()],
    liveSources: live?.sources, refreshedSources, refreshState, refresh,
  }
}
