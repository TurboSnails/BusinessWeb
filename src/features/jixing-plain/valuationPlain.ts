// 估值表、指数地图共用的结论卡：只数 A 股估值表里已经算好的状态，两页数字必然一致。不另外计算状态。
import type { PlainRow } from '../../components/PlainCard'
import type { ValuationRow } from '../jixing-table/model'
import type { Plain } from './plain'

/** 这个指数判状态用的那个百分位（银行等几行看市净率，其余看市盈率） */
const rank = (r: ValuationRow): number => (r.basis === 'pb' ? r.pbPct : r.pePct) ?? 0

/** 比过去百分之几的时候便宜（或贵），向下取整，不说过头 */
const share = (v: number): number => Math.floor(v * 100 + 1e-9)

export function valuationPlain(rows: ValuationRow[]): Plain {
  const known = rows.filter(r => r.status !== null)
  if (!known.length) return { title: '样本不够，暂时说不清贵不贵', rows: [], tone: 'mid' }
  const low = known.filter(r => r.status === 'low').sort((a, b) => rank(a) - rank(b))
  const high = known.filter(r => r.status === 'high').sort((a, b) => rank(b) - rank(a))
  const list: PlainRow[] = [
    ...low.slice(0, 3).map((r): PlainRow => ({ id: r.code, label: r.name, word: `比过去 ${share(1 - rank(r))}% 的时候便宜`, tone: 'good' })),
    ...high.slice(0, 3).map((r): PlainRow => ({ id: r.code, label: r.name, word: `比过去 ${share(rank(r))}% 的时候贵`, tone: 'bad' })),
  ]
  return { title: `A 股 ${known.length} 个指数里，${low.length} 个便宜，${known.length - low.length - high.length} 个一般，${high.length} 个贵`, rows: list, tone: 'mid' }
}
