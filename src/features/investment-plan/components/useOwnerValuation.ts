// 读 public/data/owner-valuation.json（会话缓存；「估值与财报」和「两本账」共用一次下载）
import { useEffect, useState } from 'react'
import { loadDataJson } from '../../../utils/dataJson'
import { parseOwnerValuation, type OwnerValuationFile } from '../ownerValuation'

export type OwnerValuationState = { status: 'loading' } | { status: 'error' } | { status: 'done'; file: OwnerValuationFile }

export function useOwnerValuation(enabled = true): OwnerValuationState {
  const [state, setState] = useState<OwnerValuationState>({ status: 'loading' })
  useEffect(() => {
    if (!enabled) return
    let alive = true
    loadDataJson<unknown>('owner-valuation.json').then(
      raw => {
        const file = parseOwnerValuation(raw)
        if (alive) setState(file ? { status: 'done', file } : { status: 'error' })
      },
      () => { if (alive) setState({ status: 'error' }) },
    )
    return () => { alive = false }
  }, [enabled])
  return state
}

/** 本地日期 YYYY-MM-DD（距财报天数按访客当天算） */
export const localToday = (): string => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
