// 研究写完以后公司又拆股或送转，股价会按比例变低，旧情景价还是按原来的股数算的，两者不能直接比。
// 这里按除权日把旧情景价折到现在的股数。companySplits.json 由 scripts/corporate-actions.mjs 每天一起写。
import type { Company } from './companies'
import splits from './companySplits.json'
import { researchDateOf } from '../features/signals/reportFreshness'

/** 交易地:代码（us 含纳指与美股非标普）→ [[除权日, 1 股变成几股]] */
export type SplitTable = Record<string, [string, number][]>
const LABEL = '拆股折算'
const venue = (market: string): string => (market === 'cn' || market === 'hk' ? market : 'us')

const round = (n: number): number => Math.round(n * 100) / 100

/** 只折算「研究日之后、行情日当天或之前」生效的；分拆出新公司不算拆股（脚本已剔除）。重复套用结果不变。 */
export function applySplitAdjust(company: Company, priceDate: string | undefined, table: SplitTable = splits as unknown as SplitTable): Company {
  const rows = table[`${venue(company.market)}:${company.code}`]
  if (!rows || !priceDate || !company.scenarios?.length || company.metrics.some(([k]) => k === LABEL)) return company
  const since = researchDateOf(company.asOf)?.date
  if (!since) return company
  const hit = rows.filter(([day]) => day > since && day <= priceDate)
  const factor = hit.reduce((f, [, n]) => f * n, 1)
  if (factor === 1) return company
  const times = round(factor)
  const note = `${hit.map(([day]) => day).join('、')} 起 1 股变成 ${times} 股`
  return {
    ...company,
    scenarios: company.scenarios.map(s => (s.price.status !== 'ok' || s.price.value == null ? s : {
      ...s,
      ...(s.multiple ? { multiple: `${s.multiple}（按拆股前每股数，价格已除以 ${times}）` } : {}),
      price: { ...s.price, value: round(s.price.value / factor), ...(s.price.high != null ? { high: round(s.price.high / factor) } : {}) },
    })),
    ...(company.discipline?.zone ? { discipline: { ...company.discipline, zone: `${company.discipline.zone}（这是拆股前的价格，现在要除以 ${times}）` } } : {}),
    metrics: [[LABEL, `${note}，三个情景价已除以 ${times}。正文里的每股数和价格仍是拆股前的`], ...company.metrics],
  }
}
