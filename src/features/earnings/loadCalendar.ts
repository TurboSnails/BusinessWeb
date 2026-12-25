// 财报前瞻 earnings-calendar.json 的共享读取：公司页徽章、候选池「财报临近」与「本周变化」、财报页共用一次请求。
// 请求去重与会话缓存由 loadDataJson 负责（失败不缓存，下次挂载再试）；这里另记一份解析结果，供组件首帧同步读取。
// 调用方中止（卸载）只让它自己不再等待，不取消共享请求——别的调用方可能还在等，结果也会留给下次使用。
import { useEffect, useState } from 'react'
import { loadDataJson } from '../../utils/dataJson'
import { asEarningsCalendar, type EarningsCalendar } from './model'

let loaded: EarningsCalendar | null = null

/** 读取并解析财报日历；失败或文件形状不对时返回 null。signal 中止后结果对该调用方无意义（返回 null）。 */
export function loadEarningsCalendar(signal?: AbortSignal): Promise<EarningsCalendar | null> {
  if (loaded) return Promise.resolve(loaded)
  return loadDataJson<unknown>('earnings-calendar.json', { signal })
    .then(body => {
      // 并发调用方共享同一份解析结果
      if (!loaded) loaded = asEarningsCalendar(body)
      return signal?.aborted ? null : loaded
    })
    .catch(() => null)
}

/** 测试用：清掉模块级缓存 */
export function resetEarningsCalendarCache(): void { loaded = null }

export interface EarningsCalendarState { cal: EarningsCalendar | null; loading: boolean }

/** 组件里读财报日历；卸载时中止（其他调用方仍在等时不影响它们） */
export function useEarningsCalendar(enabled = true): EarningsCalendarState {
  const [state, setState] = useState<EarningsCalendarState>(() => ({ cal: loaded, loading: enabled && !loaded }))
  useEffect(() => {
    if (!enabled) return
    if (loaded) { setState({ cal: loaded, loading: false }); return }
    setState({ cal: null, loading: true })
    const controller = new AbortController()
    void loadEarningsCalendar(controller.signal).then(cal => { if (!controller.signal.aborted) setState({ cal, loading: false }) })
    return () => controller.abort()
  }, [enabled])
  return state
}
