// 市场雷达最上面那张大白话卡片：只把已经算好的冷热与各维度得分换成一句话，不参与计算，不给仓位。
import { formatPct1, visibleText } from './labels'
import type { Leg, StyleShadow } from './StylePanel'
import type { RadarDimensionId, RadarFile, RadarHeat } from './types'

type Tone = 'good' | 'mid' | 'bad' | 'missing'
/** 维度得分到这条线才说好或坏，再小就算正常 */
const LINE = 1 / 3
const WORDS: Record<RadarDimensionId, { label: string; good: string; mid: string; bad: string }> = {
  valuation: { label: '价格', good: '不贵', mid: '不贵也不便宜', bad: '偏贵' },
  crowding: { label: '大家手里的股票', good: '不多', mid: '不多不少', bad: '已经很多' },
  earnings: { label: '公司赚钱', good: '在变多', mid: '变化不大', bad: '在变少' },
  trading: { label: '走势', good: '偏强', mid: '一般', bad: '偏弱' },
  liquidity: { label: '市场上的钱', good: '在变松', mid: '不松不紧', bad: '在变紧' },
}
const ORDER: RadarDimensionId[] = ['valuation', 'crowding', 'earnings', 'trading', 'liquidity']
const TITLE = { hot: '美股现在偏热', mid: '美股现在不冷不热', cold: '美股现在偏冷' } as const
const HEAT = { hot: '偏热', mid: '不冷不热', cold: '偏冷' } as const

export type PlainRadar = { title: string; rows: { id: RadarDimensionId; label: string; word: string; tone: Tone }[]; history: string | null }

const toneOf = (score: number | null | undefined): Tone =>
  score == null || !Number.isFinite(score) ? 'missing' : score >= LINE - 1e-9 ? 'good' : score <= -LINE + 1e-9 ? 'bad' : 'mid'
const pct = (n: number): string => visibleText(formatPct1(n))

/** 2000 年以来同样冷热之后一年的平均涨跌；前后两段方向相反时直说，免得拿它来买卖 */
function historyOf({ current, backtest }: RadarFile): string | null {
  const heat = current.heat
  const at = (id: string) => backtest.heatStats?.find(r => r.heat === id)
  const self = heat ? at(heat) : undefined
  const now = self?.since2000
  if (!heat || !now?.months || now.fwd12 == null || now.neg12 == null) return null
  const text = `2000 年以来，${HEAT[heat]}以后的一年，标普平均${now.fwd12 >= 0 ? '涨' : '跌'} ${pct(Math.abs(now.fwd12))}，有 ${Math.round(now.neg12 * 100)}% 的时候是跌的。`
  const mid = heat === 'mid' ? undefined : at('mid')
  if (mid?.since2000?.fwd12 == null) return text
  const gap = now.fwd12 - mid.since2000.fwd12
  const old = self!.before2000?.fwd12 != null && mid.before2000?.fwd12 != null ? self!.before2000.fwd12 - mid.before2000.fwd12 : null
  return `${text}不冷不热时平均${mid.since2000.fwd12 >= 0 ? '涨' : '跌'} ${pct(Math.abs(mid.since2000.fwd12))}。${old != null && old * gap < 0 ? '但 2000 年以前正好反过来，所以不能靠它买卖。' : ''}`
}

export function plainRadar(data: RadarFile): PlainRadar {
  const { heat, dimensions } = data.current
  return {
    title: heat ? TITLE[heat] : '数据没到齐，先不下结论',
    rows: ORDER.map(id => {
      const tone = toneOf(dimensions.find(d => d.id === id)?.score)
      return { id, label: WORDS[id].label, word: tone === 'missing' ? '暂时没有数据' : WORDS[id][tone], tone }
    }),
    history: historyOf(data),
  }
}

/** 下面几句给收起来的各块用：只数已有的结果，不另外判断 */
export function overviewPlain(counts: Record<RadarHeat, number>): string {
  const total = Object.values(counts).reduce((n, x) => n + x, 0)
  return `${total} 项里，${counts.hot + counts.warm} 项偏热，${counts.cool + counts.cold} 项偏冷，其余不冷不热。`
}

const PLAIN_LEG: Record<Leg, string> = { 'V+': '便宜的公司', 'V-': '涨得快的贵公司', 'M+': '最近涨得好的', 'P+': '很赚钱的公司', 'S+': '小公司', MKT: '大公司' }

export function stylePlain(data: StyleShadow | null): string {
  const us = data?.radar.us
  if (!us?.r1.length) return '最近一年，哪类公司涨得更好。'
  return `最近一年，美国涨得最好的是${us.r1.map(l => PLAIN_LEG[l]).join('和')}。只作参考。`
}
