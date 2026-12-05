import { VERDICT_LABEL } from '../verdict'

/** @deprecated 用 VERDICT_LABEL；保留别名以免旧测试引用断裂 */
export const VERDICT_LABELS = VERDICT_LABEL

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
