import type { ExternalFlow } from '../return-attribution/types'
import { readBook } from '../return-attribution/book'
import { calculate } from '../return-attribution/engine'
import { performance } from '../return-attribution/performance'

export const STALE_DAYS = 7
export const SHOCKS = [10, 20, 30] as const

export type RiskView =
  | { status: 'empty' }
  | { status: 'broken' | 'unvalued'; reason: string }
  | {
    status: 'ok'
    asOf: string
    ageDays: number
    stale: boolean
    total: bigint
    securities: bigint
    cash: bigint
    top: { symbol: string; value: bigint; share: number }[]
    topShare: number
    cashShare: number
    flows: readonly ExternalFlow[]
    twr: number | null
    xirr: number | null
    shocks: { pct: number; loss: bigint; ofTotal: number }[]
  }

const dayMs = 86400000
export const ageOf = (asOf: string, today: string) => Math.max(0, Math.round((Date.parse(today) - Date.parse(asOf)) / dayMs))
const ratio = (n: bigint, d: bigint) => Number(n * 1000000n / d) / 1000000

export function buildRisk(today: string): RiskView {
  const book = readBook(today)
  if (book.error) return { status: 'broken', reason: '本机账本读取失败或已损坏。' }
  if (book.raw === null || !book.ledger.entries.length) return { status: 'empty' }
  const report = calculate(book.ledger)
  const t = report.totals
  if (report.errors.length || !t || report.missing.length || t.ending <= 0n)
    return { status: 'unvalued', reason: '账本缺少完整估值，暂不能算风险。' }
  const holdings = report.positions
    .filter(p => p.valueCny !== null && p.valueCny > 0n)
    .map(p => ({ symbol: p.symbol, value: p.valueCny as bigint }))
    .sort((a, b) => (a.value === b.value ? 0 : a.value > b.value ? -1 : 1))
  const top = holdings.slice(0, 3).map(h => ({ ...h, share: ratio(h.value, t.ending) }))
  const perf = performance(report.flows ?? [], book.ledger.asOf, t.ending)
  const ageDays = ageOf(book.ledger.asOf, today)
  return {
    status: 'ok', asOf: book.ledger.asOf, ageDays, stale: ageDays > STALE_DAYS,
    total: t.ending, securities: t.securities, cash: t.cash, top,
    topShare: top.reduce((s, h) => s + h.share, 0),
    cashShare: ratio(t.cash, t.ending),
    flows: report.flows ?? [],
    twr: perf.linked.rate, xirr: perf.annual.rate,
    shocks: SHOCKS.map(pct => {
      const loss = t.securities * BigInt(pct) / 100n
      return { pct, loss, ofTotal: ratio(loss, t.ending) }
    }),
  }
}
