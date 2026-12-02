// 读牛熊周期面板用的数据文件（与 /monitor?tab=market-cycle 共享 loadDataJson 会话缓存）。
// 部分文件失败时照样展示，缺的维度显示数据不足；全部失败才报错。
import { useCallback, useEffect, useState } from 'react'
import { loadDataJson } from '../../../utils/dataJson'
import { automaticSchema, breadthSchema, loadState, macroSchema, snapshotSchema } from '../../market-cycle/storage'
import type { CycleSnapshot, MacroContext, ManualDimension, Market, Observation } from '../../market-cycle/engine'
import type { AutomaticSnapshot, BreadthSnapshot } from '../../market-cycle/automation'
import type { CycleInputs } from './model'

export const CYCLE_FILES = [
  'market-cycle.json',
  'macro-cn.json',
  'macro-us.json',
  'market-cycle-auto.json',
  'market-cycle-breadth.json',
  'market-cycle-hk-pe-history.json',
] as const

export type CycleInputsState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: CycleInputs }

function hkPeStart(body: unknown): string | null {
  const rows = (body as { rows?: unknown } | null)?.rows
  if (!Array.isArray(rows)) throw new Error('market-cycle-hk-pe-history.json')
  const dates = rows
    .map(r => (r as { date?: unknown })?.date)
    .filter((d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort()
  return dates[0] ?? null
}

export async function loadCycleInputs(fresh = false, signal?: AbortSignal): Promise<CycleInputs> {
  const out = await Promise.allSettled(CYCLE_FILES.map(file => loadDataJson<unknown>(file, { fresh, signal })))
  const failed: string[] = []
  const pick = <T,>(i: number, parse: (body: unknown) => T): T | null => {
    const r = out[i]
    if (r.status === 'rejected') { failed.push(CYCLE_FILES[i]); return null }
    try { return parse(r.value) } catch { failed.push(CYCLE_FILES[i]); return null }
  }
  const data: CycleInputs = {
    snapshot: pick(0, b => snapshotSchema.parse(b) as CycleSnapshot),
    cn: pick(1, b => macroSchema.parse(b) as MacroContext),
    us: pick(2, b => macroSchema.parse(b) as MacroContext),
    automatic: pick(3, b => automaticSchema.parse(b) as AutomaticSnapshot),
    breadth: pick(4, b => breadthSchema.parse(b) as BreadthSnapshot),
    hkPeStart: pick(5, hkPeStart),
    failed,
  }
  if (failed.length === CYCLE_FILES.length) throw new Error('牛熊周期数据全部读取失败')
  return data
}

/** 牛熊周期面板保存在本机的人工补录（面板里填过才有）；与面板一致地参与计票。 */
export function localObservations(market: Market): Partial<Record<ManualDimension, Observation>> {
  return loadState().state.observations[market] ?? {}
}

export function useCycleInputs(): CycleInputsState & { retry: () => void } {
  const [state, setState] = useState<CycleInputsState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => {
    setState({ status: 'loading' })
    setAttempt(n => n + 1)
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    let alive = true
    loadCycleInputs(attempt > 0, controller.signal).then(
      data => { if (alive) setState({ status: 'ready', data }) },
      (error: unknown) => { if (alive) setState({ status: 'error', message: error instanceof Error ? error.message : String(error) }) },
    )
    return () => { alive = false; controller.abort() }
  }, [attempt])
  return { ...state, retry }
}
