import { isCalendarDate } from '../../utils/datasetEnvelope'
import { issuerKey } from '../investment-plan/diversification'
import type { Currency } from '../return-attribution/types'
import { sumProblem } from './catalog'
import { cnCode } from './cnCode'
import { issuerGroups } from './issuers'
import type { Catalog, Exposure, Fund, Security, Source } from './types'

const groups = new Map(issuerGroups.flatMap(g => g.keys.map(key => [key, g] as const)))
const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object'

function instrument(raw: string, currency: Currency) {
  const code = raw.trim().toUpperCase()
  if (currency === 'CNY') {
    const symbol = cnCode(code)
    if (symbol && /^(0|3|6|8|4|92)/.test(symbol)) return 'cn:' + symbol
  }
  if (currency === 'HKD' && /^\d{1,5}(\.HK)?$/.test(code)) return 'hk:' + code.split('.')[0].padStart(5, '0')
  if (currency === 'USD' && /^[A-Z]{1,6}([.-][A-Z])?$/.test(code)) return 'us:' + issuerKey(code)
}

export function extendCatalog(base: Catalog, raw: unknown, detailed=false): Catalog {
  const domestic = new Map<string, Fund>()
  const rejected = new Map(base.rejected)
  const names = new Map<string, Security>()
  const security: Catalog['security'] = (symbol, currency) => {
    const hit = base.security(symbol, currency)
    if (hit) return hit
    const key = instrument(symbol, currency)
    if (!key) return
    const group = groups.get(key)
    return group ? { key, symbol:key.slice(3), name:group.name, sector:null } : names.get(key)
  }
  const seen = new Set<string>()
  for (const f of object(raw) && Array.isArray(raw.funds) ? raw.funds : []) {
    if (!object(f) || typeof f.symbol !== 'string' || !/^(15|5[168])\d{4}$/.test(f.symbol)) continue
    const reject = (reason: string) => { rejected.set('CNY:' + f.symbol, reason) }
    if (seen.has(f.symbol)) { domestic.delete(f.symbol); reject('基金清单重复'); continue }
    seen.add(f.symbol)
    if (!isCalendarDate(f.asOf)) { reject('持仓日期无效'); continue }
    if (typeof f.name !== 'string' || /中韩|韩国/.test(f.name)
      || typeof f.source !== 'string' || !Array.isArray(f.members) || !f.members.length || f.members.length>(detailed?10000:10)) continue
    const {reportedCount,unparsedCount,tailRoundedCount}=f
    if (detailed && (!/-(06-30|12-31)$/.test(f.asOf) ||
      typeof reportedCount!=='number' || reportedCount<=10 ||
      typeof unparsedCount!=='number' || !Number.isInteger(unparsedCount) || unparsedCount<0 ||
      typeof tailRoundedCount!=='number' || !Number.isInteger(tailRoundedCount) || tailRoundedCount<0 ||
      tailRoundedCount>reportedCount || f.members.length+unparsedCount!==reportedCount)) continue
    const members: Fund['members'] = []
    const keys = new Set<string>()
    let total = 0
    for (const m of f.members) {
      if (!object(m) || typeof m.name !== 'string' || !m.name.trim() || typeof m.symbol !== 'string'
        || (m.currency !== 'CNY' && m.currency !== 'HKD' && m.currency !== 'USD')
        || typeof m.weight !== 'number' || !(m.weight>=0 && m.weight<=1) || (!detailed && !m.weight)) break
      const key = instrument(m.symbol,m.currency)
      // 去重必须先按证券代码进行。GOOG 与 GOOGL 是两笔有效持仓。
      const ticker = m.currency==='USD' ? 'us:'+m.symbol.trim().toUpperCase() : key
      if (!key || !ticker || keys.has(ticker)) break
      keys.add(ticker)
      total += m.weight
      members.push({ security:security(m.symbol,m.currency) ?? {key,name:m.name,symbol:key.slice(3),sector:null}, weight:m.weight })
    }
    if (members.length !== f.members.length || total<=0) { reject('成分明细无效或重复'); continue }
    if (total>1+1e-10) { reject(sumProblem(total)); continue }
    const issuers = new Map<string, Fund['members'][number]>()
    for (const row of members) {
      if (!row.weight) continue
      const prior = issuers.get(row.security.key)
      if (prior) prior.weight += row.weight
      else issuers.set(row.security.key,row)
    }
    domestic.set(f.symbol,{symbol:f.symbol,name:f.name,source:f.source,asOf:f.asOf,members:[...issuers.values()],
      full:detailed && unparsedCount===0,
      ...(detailed && typeof reportedCount==='number' && typeof unparsedCount==='number' && typeof tailRoundedCount==='number'
        ? {reportedCount,unparsedCount,tailRoundedCount} : {})})
  }
  for (const f of domestic.values()) for (const m of f.members) names.set(m.security.key,m.security)
  return { ...base, domestic, rejected, security }
}

// 先按证券汇总，再按明确的上市关系合并。保留每条路径以便查证和切回证券视图。
export function byIssuer(listings: Exposure[]): Exposure[] {
  const buckets = new Map<string,Exposure[]>()
  for (const row of listings) {
    const key = groups.get(row.key)?.keys[0] ?? row.key
    const bucket = buckets.get(key)
    if (bucket) bucket.push(row)
    else buckets.set(key,[row])
  }
  return [...buckets.values()].map(rows => {
    if (rows.length===1) return rows[0]
    const group = groups.get(rows[0].key)!
    rows.sort((a,b)=>a.key.localeCompare(b.key))
    const sources = new Map<string,Source>()
    for (const row of rows) for (const s of row.sources) {
      const key = s.currency+':'+s.symbol
      const prev = sources.get(key)
      if (prev) prev.weight += s.weight
      else sources.set(key,{...s})
    }
    return {
      key:'issuer:'+group.keys[0], name:group.name, symbol:rows.map(r=>r.symbol).join(' / '),
      sector:rows.find(r=>r.sector)?.sector ?? null, evidence:group.source, listings:rows,
      direct:rows.reduce((t,r)=>t+r.direct,0), indirect:rows.reduce((t,r)=>t+r.indirect,0),
      weight:rows.reduce((t,r)=>t+r.weight,0), sources:[...sources.values()].sort((a,b)=>b.weight-a.weight),
    }
  })
}
