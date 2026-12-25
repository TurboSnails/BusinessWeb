// 「今天几星」三页最上面的大白话：只把页面已经算好的星级、信号、估值状态换个说法，不另外计算，也不产生买卖信号。
import type { PlainRow, PlainTone } from '../../components/PlainCard'
import type { ValRow, Gold, ValState } from '../jixing-global/model'
import type { Indicator, Signal } from '../jixing-signals/model'
import type { JixingStarData } from '../jixing-star/model'
import type { ThresholdRow } from '../jixing-threshold/model'

export type Plain = { title: string; rows: PlainRow[]; tone: PlainTone }

const starWord = (star: number): { word: string; tone: PlainTone } =>
  star >= 5 ? { word: '很便宜', tone: 'good' } : star >= 4 ? { word: '偏便宜', tone: 'good' } : star >= 3 ? { word: '不贵', tone: 'mid' } : star >= 2 ? { word: '偏贵', tone: 'bad' } : { word: '很贵', tone: 'bad' }

const names = (list: string[]): string => (list.length ? list.join('、') : '没有')

/** 行业便宜度 ≥ 70% 算便宜，≤ 30% 算贵（和估值表的 30 / 70 同一把尺） */
export function starPlain(data: JixingStarData): Plain {
  const main = data.neutral ?? data
  const { word, tone } = starWord(main.star)
  const change = main.change
  const rows: PlainRow[] = [
    { id: 'change', label: '和前一天比', tone: 'mid', word: change === null ? '没有数据' : change === 0 ? '一样' : change > 0 ? '便宜了一点' : '贵了一点' },
  ]
  if (data.neutral) {
    const ranked = data.neutral.industries.filter(i => i.cheapness !== null).sort((a, b) => b.cheapness! - a.cheapness!)
    const all = starWord(data.star)
    rows.unshift({ id: 'all', label: '不分行业，一起算', word: `${data.star.toFixed(1)} 星，${all.word === word ? '也' : ''}${all.word}`, tone: all.tone })
    rows.push(
      { id: 'cheap', label: '现在便宜的行业', word: names(ranked.filter(i => i.cheapness! >= 0.7).map(i => i.name)), tone: 'good' },
      { id: 'dear', label: '现在贵的行业', word: names(ranked.filter(i => i.cheapness! <= 0.3).map(i => i.name)), tone: 'bad' },
    )
  }
  return { title: `A 股现在 ${main.star.toFixed(1)} 星：${word}`, rows, tone }
}

const VALUE_WORD: Partial<Record<Signal, { word: string; tone: PlainTone }>> = {
  低估: { word: '便宜', tone: 'good' }, 正常: { word: '一般', tone: 'mid' }, 高估: { word: '贵', tone: 'bad' },
}
/** [行名, 偏牛怎么说, 偏熊怎么说]；没列到的指标照原名显示「热 / 冷」 */
const SIGNAL_TEXT: Record<string, [string, string?, string?]> = {
  buffett: ['股市总价，和全国一年产出比'], erp: ['看全部 A 股：买股票，和买国债比'], pb: ['股价，和公司家底比'], trM2: ['股市，和市面上的钱比'],
  margin: ['借钱炒股的人', '多', '少'], amount: ['每天买卖的钱', '多', '少'], ipoCount: ['新上市的公司', '多', '少'],
  ipoBroken: ['新股一上市就亏的', '少', '多'], funds: ['新发的股票基金', '多', '少'], accounts: ['新开户的人', '多', '少'],
}

export function signalsPlain(items: Indicator[]): Plain {
  const value = items.filter(i => i.group === 'valuation' && i.signal), mood = items.filter(i => i.group === 'mood' && i.signal)
  const count = (list: Indicator[], s: Signal): number => list.filter(i => i.signal === s).length
  const cheap = count(value, '低估'), dear = count(value, '高估'), heat = count(mood, '偏牛') - count(mood, '偏熊')
  const price = !value.length ? '贵不贵暂时没有数据' : cheap * 4 >= value.length * 3 ? '现在便宜' : dear * 4 >= value.length * 3 ? '现在贵' : '现在不算便宜也不算贵'
  const people = !mood.length ? '' : heat >= 2 ? '，买的人很热闹' : heat <= -2 ? '，买的人很冷清' : '，买的人不冷不热'
  const rows = items.filter(i => i.signal).map((i): PlainRow => {
    const [label, hot = '热', cold = '冷'] = SIGNAL_TEXT[i.id] ?? [i.name]
    const v = VALUE_WORD[i.signal!]
    return v ? { id: i.id, label, ...v } : { id: i.id, label, tone: 'mid', word: i.signal === '偏牛' ? hot : i.signal === '偏熊' ? cold : '一般' }
  })
  return { title: `A 股${price}${people}`, rows, tone: price === '现在便宜' ? 'good' : price === '现在贵' ? 'bad' : 'mid' }
}

const STATE: Record<ValState, { word: string; tone: PlainTone }> = { 低估: { word: '便宜', tone: 'good' }, 正常: { word: '一般', tone: 'mid' }, 高估: { word: '贵', tone: 'bad' } }
const UNKNOWN = { word: '算不准，不下结论', tone: 'missing' as const }

/** 同一个指数有几种算法时只取一种：标普 500 取十年平均利润（样本最长），其余取自己那一行 */
const PICKS: { key: string; label: string }[] = [
  { key: 'hsi', label: '恒生指数' }, { key: 'hscei', label: '恒生国企（在港大型中国公司）' }, { key: 'hstech', label: '恒生科技' }, { key: 'spx_cape', label: '标普 500（美国 500 家大公司）' },
]

export function globalPlain(rows: ValRow[], gold: Gold | null): Plain {
  const list: (PlainRow & { short: string })[] = PICKS.flatMap(p => {
    const row = rows.find(r => r.key === p.key)
    return row ? [{ id: p.key, label: p.label, short: p.label.split('（')[0], ...(row.state ? STATE[row.state] : UNKNOWN) }] : []
  })
  if (gold) list.push({ id: 'gold', label: '黄金', short: '黄金', ...(gold.state ? STATE[gold.state] : UNKNOWN) })
  const of = (tone: PlainTone): string[] => list.filter(r => r.tone === tone).map(r => r.short)
  const dear = of('bad'), cheap = of('good')
  const title = !dear.length && !cheap.length ? (of('mid').length ? `${of('mid').join('、')}：现在不算贵，也不算便宜` : '暂时说不清贵不贵')
    : [cheap.length ? `现在便宜的：${cheap.join('、')}` : '', dear.length ? `现在贵的：${dear.join('、')}` : ''].filter(Boolean).join('；')
  return { title, rows: list.map(({ short: _short, ...r }) => r), tone: 'mid' }
}

const pctText = (v: number): string => `${Math.max(1, Math.round(Math.abs(v) * 100))}%`

/** 便宜线：几个便宜、几个贵；最便宜的、快到便宜线的、最贵的各列几个名字 */
export function thresholdPlain(rows: ThresholdRow[]): Plain {
  const known = rows.filter(r => r.status !== null)
  const low = known.filter(r => r.status === 'low').sort((a, b) => (a.pct ?? 1) - (b.pct ?? 1))
  const high = known.filter(r => r.status === 'high').sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0))
  const near = known.filter(r => r.status !== 'low' && r.distLowPct !== null && r.distLowPct < 0).sort((a, b) => b.distLowPct! - a.distLowPct!).slice(0, 3)
  const title = !known.length ? '样本不够，暂时说不清贵不贵' : `${known.length} 个指数里，${low.length} 个便宜，${high.length} 个贵`
  return {
    title,
    tone: 'mid',
    rows: [
      { id: 'low', label: '最便宜的几个', word: names(low.slice(0, 5).map(r => r.name)), tone: low.length ? 'good' : 'mid' },
      { id: 'near', label: '快到便宜线的（看估值，不是看点数）', word: near.map(r => `${r.name}（估值再降 ${pctText(r.distLowPct!)}）`).join('、') || '没有', tone: 'mid' },
      { id: 'high', label: '最贵的几个', word: names(high.slice(0, 5).map(r => r.name)), tone: high.length ? 'bad' : 'mid' },
    ],
  }
}
