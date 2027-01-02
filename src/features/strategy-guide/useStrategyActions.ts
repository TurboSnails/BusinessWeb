import { useEffect, useMemo, useState } from 'react'
import { loadDataJson } from '../../utils/dataJson'
import { loadDataSlice } from '../../utils/dataSlice'
import { parseDatasetMeta } from '../../utils/datasetEnvelope'
import { useMinuteClock } from '../../utils/useMinuteClock'
import { loadSpFunds } from '../investment-plan/loadSpFunds'
import { useRegistryList } from '../research-registry/useRegistry'
import { registryProblem } from '../research-registry/model'
import { sources, type Snapshots } from './daily'
import { bookKeys, forwardFile, forwardMap, type ForwardKey, type ForwardMap } from './forwardEvidence'

const compactKeys: ForwardKey[] = ['refill', 'cbond']
const files = Object.entries(sources)
const allFiles = [...files, ...bookKeys.filter(key => !(key in sources)).map(key => [key, forwardFile(key)])]
type Snapshot = { data: Snapshots & Partial<Record<ForwardKey, unknown>>; checked: Date }
const interval = 15 * 60_000

function loadActionSource(path: string, fresh: boolean) {
  // 首次展示时复用今日决策刚核对过的文件。手动刷新和定时核对始终向服务器确认。
  const options = { timeoutMs: 12_000, maxAgeMs: 10_000, fresh }
  const file = path + '.json'
  if (path === sources.premium) return loadSpFunds(options)
  if (path === sources.issuance) {
    return loadDataSlice(path + '-issues.json', file, body => Array.isArray(body.issues) && parseDatasetMeta(body).success, options)
  }
  if (path === sources.bonds || path === sources.breadth) {
    return loadDataSlice(path + '-latest.json', file, body => !!body.latest && parseDatasetMeta(body).success, options)
  }
  return loadDataJson(file, options)
}

// 目录、按目标看建议、行动清单共用同一次账本读取与判定。首页只加载行动用到的两份。
export function useStrategyActions(enabled = true, full = true) {
  const clock = useMinuteClock()
  const registry = useRegistryList(enabled)
  const { data, error, retry } = registry
  const registryIssue = error ? '登记簿暂时无法读取' : !data ? '正在核对研究登记'
    : registry.loading ? '正在核对前推记录和研究登记' : registryProblem(data)
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [updating, setUpdating] = useState(true)
  const [attempt, refresh] = useState(0)
  useEffect(() => {
    if (!enabled) return
    let active = true
    let busy = false
    let checked = 0
    async function update(fresh: boolean) {
      if (busy) return
      busy = true
      setUpdating(true)
      if (fresh) retry()
      const entries = await Promise.all((full ? allFiles : files).map(async ([key, path]) => {
        const file = await loadActionSource(path, fresh).catch(() => null)
        return [key, file] as const
      }))
      if (!active) return
      checked = Date.now()
      setSnapshot({ data: Object.fromEntries(entries), checked: new Date(checked) })
      setUpdating(false)
      busy = false
    }
    const resume = () => {
      if (!document.hidden && Date.now() - checked >= interval) void update(true)
    }
    void update(attempt > 0)
    const timer = window.setInterval(resume, 60_000)
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('focus', resume)
    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('focus', resume)
    }
  }, [attempt, enabled, full, retry])
  const now = snapshot && snapshot.checked > clock ? snapshot.checked : clock
  // 任意一边还在刷新时不混用两轮资料。非前推项目和已有持仓的风险提示继续显示。
  const checking = updating || !!registry.loading
  const forward = useMemo<ForwardMap>(() => snapshot && !checking
    ? forwardMap(snapshot.data, now, full ? bookKeys : compactKeys, { rows: data?.rows ?? [], issue: registryIssue })
    : {}, [snapshot, now, full, data, registryIssue, checking])
  return { snapshot, updating: checking, now, registry, registryIssue, forward, refresh: () => refresh(n => n + 1) }
}
