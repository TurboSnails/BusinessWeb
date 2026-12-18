// 从策略健康记录提取可推送事件：正式失败判定、未解除及近 14 天内解除的预警。纯函数。
import type { Health } from './health'
import { RECOVERY_DAYS, type StrategyEvent, type StrategyFeed } from './pushTypes'
import { currentPair } from './reports'

const DAY_MS = 86_400_000

export function buildStrategyFeed(rows: readonly Health[], now: Date): StrategyFeed {
  const today = now.toISOString().slice(0, 10)
  const cutoff = new Date(Date.parse(today) - RECOVERY_DAYS * DAY_MS).toISOString().slice(0, 10)
  const events: StrategyEvent[] = []
  let unavailable = 0
  for (const row of rows) {
    if (row.problem) {
      unavailable++
      continue
    }
    const { id, name } = row.record
    for (const r of row.results) {
      if (r.failed) events.push({ id, name, asOf: r.date, kind: 'failed', label: r.label })
    }
    const asOf = row.metrics?.trail.at(-1)?.date
    if (!asOf || !row.path || !currentPair(row)) continue
    for (const e of row.history) {
      if (e.ended !== null && e.ended < cutoff) continue
      events.push({
        id, name, asOf, kind: e.kind, triggered: e.triggered, ended: e.ended,
        triggerValue: e.triggerValue, current: e.current, benchmark: row.path.benchmark, anchor: e.anchor,
      })
    }
  }
  return { version: 1, generatedAt: now.toISOString(), events, unavailable, total: rows.length }
}
