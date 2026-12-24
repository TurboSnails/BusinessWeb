// 大师持仓页的大白话：只数持仓、对比和分档里已有的结果，不参与排序。
import type { PlainRow } from '../../components/PlainCard'
import { sharedHoldings } from './CrossSummary'
import { stockRows } from './MasterCards'
import { hasComparison, type Pick } from './picks'
import type { MasterEntry } from './types'

export type PriceState = 'loading' | 'error' | 'partial' | 'ok'

const filed = (masters: MasterEntry[]) => masters.filter(m => m.status !== 'no-filing' && m.period)

/** 这一季新进、加仓各几笔（同一家公司几个人买就算几笔） */
function moves(masters: MasterEntry[]): { added: number; fresh: number } {
  const rows = masters.flatMap(stockRows).filter(hasComparison)
  return { fresh: rows.filter(r => r.action === 'new').length, added: rows.filter(r => r.action === 'add').length }
}

export function crossPlain(masters: MasterEntry[]): string {
  const top = sharedHoldings(filed(masters).filter(m => m.group === 'value'))[0]
  return top ? `价值组里拿的人最多的是 ${top.label ?? top.issuer}，${top.holders.length} 位都有。` : '价值组里没有两位以上一起拿的公司。'
}

export function picksPlain(picks: Pick[], price: PriceState): string {
  const head = `价值组一共拿着 ${picks.length} 家公司`
  if (price === 'loading') return `${head}，价格到没到还在读。`
  if (price === 'error') return `${head}，价格到没到这次读不到。`
  return `${head}，其中 ${picks.filter(p => p.tier === 'buy').length} 家价格到了研究线${price === 'partial' ? '（公司库没读全）' : ''}。`
}

export function mastersPlain(masters: MasterEntry[]): string {
  const list = filed(masters)
  const value = list.filter(m => m.group === 'value').length
  return `价值组 ${value} 位、宏观组 ${list.length - value} 位，点一位看 TA 这一季买卖了什么。`
}

export function holdingsCard(masters: MasterEntry[], picks: Pick[], price: PriceState, behind: number): { title: string; rows: PlainRow[] } {
  const list = filed(masters)
  const latest = list.map(m => m.period as string).sort().at(-1)
  if (!latest) return { title: '暂时没有可看的持仓', rows: [] }
  const top = sharedHoldings(list.filter(m => m.group === 'value'))[0]
  const { fresh, added } = moves(list.filter(m => m.group === 'value'))
  const buy = picks.filter(p => p.tier === 'buy').length
  return {
    title: `这是 ${latest} 那天的持仓，不是现在的`,
    rows: [
      { id: 'fresh', label: '数据新不新', word: behind ? `${list.length} 位里 ${behind} 位不是最新的` : `${list.length} 位都是最新的`, tone: behind ? 'bad' : 'mid' },
      { id: 'top', label: '最多人一起拿', word: top ? `${top.label ?? top.issuer}（${top.holders.length} 位）` : '没有重合的', tone: 'mid' },
      { id: 'price', label: '价格到研究线', word: price === 'loading' ? '还在读' : price === 'error' ? '这次读不到' : `${buy} 家${price === 'partial' ? '（没读全）' : ''}`, tone: price === 'loading' || price === 'error' ? 'missing' : 'mid' },
      { id: 'moves', label: '价值组这一季', word: `新买 ${fresh} 笔、加仓 ${added} 笔`, tone: 'mid' },
    ],
  }
}
