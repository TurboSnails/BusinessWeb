import { addDays, isTradingDay } from '../../../scripts/lib/trading-calendar.mjs'
import { derive } from '../../../scripts/lib/cbond-forward.mjs'

type Key = 'cbond' | 'cbondBsdl'
const starts = { cbond: '2026-11-30', cbondBsdl: '2026-12-31' }
const ledgers = { cbond: 'L-093', cbondBsdl: 'L-139' }
const holiday = new Set(['2030-01-01', '2032-01-01'])

type Options = { misses?: number; delayed?: boolean; poor?: boolean; drawdown?: boolean }

export function bondLedger(key: Key, asOf: string, options: Options = {}) {
  const since = starts[key]
  const sessions: string[] = []
  for (let day = since; day <= asOf; day = addDays(day, 1)) {
    if (isTradingDay('cn', day) && !holiday.has(day)) sessions.push(day)
  }
  const monthEnds = sessions.filter((day, i) => sessions[i + 1] && day.slice(0, 7) !== sessions[i + 1].slice(0, 7))
  if (addDays(asOf, 1).slice(0, 7) !== asOf.slice(0, 7) && sessions.at(-1) === asOf) monthEnds.push(asOf)
  const missedRankings = monthEnds.slice(options.delayed ? 0 : 1, (options.delayed ? 1 : 1 + (options.misses ?? 0)))
  const rankings = monthEnds.filter(day => !missedRankings.includes(day)).map(rankDate => ({
    rankDate, recordedAt: `${rankDate}T09:00:00Z`, picks: [['113001', '甲', 100, 0, 100]],
  }))
  const start = sessions.indexOf(rankings[0].rankDate)
  const prices = sessions.slice(start + 1).map((day, i) => [day, {
    '113001': 100 * Math.exp(i * (options.poor ? 0 : 0.0005) + 0.002 * Math.sin(i / 7)) * (options.drawdown && i >= 250 && i <= 265 ? 0.8 : 1),
  }])
  const index = sessions.slice(start).map((day, i) => [day, 100 * Math.exp(i * 0.0001 + 0.007 * Math.sin(i / 9))])
  const data = {
    ledger: ledgers[key], since, asOf, status: 'complete', rankings, missedRankings, prices, index,
    params: { index: '000832', cost: 0.0015, cashAnnual: 0.015 },
    bonds: { '113001': { name: '甲', rates: [] } }, ended: [], recoveries: [],
  }
  return { ...data, ...derive(data) }
}

export function bondRecord(key: Key, asOf: string, options: Options = {}) {
  const derived = bondLedger(key, asOf, options)
  if (!derived.decision) throw new Error('合成样本尚未到判定日')
  return { ...derived, decision: derived.decision }
}
