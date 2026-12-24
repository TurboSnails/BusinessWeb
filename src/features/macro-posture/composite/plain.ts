// 宏观攻守最上面那张大白话卡片：只把已经算好的四项得分、走势和月底展望换成一句话，不参与计算、不改档位。
import type { PlainRow, PlainTone } from '../../../components/PlainCard'
import { monthEndHeadline, type MonthEnd } from '../../invest-desk/decisionMonthEnd'
import type { CompositeFile } from './types'

/** 和页面「几正几负」同一条线：得分在 ±0.25 以内算一般 */
const LINE = 0.25
const WORDS: Record<string, { label: string; good: string; mid: string; bad: string }> = {
  growth: { label: '经济和就业', good: '还不错', mid: '一般', bad: '在变差' },
  credit: { label: '公司借钱', good: '比较容易', mid: '一般', bad: '在变难' },
  liquidity: { label: '市场上的钱', good: '比较松', mid: '不松不紧', bad: '偏紧' },
  inflation: { label: '物价', good: '涨得慢了', mid: '没明显变化', bad: '涨得偏快' },
}
const toneOf = (score: number | null | undefined): PlainTone =>
  score == null || !Number.isFinite(score) ? 'missing' : score >= LINE ? 'good' : score <= -LINE ? 'bad' : 'mid'

export function plainRows({ current }: CompositeFile): PlainRow[] {
  const rows = Object.entries(WORDS).map(([id, w]): PlainRow => {
    const tone = toneOf(current.pillars.find(p => p.id === id)?.score)
    return { id, label: w.label, word: tone === 'missing' ? '暂时没有数据' : w[tone], tone }
  })
  const below = current.tactical.mtd?.below ?? current.tactical.below
  return [...rows, { id: 'trend', label: '标普走势', word: below == null ? '暂时没有数据' : below ? '偏弱' : '正常', tone: below == null ? 'missing' : below ? 'bad' : 'good' }]
}

/** ready：月底已收盘、结果还没出来时，写哪天能看到。percent：正式档位按你的上限换算后的股票比例；没有正式档位时为 null。adjust：这个月刚换档 */
export function plainPosture(percent: number | null, adjust: boolean, outlook: MonthEnd | null, cap: number, ready: string | null = null): { title: string; action: string } {
  if (percent === null) return { title: '这个月的股票比例还没定', action: ready ? `先不动，${ready}再来看。` : '先不动，等月底定好的结果更新。' }
  const next = ready ? `月底的结果还没出来，${ready}再来看。` : outlook?.status === 'change' ? `${monthEndHeadline(outlook, cap)}，等月底定了再调，不用提前动。`
    : outlook?.status === 'steady' ? '照现在看，月底不用变。' : '月底再看一次。'
  return {
    title: adjust ? `股票调到 ${percent}%` : `股票放 ${percent}%，现在不用动`,
    action: `${adjust ? '这个月里调好。' : ''}${next}`,
  }
}
