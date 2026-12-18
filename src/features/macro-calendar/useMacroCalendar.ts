import { useCallback, useEffect, useState } from 'react'
import { isAbortError, loadDataset } from '../../utils/dataJson'
import { parseMacroCalendar, type MacroCalendar } from './model'

export type MacroCalendarState = { status: 'loading' } | { status: 'ready'; calendar: MacroCalendar } | { status: 'error' }

/** 读取宏观日历；retry 跳过会话缓存重读。 */
export function useMacroCalendar(): { state: MacroCalendarState; retry: () => void } {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<MacroCalendarState>({ status: 'loading' })
  useEffect(() => {
    const controller = new AbortController()
    setState({ status: 'loading' })
    loadDataset('macro-calendar.json', null, { signal: controller.signal, fresh: attempt > 0 })
      .then(result => parseMacroCalendar(result.data))
      .then(calendar => { if (!controller.signal.aborted) setState({ status: 'ready', calendar }) })
      .catch((error: unknown) => {
        if (!controller.signal.aborted && !isAbortError(error)) setState({ status: 'error' })
      })
    return () => controller.abort()
  }, [attempt])
  const retry = useCallback(() => setAttempt(value => value + 1), [])
  return { state, retry }
}
