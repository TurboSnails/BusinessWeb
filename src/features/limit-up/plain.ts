// 涨停页最上面的大白话卡片：只数一数梯队和板块里已有的股票。
import type { PlainRow } from '../../components/PlainCard'
import type { LimitUpConcept } from '../../types'
import { streakKind, type LadderTier, type StreakKind } from './ladder'

export function limitUpPlain(tiers: LadderTier[], concepts: LimitUpConcept[], dataDate: string | null): { title: string; rows: PlainRow[]; date: string | null; note?: string } {
  const total = tiers.reduce((n, t) => n + t.stocks.length, 0)
  const count = (kind: StreakKind) => tiers.filter(t => streakKind(t) === kind).reduce((n, t) => n + t.stocks.length, 0)
  const run = count('run'), first = count('first'), gap = count('gap'), unknown = count('unknown')
  const longest = Math.max(first ? 1 : 0, ...tiers.filter(t => streakKind(t) === 'run').map(t => t.boards))
  // 每个板块数一数在梯队里的股票，取最多的
  const counted = new Set(tiers.flatMap(t => t.stocks.map(s => s.code)))
  // 别的页面的涨停只数多半不算 ST，这里算了，写明差在哪
  const st = tiers.reduce((n, t) => n + t.stocks.filter(s => /ST/i.test(s.name)).length, 0)
  const top = concepts
    .map(c => ({ name: c.name, n: c.stocks.filter(s => counted.has(s.code)).length }))
    .sort((a, b) => b.n - a.n)[0]
  return {
    date: dataDate,
    ...(st ? { note: `含 ${st} 只 ST（风险警示）股票。别的页面数涨停时常常不算它们。` } : {}),
    title: `${total} 只股票涨到当天上限。`,
    rows: [
      { id: 'again', label: '连着两天以上涨停', word: `${run} 只`, tone: 'mid' },
      { id: 'first', label: '第一天涨停', word: `${first} 只`, tone: 'mid' },
      ...(gap ? [{ id: 'gap', label: '中间有天没涨停', word: `${gap} 只`, tone: 'mid' as const }] : []),
      ...(unknown ? [{ id: 'unknown', label: '没给天数，看不出连没连', word: `${unknown} 只`, tone: 'mid' as const }] : []),
      ...(longest ? [{ id: 'longest', label: '一天没断的，最多', word: `${longest} 天`, tone: 'mid' as const }] : []),
      ...(top ? [{
        id: 'plate', label: top.name === '其他' ? '未单列题材的股票' : '涨停最多的板块',
        word: top.name === '其他' ? `${top.n} 只` : `${top.name}（${top.n} 只）`, tone: 'mid' as const,
      }] : []),
    ],
  }
}
