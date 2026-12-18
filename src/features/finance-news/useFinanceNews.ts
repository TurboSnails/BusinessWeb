import { useCallback, useEffect, useState } from 'react'
import { isAbortError, loadDataset } from '../../utils/dataJson'
import { parseFinanceNews } from './parse'
import type { FinanceNewsView } from './types'

export type FinanceNewsState = { status: 'loading' } | { status: 'ready'; view: FinanceNewsView } | { status: 'error' }

/** 读取财经热点周文件（同一会话内与其他页面共享缓存）；retry 跳过会话缓存重读。 */
export function useFinanceNews(): { state: FinanceNewsState; retry: () => void } {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<FinanceNewsState>({ status: 'loading' })
  useEffect(() => {
    const controller = new AbortController()
    setState({ status: 'loading' })
    loadDataset('finance-news/week.json', null, { signal: controller.signal, fresh: attempt > 0 })
      .then(result => parseFinanceNews(result.data))
      .then(view => { if (!controller.signal.aborted) setState({ status: 'ready', view }) })
      .catch((error: unknown) => {
        if (!controller.signal.aborted && !isAbortError(error)) setState({ status: 'error' })
      })
    return () => controller.abort()
  }, [attempt])
  const retry = useCallback(() => setAttempt(value => value + 1), [])
  return { state, retry }
}
