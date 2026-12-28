import { useEffect, useMemo, useState } from 'react'
import { OWNER_ENTRY } from '../ownerPortfolio'
import { isCompleteQuote, ownerMarks, type Quotes } from '../ownerMarks'
import { useOwnerHistory } from './useOwnerHistory'

const codes = OWNER_ENTRY ? Object.keys(OWNER_ENTRY.prices) : []
const endpoint = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '') + '/api/market-data/owner-quotes'

export function useOwnerMarks(enabled = true) {
  const { book, status } = useOwnerHistory(codes, enabled && !!OWNER_ENTRY)
  const [latest, setLatest] = useState<Quotes | null>(null)
  // 第一次实时行情请求结束前（成功或失败），以及日线未读完时，数字只是建仓价，标签要说清楚
  const [quoteSettled, setQuoteSettled] = useState(false)
  useEffect(() => {
    if (!enabled) return
    if (!OWNER_ENTRY) return
    let active = true
    let pending = false
    async function refresh() {
      if (document.hidden || pending) return
      pending = true
      try {
        const response = await fetch(endpoint, { signal: AbortSignal.timeout(10000) })
        if (!response.ok) return
        const batch: unknown = await response.json()
        if (active && isCompleteQuote(batch, codes)) {
          setLatest(old => old && old.asOf >= batch.asOf ? old : batch)
        }
      } catch {
        // 保留最近一批完整行情及其时间，首次失败则显示收盘价或建仓价。
      } finally {
        pending = false
        if (active) setQuoteSettled(true)
      }
    }
    void refresh()
    const timer = window.setInterval(refresh, 60000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [enabled])
  const historyPending = status === 'idle' || status === 'loading'
  const loading = !latest && (historyPending || !quoteSettled)
  return useMemo(() => {
    if (!OWNER_ENTRY) return undefined
    const marks = ownerMarks(OWNER_ENTRY, book, latest)
    return { ...marks, historyPending, label: loading && !marks.hasMark ? '正在读取行情，暂按建仓价' : marks.label }
  }, [book, latest, loading, historyPending])
}
