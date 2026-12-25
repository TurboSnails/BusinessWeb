import type { PlainRow } from '../PlainCard'
import { monthDay } from '../../utils/monthDay'
import { layoutBySector, type HeatmapStock } from './IndexHeatmap'

const move = (change: number): string => Math.abs(change) < 0.05 ? '基本没动' : `${change > 0 ? '涨' : '跌'} ${Math.abs(change).toFixed(1)}%`

/** 热力图最上面的一句话：只数涨跌家数、按市值算行业，不给买卖结论。没有报价时间的不算 */
export function heatmapLead(region: string, index: string, stocks: readonly HeatmapStock[]): { title: string; rows: PlainRow[] } | null {
  const list = stocks.filter(s => s.marketCap && s.quoteTime && s.change !== null)
  const ups = list.filter(s => s.change! > 0).length, downs = list.filter(s => s.change! < 0).length
  if (list.length < 10 || !ups && !downs) return null
  const date = list.map(s => s.quoteTime!.slice(0, 10)).sort().pop()!
  const share = ups / (ups + downs)
  const [say, count] = share >= 0.7 ? ['大多数在涨', `涨了 ${ups} 只`] : share > 0.55 ? ['涨的多一些', `涨了 ${ups} 只`]
    : share >= 0.45 ? ['涨的和跌的差不多', `涨了 ${ups} 只`] : share > 0.3 ? ['跌的多一些', `跌了 ${downs} 只`] : ['大多数在跌', `跌了 ${downs} 只`]
  const cap = list.reduce((sum, s) => sum + s.marketCap!, 0)
  const sectors = layoutBySector([...list], 1000, 600).filter(b => b.name !== '其他').sort((a, b) => b.change - a.change)
  const rows: PlainRow[] = [{ id: 'all', label: `${index}里的公司合起来`, word: move(list.reduce((sum, s) => sum + s.change! * s.marketCap!, 0) / cap), tone: 'mid' }]
  if (sectors.length > 1) rows.push(
    { id: 'best', label: '最强的行业', word: `${sectors[0].name}，${move(sectors[0].change)}`, tone: 'mid' },
    { id: 'worst', label: '最弱的行业', word: `${sectors[sectors.length - 1].name}，${move(sectors[sectors.length - 1].change)}`, tone: 'mid' })
  return { title: `${region} ${monthDay(date)}：${say}，${list.length} 只里${count}`, rows }
}
