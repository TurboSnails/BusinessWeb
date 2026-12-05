import { VERDICT_LABEL } from '../verdict'

export const VERDICT_LABELS = VERDICT_LABEL

export function formatNumber(value: number | null): string {
  return value === null || !Number.isFinite(value) ? '—' : value.toFixed(2)
}

export function formatPercent(value: number | null): string {
  return value === null || !Number.isFinite(value) ? '—' : `${(value * 100).toFixed(2)}%`
}

export function readableNote(note: string): string {
  return note.replace(/[（(][^（）()]*\.(?:md|json|jsonl|py|ts)[^（）()]*[）)]/g, '').trim()
}
