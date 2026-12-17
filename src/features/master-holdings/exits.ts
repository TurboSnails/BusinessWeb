// 清仓分类：数据里 exits 是「上季有股票、本季股数为 0」；
// 同一发行人若仍留期权或可转债，页面不能写成「清仓」让人以为整笔没了。
// 上季仅有期权、本季整 key 消失时，生成器会留下带 prevOptions 的空壳行——表里不展示，文案只写「未再列出」。
import type { HoldingRow, MasterEntry } from './types'

export type ExitRow = MasterEntry['exits'][number]

export type ClassifiedExits = {
  /** 发行人本季已从 13F 消失，或只剩空壳行（无股、无期权、无可转债） */
  cleared: ExitRow[]
  /** 股票已清，但仍留期权和/或可转债等本金类 */
  stockGoneSideLeft: Array<ExitRow & { residual: HoldingRow }>
}

export function hasSidePosition(row: Pick<HoldingRow, 'options' | 'other'>): boolean {
  return row.options.length > 0 || (row.other?.length ?? 0) > 0
}

/** 表里值得展示的行：有股票，或有期权/可转债；排除无内容空壳 */
export function isDisplayHolding(row: HoldingRow): boolean {
  return row.shares > 0 || hasSidePosition(row)
}

/** 生成器注入的期权平仓空壳：本季无股/无侧仓，但 JSON 明确写了上季期权 */
export function isClosedOptionShell(row: HoldingRow): boolean {
  return row.shares === 0 && !hasSidePosition(row) && (row.prevOptions?.length ?? 0) > 0
}

export function prevOptionNotional(row: Pick<HoldingRow, 'prevOptions'>): number {
  return (row.prevOptions ?? []).reduce((sum, o) => sum + o.value, 0)
}

/**
 * 上季有期权、本季整笔未再列出（且不在 exits：那些是清股票，已另述）。
 * 保密省略时不得据此推断，返回空。
 */
export function optionsNotRelisted(master: MasterEntry): HoldingRow[] {
  if (master.confidentialOmitted) return []
  const exitKeys = new Set(master.exits.map(e => e.key))
  return master.holdings
    .filter(row => isClosedOptionShell(row) && !exitKeys.has(row.key))
    .sort((a, b) => prevOptionNotional(b) - prevOptionNotional(a))
}

export function classifyExits(master: MasterEntry): ClassifiedExits {
  const byKey = new Map(master.holdings.map(row => [row.key, row]))
  const cleared: ExitRow[] = []
  const stockGoneSideLeft: ClassifiedExits['stockGoneSideLeft'] = []
  for (const exit of master.exits) {
    const residual = byKey.get(exit.key)
    if (residual && hasSidePosition(residual)) {
      stockGoneSideLeft.push({ ...exit, residual })
    } else {
      cleared.push(exit)
    }
  }
  const byPrev = (a: ExitRow, b: ExitRow): number => b.prevWeight - a.prevWeight
  cleared.sort(byPrev)
  stockGoneSideLeft.sort(byPrev)
  return { cleared, stockGoneSideLeft }
}
