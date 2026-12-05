// 一行持仓的本季动作：标签、筛选与地图配色共用同一套分类
import { fmtChange } from './format'
import { quarterLabel } from './freshness'
import { hasComparison } from './picks'
import type { HoldingRow } from './types'

/** none = 没有上季可比；side = 只有期权或可转债等，没有股票 */
export type ActionKind = 'new' | 'add' | 'trim' | 'hold' | 'none' | 'side'

export function actionKind(row: HoldingRow): ActionKind {
  if (!(row.shares > 0)) return 'side'
  if (!hasComparison(row)) return 'none'
  return row.action
}

export const ACTION_NAME: Record<ActionKind, string> = {
  new: '新进',
  add: '加仓',
  trim: '减仓',
  hold: '持平',
  none: '无上季对比',
  side: '仅期权或可转债',
}

/** 颜色之外的图形区分：地图块与图例都带这个符号 */
export const ACTION_GLYPH: Record<ActionKind, string> = {
  new: '★',
  add: '▲',
  trim: '▼',
  hold: '=',
  none: '○',
  side: '',
}

/** 标签文字：「加仓 +42.7%」「减仓 −23.3%」「新进」「持平」「无上季对比」「仅期权」 */
export function actionTagText(row: HoldingRow): string {
  const kind = actionKind(row)
  if (kind === 'side') return row.options.length ? '仅期权' : row.other?.length ? '仅可转债等' : '—'
  if ((kind === 'add' || kind === 'trim') && row.sharesChangePct != null) return `${ACTION_NAME[kind]} ${fmtChange(row.sharesChangePct)}`
  return ACTION_NAME[kind]
}

/** 持平但股数有小幅变化时，标签后补一句（如「股数 −0.8%」） */
export function holdNote(row: HoldingRow): string | null {
  if (actionKind(row) !== 'hold' || row.sharesChangePct == null || Math.abs(row.sharesChangePct) < 0.05) return null
  return `股数 ${fmtChange(row.sharesChangePct)}`
}

/** 表头写的季度区间：2026Q2→Q3；跨年写全 2025Q4→2026Q1 */
export function quarterSpan(previous: string | null, period: string | null): string | null {
  if (!previous || !period) return null
  const prev = quarterLabel(previous)
  const cur = quarterLabel(period)
  return `${prev}→${cur.slice(0, 4) === prev.slice(0, 4) ? cur.slice(4) : cur}`
}
