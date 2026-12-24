import { useEffect, useState } from 'react'
import { MID_TERM_THEMES, type MidTermTheme } from '../../data/midTermThemes'
import { loadDataJson } from '../../utils/dataJson'
import { isCalendarDate } from '../../utils/datasetEnvelope'
import { settled } from './outcomes'
import { REVIEW_DAY } from './review'

export const kinds = { risk: '风险提示', report: '新财报', price: '价格跨线', event: '事件到期' }
type Alert = {
  id: string; topic: string; kind: keyof typeof kinds; day: string; code: string; index?: number
  title: string; detail: string; source: string
}
type Snapshot = {
  day: string; baseline: string; models: number; missing: string[]; alerts: Alert[]
  quotes: Record<string, { day: string; value: number; source: string }>
  sources: { earnings: string; disclosures: string; news: string; actions: string }
}

const key = 'theme-monitor:reviewed:' + REVIEW_DAY
function readMarks(): Set<string> {
  try {
    const ids = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (Array.isArray(ids)) return new Set(ids.filter(id => typeof id === 'string'))
  } catch { /* 浏览器可能禁用本地存储 */ }
  return new Set()
}

function validate(data: Snapshot) {
  if (data.baseline !== REVIEW_DAY || !isCalendarDate(data.day) || !Number.isInteger(data.models) ||
    ![data.sources.earnings, data.sources.disclosures, data.sources.news, data.sources.actions].every(isCalendarDate) ||
    !Array.isArray(data.missing) || !data.missing.every(x => typeof x === 'string') ||
    !Object.values(data.quotes).every(q => isCalendarDate(q.day) && q.value > 0 && Number.isFinite(q.value)) ||
    !Array.isArray(data.alerts) || !data.alerts.every(a => {
      const theme = MID_TERM_THEMES.find(t => t.id === a.topic)
      return theme && Object.hasOwn(kinds, a.kind) && isCalendarDate(a.day) && a.day <= data.day &&
        [a.id,a.code,a.title,a.detail,a.source].every(v => typeof v === 'string') &&
        (a.code ? theme.companies.some(c => c.code === a.code) : a.index !== undefined && theme.catalysts[a.index]?.what === a.title)
    })) throw Error('复核数据与当前评级版本不匹配')
  return data
}

export function useMonitor() {
  const [data, setData] = useState<Snapshot>()
  const [failed, setFailed] = useState(false)
  const [marks, setMarks] = useState(readMarks)
  const [unsaved, setUnsaved] = useState(false)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    function fetchData() {
      loadDataJson<Snapshot>('theme-monitor/latest.json', { signal: controller.signal, fresh: true, timeoutMs: 12000 })
        .then(validate).then(snapshot => {
          if (controller.signal.aborted) return
          // 事件已经核对出结果，就不再催着复核
          setData({ ...snapshot, alerts: snapshot.alerts.filter(a => a.kind !== 'event' || !settled(a.topic as MidTermTheme['id'], a.title)) })
          setFailed(false)
        }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    }
    function sync(e: StorageEvent) {
      if (!e.key || e.key === key) setMarks(readMarks())
    }
    fetchData()
    window.addEventListener('focus', fetchData)
    window.addEventListener('storage', sync)
    return () => {
      controller.abort()
      window.removeEventListener('focus', fetchData)
      window.removeEventListener('storage', sync)
    }
  }, [revision])
  function toggle(id: string) {
    const next = new Set(marks)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setMarks(next)
    try {
      localStorage.setItem(key, JSON.stringify([...next]))
      setUnsaved(false)
    } catch { setUnsaved(true) }
  }
  const pending = data?.alerts.filter(a => !marks.has(a.id)) ?? []
  const stale = data && Date.now() - Date.parse(data.day + 'T00:00:00+08:00') > 48*3600000
  const status = failed ? '更新失败' : !data ? '加载中' : stale ? '数据滞后' : ''
  return { data, status, pending, marks, toggle, unsaved, refresh: () => setRevision(n => n + 1) }
}
