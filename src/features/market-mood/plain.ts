// 两个市场情绪页最上面卡片与折叠块的大白话。只把页面已有的数换个说法，不参与计算。
import type { PlainRow } from '../../components/PlainCard'

export const SHORT_TERM_ACTION = '不用跟着买卖。这是短线情绪，只当参考。'

const money = (x: number): string => (x >= 10000 ? `${(x / 10000).toFixed(2)} 万亿元` : `${Math.round(x)} 亿元`)

/** 「比前一交易日多 500 亿」；没有上一天时返回空串 */
export function amountChange(now: number | null, prev: number | null): string {
  if (now === null || prev === null) return ''
  return now === prev ? '和前一交易日一样多' : `比前一交易日${now > prev ? '多' : '少'} ${money(Math.abs(now - prev))}`
}

export const riseFall = (up: number | null, down: number | null): string =>
  up === null || down === null ? '涨跌家数当天没取到' : `${up} 家涨、${down} 家跌`

export function moodRows({ up, down, zt, dt, amount, change, scope }: {
  up: number | null; down: number | null; zt: number; dt: number; amount: number | null; change: string; scope: '沪深两市' | '沪深京股票'
}): PlainRow[] {
  return [
    { id: 'breadth', label: '股票涨跌', word: riseFall(up, down), tone: up === null || down === null ? 'missing' : 'mid' },
    { id: 'limit', label: '涨停和跌停', word: `${zt} 家涨停、${dt} 家跌停`, tone: 'mid' },
    { id: 'amount', label: `${scope}共成交`, word: amount === null ? '当天没取到' : money(amount) + (scope === '沪深两市' && change ? `。${change}。` : ''), tone: amount === null ? 'missing' : 'mid' },
    ...(scope === '沪深京股票' && change ? [{ id: 'change', label: '只看沪深两市', word: change, tone: 'mid' as const }] : []),
  ]
}

export { money }
