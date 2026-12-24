// 涨停页最上面的大白话卡片：只数一数梯队和板块里已有的股票。
import type { PlainRow } from '../../components/PlainCard'
import type { LimitUpConcept } from '../../types'
import type { LadderTier } from './ladder'

export function limitUpPlain(tiers: LadderTier[], concepts: LimitUpConcept[], dataDate: string | null): { title: string; rows: PlainRow[]; note: string } {
  const total = tiers.reduce((n, t) => n + t.stocks.length, 0)
  const again = tiers.filter(t => t.boards > 1).reduce((n, t) => n + t.stocks.length, 0)
  // 每个板块数一数在梯队里的股票，取最多的
  const counted = new Set(tiers.flatMap(t => t.stocks.map(s => s.code)))
  const top = concepts
    .map(c => ({ name: c.name, n: c.stocks.filter(s => counted.has(s.code)).length }))
    .sort((a, b) => b.n - a.n)[0]
  return {
    title: tiers[0].boards > 1 ? `${total} 只股票涨停，最多连着涨停 ${tiers[0].boards} 天` : `${total} 只股票涨停，没有连着两天的`,
    rows: [
      { id: 'again', label: '连着两天以上涨停', word: `${again} 只`, tone: 'mid' },
      { id: 'first', label: '第一天涨停', word: `${total - again} 只`, tone: 'mid' },
      ...(top ? [{ id: 'plate', label: '涨停最多的板块', word: `${top.name}（${top.n} 只）`, tone: 'mid' as const }] : []),
    ],
    note: dataDate ? `${dataDate} 的数字。` : '',
  }
}
