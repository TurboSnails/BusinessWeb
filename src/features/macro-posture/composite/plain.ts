// 宏观攻守最上面那张大白话卡片：只把已经算好的四项得分、走势和月底展望换成一句话，不参与计算、不改档位。
import type { PlainRow, PlainTone } from '../../../components/PlainCard'
import { monthEndHeadline, type MonthEnd } from '../../invest-desk/decisionMonthEnd'
import { TIER_EQUITY_SHARE } from '../../combined-strategy/labels'
import type { CompositeFile, Current, Pillar, Variant } from './types'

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
  if (!ready && outlook?.status === 'change' && outlook.line && outlook.direction === 'down') {
    const target = Math.round(cap * TIER_EQUITY_SHARE[outlook.to])
    return {
      title: adjust ? `按月调整的那份钱，本月股票目标调到 ${percent}%` : `按月调整的那份钱，目前股票目标仍是 ${percent}%`,
      action: `${adjust ? '这个月里调好。' : ''}如果月底标普均价低于门槛，目标可能降到 ${target}%。等月底确认后再动。`,
    }
  }
  const next = ready ? `月底的结果还没出来，${ready}再来看。` : outlook?.status === 'change' ? `${monthEndHeadline(outlook, cap)}，等月底定了再调，不用提前动。`
    : outlook?.status === 'steady' ? '照现在看，月底不用变。' : '月底再看一次。'
  return {
    title: adjust ? `股票调到 ${percent}%` : `股票放 ${percent}%，现在不用动`,
    action: `${adjust ? '这个月里调好。' : ''}${next}`,
  }
}

/** 下面几句给收起来的各块用：只数已经算好的结果 */
export function pillarsPlain(pillars: readonly Pick<Pillar, 'score'>[]): string {
  const tones = pillars.map(p => toneOf(p.score))
  const n = (t: PlainTone): number => tones.filter(x => x === t).length
  const parts = [n('good') ? `${n('good')} 个还不错` : '', n('bad') ? `${n('bad')} 个在变差` : '', n('mid') ? `${n('mid')} 个一般` : '', n('missing') ? `${n('missing')} 个没有数据` : '']
  return `看${pillars.length === 4 ? '四' : ` ${pillars.length} `}个方面：${parts.filter(Boolean).join('，')}。`
}

export function tacticalPlain({ tactical, breakers }: Pick<Current, 'tactical' | 'breakers'>): string {
  const active = breakers.filter(b => b.active).length
  const trend = tactical.below === true ? '标普比过去十个月的平均还低，这个月已经降了一档'
    : tactical.mtd?.below ? '标普这个月偏弱，月底可能要降一档'
      : tactical.below === false ? '标普走势没叫减仓' : '标普走势暂时没有数据'
  return `${trend}；${active ? `有 ${active} 条紧急规则生效` : '没有紧急情况'}。`
}

export function backtestPlain(rule: Pick<Variant, 'cagr' | 'maxDd'> | undefined, hold: Pick<Variant, 'cagr' | 'maxDd'> | undefined): string {
  if (!rule || !hold) return '过去照这个做法，结果怎么样。'
  const less = (hold.cagr - rule.cagr) * 100
  const income = Math.abs(less) < 0.05 ? '赚得和一直拿着差不多' : `每年比一直拿着${less > 0 ? '少' : '多'}赚约 ${Math.abs(less).toFixed(1)} 个百分点`
  return `过去${income}，最惨时跌得${Math.abs(rule.maxDd) < Math.abs(hold.maxDd) ? '少' : '更多'}${Math.abs(rule.maxDd) < Math.abs(hold.maxDd) * 0.7 ? '很多' : '一些'}。`
}

export function candidatesPlain(data: { candidates: readonly { verdict: string }[] } | null): string {
  if (!data) return '试过哪些新指标，用上了几个。'
  const used = data.candidates.filter(c => c.verdict === 'adopt').length
  return `试过 ${data.candidates.length} 个新指标，${used ? `用上了 ${used} 个` : '一个都没用上'}。`
}
