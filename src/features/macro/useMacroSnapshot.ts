import { useEffect, useSyncExternalStore } from 'react'
import { loadDataJson } from '../../utils/dataJson'
import type { MacroSnapshot } from './indicators'
import type { CnKey } from './china'
import type { HkKey } from './hk'

const API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '')
export type MacroLive = 'idle' | 'loading' | 'live' | 'fallback'
type Snapshots = { us: MacroSnapshot; cn: MacroSnapshot<CnKey> | null; hk: MacroSnapshot<HkKey> | null }
type State = {
  data: Snapshots | null
  live: MacroLive
  error: boolean
  notice: string
}

// 一轮刷新中没有更新的序列仍可读，但不能沿用上轮的实时标记。
export function mergeSnapshot<T extends MacroSnapshot<string>>(old: T | null, fresh?: T | null): T | null {
  if (!fresh?.series || !Object.keys(fresh.series).length) return old
  const series = { ...fresh.series }
  for (const [key, previous] of Object.entries(old?.series ?? {})) {
    const incoming = fresh.series[key]
    if (!incoming?.latest || !Number.isFinite(incoming.latest.value) || incoming.latest.date < previous.latest.date) {
      series[key] = { ...previous, live: false }
    } else if (previous.long && (!incoming.long || incoming.long.length < previous.long.length)) {
      series[key] = { ...incoming, long: previous.long }
    }
  }
  return { ...fresh, series } as T
}
export const mergeLive = mergeSnapshot

const initial: State = { data: null, live: 'idle', error: false, notice: '' }
let state = initial
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
const read = () => state
function publish(patch: Partial<State>) {
  state = { ...state, ...patch }
  listeners.forEach(listener => listener())
}

let loading: Promise<void> | undefined
let updating: Promise<Snapshots | null> | undefined
let generation = 0

// 美国快照用于阶段计算。中国与港股独立降级，不阻断美国读数。
function loadSnapshots() {
  if (loading) return loading
  const version = generation
  loading = Promise.all([
    loadDataJson<MacroSnapshot>('macro-us.json'),
    loadDataJson<MacroSnapshot<CnKey>>('macro-cn.json').catch(() => null),
    loadDataJson<MacroSnapshot<HkKey>>('macro-hk.json').catch(() => null),
  ]).then(([us, cn, hk]) => {
    if (version !== generation) return
    if (!us?.series) throw new Error('美国快照缺失')
    const current = state.data
    publish({ error: false, data: {
      us: current?.us ?? us,
      cn: current?.cn ?? cn,
      hk: current?.hk ?? hk,
    } })
  }).catch(() => {
    if (version === generation) publish({ error: true })
  }).finally(() => {
    if (version === generation) loading = undefined
  })
  return loading
}

function refresh() {
  if (updating) return updating
  const version = generation
  publish({ live: 'loading', notice: '' })
  updating = fetch(API_BASE + '/api/macro', { cache: 'no-store' }).then(async response => {
    const body = await response.json()
    if (version !== generation) return null
    const old = state.data
    const us = mergeSnapshot<MacroSnapshot>(old?.us ?? null, body.us)
    if (!response.ok || !us || us === old?.us) throw new Error('宏观读数暂不可用')
    const data: Snapshots = {
      us, cn: mergeSnapshot(old?.cn ?? null, body.cn), hk: mergeSnapshot(old?.hk ?? null, body.hk),
    }
    const missing = body.warnings?.length ?? 0
    const at = new Date(us.fetchedAt || us.generatedAt).toLocaleString('zh-CN', {
      month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    })
    const notice = '已刷新：实时数据拉取于 ' + at + (missing ? '；' + missing + ' 项没拉到，沿用快照' : '')
    publish({ data, live: 'live', error: false, notice })
    return data
  }).catch(() => {
    if (version === generation) publish({ live: 'fallback', notice: '刷新失败，仍显示上次可用数据' })
    return null
  }).finally(() => {
    if (version === generation) updating = undefined
  })
  return updating
}

function retry() {
  publish({ error: false })
  void loadSnapshots()
}

/** 市场快览与投资计划首次自动核验，宏观温度按需刷新。各入口使用同一会话快照。 */
export function useMacroSnapshot({ enabled = true, auto = true } = {}) {
  const current = useSyncExternalStore(subscribe, read, read)
  useEffect(() => {
    if (!enabled) return
    if (!current.data && !current.error) void loadSnapshots()
    if (auto && current.data && current.live === 'idle') void refresh()
  }, [auto, enabled, current.data, current.error, current.live])
  return { ...current, snap: current.data?.us ?? null, refresh, retry }
}

export function resetMacroSnapshotCache(): void {
  generation++
  loading = undefined
  updating = undefined
  state = initial
}
