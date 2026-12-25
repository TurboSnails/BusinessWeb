import type { PlainRow } from '../../components/PlainCard'
import { RANGES, summarize, type TechEtfData } from './data'

// 科技基金对比页的大白话：只把算好的数字换个说法，不另外算收益。

const NAMES: Record<string, string> = {
  AAPL: '苹果', MSFT: '微软', NVDA: '英伟达', AVGO: '博通', AMZN: '亚马逊', META: 'Meta', GOOGL: '谷歌', GOOG: '谷歌', TSM: '台积电', AMD: '超威', ORCL: '甲骨文', MU: '美光', PLTR: 'Palantir',
}
const whole = (x: number): string => Math.abs(x * 100).toFixed(0)

const comparisonWindow = '5y'
const period = RANGES.find(r => r.id === comparisonWindow)!.label

export function plainTitle(data: TechEtfData): string {
  const { beat5, lag5 } = summarize(data)
  const beat = beat5.length
  const total = beat + lag5.length
  if (!total) return `过去 ${period}，还没有可比较的基金成绩。`
  return `过去 ${period}，${total} 只基金里有 ${beat} 只比 ${data.benchmark} 赚得多`
}

export function plainRows(data: TechEtfData): PlainRow[] {
  const s = summarize(data)
  const best = s.beat5[0]
  const d = s.bench.drawdown
  const years = d?.recovered ? Math.round(d.underwaterDays / 365.25) : null
  return [
    ...(best ? [{ id: 'best', label: `这 ${period}里赚得最多的`, word: `${best.symbol}，平均每年比 ${data.benchmark} 多约 ${whole(best.windows[comparisonWindow]!.excess!)} 个百分点`, tone: 'mid' as const }] : []),
    ...(d ? [{ id: 'worst', label: 'QQQ 最惨的一次', word: `跌掉 ${whole(d.dd)}%，${years === null ? '还没回本' : `约 ${years} 年才回本`}`, tone: 'bad' as const }] : []),
  ]
}

export function glancePlain(data: TechEtfData): string {
  return `赢的主要靠几家大公司涨得多；跌起来，${summarize(data).within25.length ? '大多数' : '每一只'}都跌过四分之一以上。`
}

export function holdingsPlain(data: TechEtfData): string {
  const top = data.holdings.XLK?.top.slice(0, 3) ?? []
  if (top.length < 3) return '看看每只基金里装的是哪些公司。'
  return `很多基金装的是同几家公司。比如 XLK，每 100 元里有 ${whole(top.reduce((n, x) => n + x.weight, 0))} 元是${top.map(x => NAMES[x.ticker] ?? x.ticker).join('、')}。`
}

export function crisisPlain(data: TechEtfData): string {
  const at = (symbol: string): string | null => {
    const x = data.funds.find(f => f.symbol === symbol)?.crises.y2022
    return x ? `${symbol} 跌了 ${whole(x.maxDD)}%` : null
  }
  const parts = [at('QQQ'), at('SMH')].filter(Boolean)
  return parts.length ? `2022 年那次，${parts.join('，')}。` : '看看每次大跌时，各基金跌了多少。'
}

/** XLK 在最早的起点输、在 2016 年初的起点赢时，用它说明「买的日子不同，结论相反」 */
export function sincePlain(data: TechEtfData): string {
  const xlk = data.funds.find(f => f.symbol === 'XLK')
  const at = (date: string): number | undefined => xlk?.sinceStart[data.startDates.findIndex(d => d.date === date)]?.excess
  const early = at('1999-03-10'), late = at('2015-12-31')
  if (early !== undefined && late !== undefined && early < 0 && late > 0) return '哪天买的，结论会反过来：1999 年买 XLK 一直拿着，输给 QQQ；2016 年初买的就赢了。'
  return '哪天买的，会影响谁输谁赢。'
}

export const notesPlain = (data: TechEtfData): string => `${data.funds.length} 只基金各买什么、每年收多少费用。`

/** 「别只看涨得多」那一条的例子：SOXX 历史上最深的一次 */
export function semisExample(data: TechEtfData): string {
  const d = data.funds.find(f => f.symbol === 'SOXX')?.drawdown
  if (!d?.peak || !d.trough) return ''
  return `芯片基金近几年涨得最多，可是 SOXX 从 ${d.peak.slice(0, 4)} 年到 ${d.trough.slice(0, 4)} 年跌掉过 ${whole(d.dd)}%。`
}
