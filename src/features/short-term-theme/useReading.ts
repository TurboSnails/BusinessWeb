import { useEffect, useState } from 'react'
import { loadDataset, type DatasetResult } from '../../utils/dataJson'
import { asMoodVerdict, asReading, asUiData, SCAN_IDS, type Reading } from './model'
import { afterCnClose, previousLimitUp } from './moodSource'

const UI_FILES = import.meta.glob<unknown>('../../../docs/research/short-term-theme-2026-12-23/ui.json', { eager: true, import: 'default' })
/** 回测结论，构建时打进页面 */
export const UI = asUiData(Object.values(UI_FILES)[0])

const MOOD_FILES = import.meta.glob<unknown>('../../../docs/research/mood-composite-2026-12-23/ui.json', { eager: true, import: 'default' })
/** 情绪分的回测结论 */
export const MOOD_UI = asMoodVerdict(Object.values(MOOD_FILES)[0])

const SCAN_FILES = import.meta.glob<unknown>('../../../docs/research/short-term-scan-2026-12-23/ui.json', { eager: true, import: 'default' })
/** 第二批三条的回测结论 */
export const SCAN_UI = asUiData(Object.values(SCAN_FILES)[0], SCAN_IDS)

export function useReading() {
  const [load, setLoad] = useState<{ result?: DatasetResult<Reading>; error?: string }>({})
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    loadDataset<unknown>('short-term-theme.json', null, { signal: controller.signal, fresh: attempt > 0 })
      .then(res => {
        const data = asReading(res.data)
        if (!data || !previousLimitUp(data.mood, data.asOf)) setLoad({ error: '短线数据或样本记录待核对' })
        else if (!res.meta || res.meta.asOf !== data.asOf || !afterCnClose(res.meta, new Date())) {
          setLoad({ error: '短线数据的收盘时间待核对' })
        } else setLoad({ result: { ...res, data } })
      })
      .catch((e: unknown) => { if (!controller.signal.aborted) setLoad({ error: e instanceof Error ? e.message : '网络错误' }) })
    return () => controller.abort()
  }, [attempt])
  return { ...load, retry: () => { setLoad({}); setAttempt(n => n + 1) } }
}
