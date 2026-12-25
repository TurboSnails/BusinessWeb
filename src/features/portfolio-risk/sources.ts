import { readBook } from '../return-attribution/book'
import { calculate } from '../return-attribution/engine'
import { getPlanRepository } from '../investment-plan/repository'
import { planSource } from './plan'
import type { Portfolio } from './types'

export type Mode = 'ledger' | 'plan' | 'example' | 'cross'
export type Input = { portfolio?: Portfolio; reason?: string; emptyLedger?: boolean }

export function readPortfolio(mode: Mode, today: string): Input {
  if (mode === 'cross') {
    return {portfolio:{asOf:today,total:10000000n,cash:1000000n,holdings:[
      {symbol:'510300',currency:'CNY',value:3500000n},
      {symbol:'513050',currency:'CNY',value:2000000n},
      {symbol:'601318',currency:'CNY',value:1000000n},
      {symbol:'02318',currency:'HKD',value:1000000n},
      {symbol:'BABA',currency:'USD',value:1000000n},
      {symbol:'09988',currency:'HKD',value:500000n},
    ]}}
  }
  if (mode === 'example') {
    // 虚拟组合，使用站内真实成分快照，不写入本机。
    return { portfolio: { asOf: today, total: 10000000n, cash: 1000000n, holdings: [
      { symbol: 'QQQ', currency: 'USD', value: 3500000n },
      { symbol: 'SPY', currency: 'USD', value: 3000000n },
      { symbol: 'SMH', currency: 'USD', value: 1500000n },
      { symbol: 'NVDA', currency: 'USD', value: 1000000n },
    ] } }
  }
  if (mode === 'plan') {
    const snap = getPlanRepository().getSnapshot()
    if (snap.mode === 'empty') return { reason: '本机还没有投资计划。' }
    if (snap.mode !== 'ready' || !snap.document) return { reason: '暂时无法读取本机计划，请检查本机存储和计划备份。' }
    const input = planSource(snap.document.research, today)
    if (input.portfolio) input.portfolio.planRef = { id: snap.document.id, revision: snap.document.localRevision }
    return input
  }
  const book = readBook(today)
  if (book.error) return { reason: '本机账本无法读取或校验未通过，请先检查账本。' }
  if (!book.ledger.entries.length) return { emptyLedger: true, reason: '还没有收益账本。录入期初持仓和期末估值后，即可查看自己的组合。' }
  const { positions, totals, errors, missing, cash } = calculate(book.ledger)
  if (!totals || missing.length || errors.length || totals.residual !== 0n)
    return { reason: '账本还缺少期末估值、汇率或有效流水。补齐后再分析，避免低估风险。' }
  if (totals.ending <= 0n) return { reason: '账户总资产为零，无法计算占比。' }
  return { portfolio: {
    asOf: book.ledger.asOf, total: totals.ending, cash: totals.cash,
    cashByCurrency: Object.fromEntries(cash.map(c=>[c.currency,c.valueCny])),
    holdings: positions.flatMap(p => p.valueCny !== null && p.valueCny > 0n
      ? [{ symbol: p.symbol, currency: p.currency, value: p.valueCny }] : []),
  } }
}
