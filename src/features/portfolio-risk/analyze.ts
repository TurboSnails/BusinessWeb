import { cnCode } from './cnCode'
import { sumProblem } from './catalog'
import { byIssuer } from './linked'
import { isCalendarDate as validDate } from '../../utils/datasetEnvelope'
import type { Breakdown, Catalog, Coverage, Exposure, Portfolio, Security, Source } from './types'

const fundWeightSum = (ms: { weight: number }[]) =>
  ms.reduce((t, m) => t + (Number.isFinite(m.weight) && m.weight > 0 ? m.weight : 0), 0)

type Acc = { security: Security; direct: number; indirect: number; sources: Map<string, Source> }

/** 纯函数：持仓 + 目录 → 公司/行业/覆盖率。非法输入抛 Error。 */
export function analyze(portfolio: Portfolio, catalog: Catalog, mergeMarkets = true): Breakdown {
  const { total, cash, holdings } = portfolio
  if (!validDate(portfolio.asOf)) throw new Error(`估值日期非法：${portfolio.asOf}`)
  if (total <= 0n) throw new Error('总资产必须大于 0')
  if (cash < 0n) throw new Error('现金不能为负')
  let sum = cash
  for (const h of holdings) {
    if (h.value < 0n) throw new Error(`持仓金额为负：${h.symbol}`)
    sum += h.value
  }
  if (sum !== total) throw new Error(`持仓加现金 ${sum} 与总额 ${total} 不一致`)

  const w = (v: bigint) => Number(v) / Number(total)
  const acc = new Map<string, Acc>()
  const covMap = new Map<string, Coverage>()
  let unknown = 0

  const add = (sec: Security, amount: number, viaFund: boolean, symbol: string, currency: Source['currency']) => {
    let a = acc.get(sec.key)
    if (!a) acc.set(sec.key, (a = { security: sec, direct: 0, indirect: 0, sources: new Map() }))
    if (viaFund) a.indirect += amount
    else a.direct += amount
    const sk = `${symbol}\u0000${currency}\u0000${viaFund}`
    const s = a.sources.get(sk)
    if (s) s.weight += amount
    else a.sources.set(sk, { symbol, currency, viaFund, weight: amount })
  }
  const cover = (c: Coverage) => {
    const k = `${c.symbol}\u0000${c.currency}`
    const e = covMap.get(k)
    if (!e) return void covMap.set(k, c)
    e.weight += c.weight
    e.covered += c.covered
    if (c.count !== undefined) e.count = Math.max(e.count ?? 0, c.count)
  }

  for (const h of holdings) {
    if (h.value === 0n) continue
    const hw = w(h.value)
    const fund = h.currency === 'USD' ? catalog.funds.get(h.symbol.toUpperCase())
      : h.currency === 'CNY' ? catalog.domestic?.get(cnCode(h.symbol) ?? '') : undefined
    const code = h.currency === 'CNY' ? cnCode(h.symbol) ?? h.symbol : h.symbol.trim().toUpperCase()
    const problem = fund ? undefined : catalog.rejected?.get(`${h.currency}:${code}`)
    if (problem) {
      unknown += hw
      cover({ symbol: h.symbol, currency: h.currency, weight: hw, covered: 0, kind: 'rejected', reason: problem })
      continue
    }
    if (fund) {
      if (!validDate(fund.asOf)) {
        unknown += hw
        cover({ symbol: h.symbol, currency: h.currency, weight: hw, covered: 0, kind: 'rejected', reason: '持仓日期无效' })
      } else if (fund.asOf > portfolio.asOf) {
        unknown += hw
        cover({ symbol: h.symbol, currency: h.currency, weight: hw, covered: 0, kind: 'future', asOf: fund.asOf })
      } else if (fundWeightSum(fund.members) > 1.00000001) { // 权重和超 1，数据不可信，整只不穿透
        unknown += hw
        cover({ symbol: h.symbol, currency: h.currency, weight: hw, covered: 0, kind: 'rejected', asOf: fund.asOf, reason: sumProblem(fundWeightSum(fund.members)) })
      } else {
        const members = fund.members.filter(m => Number.isFinite(m.weight) && m.weight > 0)
        const known = Math.min(1, fundWeightSum(members))
        for (const m of members) add(m.security, hw * m.weight, true, h.symbol, h.currency)
        const covered = hw * known
        unknown += hw - covered
        cover({
          symbol: h.symbol, currency: h.currency, weight: hw, covered,
          kind: fund.full ? 'full' : 'partial', asOf: fund.asOf, count: members.length,
          ...(fund.reportedCount && {reportedCount:fund.reportedCount,unparsedCount:fund.unparsedCount,tailRoundedCount:fund.tailRoundedCount}),
          ...(fund.source && { source: fund.source, name: fund.name }),
        })
      }
      continue
    }
    const sec = catalog.security(h.symbol, h.currency)
    if (sec) {
      add(sec, hw, false, h.symbol, h.currency)
      cover({ symbol: h.symbol, currency: h.currency, weight: hw, covered: hw, kind: 'direct' })
    } else {
      unknown += hw
      cover({ symbol: h.symbol, currency: h.currency, weight: hw, covered: 0, kind: 'unknown' })
    }
  }

  const byWeight = <T extends { weight: number }>(a: T, b: T) => b.weight - a.weight
  const listings: Exposure[] = [...acc.values()].map(a => ({
    ...a.security,
    weight: a.direct + a.indirect,
    direct: a.direct,
    indirect: a.indirect,
    sources: [...a.sources.values()].sort(byWeight),
  }))
  const companies = (mergeMarkets ? byIssuer(listings) : listings).sort((a, b) => byWeight(a, b) || a.key.localeCompare(b.key))

  const sectorMap = new Map<string, Exposure[]>()
  let unclassified = 0
  for (const c of companies) {
    const name = c.sector?.trim()
    if (!name) { unclassified += c.weight; continue }
    const list = sectorMap.get(name)
    if (list) list.push(c)
    else sectorMap.set(name, [c])
  }
  const sectors = [...sectorMap].map(([name, list]) => ({
    name, weight: list.reduce((t, c) => t + c.weight, 0), companies: list,
  })).sort((a, b) => byWeight(a, b) || a.name.localeCompare(b.name))

  const coverage = [...covMap.values()].sort((a, b) => byWeight(a, b) || a.symbol.localeCompare(b.symbol))
  return { companies, sectors, coverage, cash: w(cash), unknown, unclassified }
}
