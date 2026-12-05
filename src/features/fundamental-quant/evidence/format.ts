import type { Verdict } from '../types'

export const VERDICT_LABELS: Record<Verdict, string> = {
  gate1_failed: '第 1 关未过',
  gate2_failed: '第 2 关未过',
  not_incremental: '无增量证据',
  lockbox_pending: '锁箱待确认',
  lockbox_passed: '锁箱已通过',
  lockbox_failed: '锁箱未通过',
  reference: '对照记录',
}

export function formatNumber(value: number | null, digits = 2): string {
  return value === null || !Number.isFinite(value) ? '—' : value.toFixed(digits)
}

export function formatPercent(value: number | null, digits = 2): string {
  return value === null || !Number.isFinite(value) ? '—' : `${(value * 100).toFixed(digits)}%`
}

export function readableNote(note: string): string {
  return note
    .replace(/[（(][^（）()]*\.(?:md|json|jsonl|py|ts)[^（）()]*[）)]/g, '')
    .replace(/\s+([，。；])/g, '$1')
    .trim()
}
