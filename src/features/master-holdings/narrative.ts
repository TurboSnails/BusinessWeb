// 「这一季他在做什么」：按固定规则把一位大师的 13F 数据写成 3–5 句大白话。纯函数，不读网络。
// 规则（顺序即句子顺序）：
//   1. 最重的一笔 + 前 5 大占比（集中度用固定分档的口语说法）
//   2. 新进几家、合计占比、最大一笔，按行业或主题归纳（金矿、生物科技优先于大行业）
//   3. 清仓几家，按上期占比点名最大的 3 家
//   4. 加仓 / 减仓 / 持平各几家；按「买入或卖出的股数 × 期末价」点名买得最多、卖得最多的一家
//   5. 期权名义值与上季同一批公司相比的方向（有 prevOptions 时）
//   6. 核验失败、保密省略的提醒
// 超过 5 句时把 2、3 合成一句；不足 3 句时补「钱最多的行业」。
import { classifyExits, optionsNotRelisted } from './exits'
import { fmtUsd, fmtWeight } from './format'
import { hasComparison } from './picks'
import type { HoldingRow, MasterEntry } from './types'

export type GroupOf = (row: HoldingRow) => string

export const UNGROUPED = '未分类'

const GOLD_MINER = /\bGOLD\b|\bMINES?\b|\bMINING\b|\bMNG\b|\bMINERALS?\b|\bROYALT(Y|IES)\b|\bSILVER\b|NEWMONT|BARRICK|AGNICO|KINROSS|FRANCO.NEVADA|WHEATON/i
const BIOTECH = /\bBIO|THERAPEUT|PHARMA|IMMUN|GENETIC|GENOMIC|ONCOLOG|LIFE SCI|\bRX\b/i

/** 本季变化归组：金矿、生物科技这类主题优先，其余用调用方给的行业或资产类型 */
export function changeGroup(row: Pick<HoldingRow, 'issuer' | 'sector'>, base: string): string {
  if ((row.sector === '材料' || base === '材料') && GOLD_MINER.test(row.issuer)) return '金矿'
  if ((row.sector === '医疗保健' || base === '医疗保健') && BIOTECH.test(row.issuer)) return '生物科技'
  return base
}

const defaultGroupOf: GroupOf = row => changeGroup(row, row.sector ?? UNGROUPED)

const SUFFIX = /[\s,]+(INC|INCORPORATED|CORP|CORPORATION|CO|COMPANY|LTD|LIMITED|PLC|PL|LLC|LP|N\s?V|SA|AG|SE|HLDGS?|HLDNGS|HOLDINGS?|GROUP|CL\s+[A-Z]|COM|NEW|DEL)\.?$/i

/** 发行人名去掉 Inc、Corp、Holdings 这类尾巴，给句子里用 */
export function shortIssuer(issuer: string): string {
  let name = issuer.trim().replace(/\s+-\s+US(\s+ETP)?$/i, '').replace(/\s+TRUST$/i, '')
  for (let i = 0; i < 4; i++) {
    const next = name.replace(SUFFIX, '').trim()
    if (next === name || !next) break
    name = next
  }
  return name
}

const label = (row: { ticker: string | null; issuer: string }): string => row.ticker ?? shortIssuer(row.issuer)


const pctWord = (pct: number): string => {
  const abs = Math.abs(pct)
  return abs >= 10 ? `${Math.round(abs)}%` : `${abs.toFixed(1)}%`
}

/** 买入或卖出部分按期末市值估算：现值 × 变化股数 ÷ 现股数 */
function tradedValue(row: HoldingRow): number {
  const pct = row.sharesChangePct
  if (pct == null || pct <= -100) return 0
  return Math.abs(row.value * (pct / (100 + pct)))
}

function concentration(top5: number, count: number): string {
  if (count <= 5) return `一共只有 ${count} 只，全都在这里`
  if (top5 >= 0.7) return '几乎全压在这几只上'
  if (top5 >= 0.45) return '钱押得很集中'
  if (top5 >= 0.25) return '不算分散，也谈不上集中'
  return `一共 ${count} 只，撒得很开`
}

function sentenceTop(stocks: HoldingRow[], total: number): string {
  const top = stocks[0]
  const share = (rows: HoldingRow[]): number => total > 0 ? rows.reduce((s, r) => s + r.value, 0) / total : 0
  const top5 = share(stocks.slice(0, 5))
  const name = top.ticker ? `${top.ticker}（${shortIssuer(top.issuer)}）` : shortIssuer(top.issuer)
  const head = `最重的一笔是 ${name}，占股票仓位的 ${fmtWeight(share([top]))}`
  if (stocks.length <= 1) return `${head}，这一季只拿着这一只。`
  if (stocks.length <= 5) return `${head}；${concentration(top5, stocks.length)}。`
  return `${head}；前 5 大合计 ${fmtWeight(top5)}，${concentration(top5, stocks.length)}。`
}

function groupSummary(rows: HoldingRow[], groupOf: GroupOf): string | null {
  const groups = new Map<string, HoldingRow[]>()
  for (const row of rows) {
    const g = groupOf(row)
    groups.set(g, [...groups.get(g) ?? [], row])
  }
  const ranked = [...groups.entries()]
    .filter(([g, list]) => g !== UNGROUPED && list.length >= 2)
    .sort((a, b) => b[1].length - a[1].length || b[1].reduce((s, r) => s + r.value, 0) - a[1].reduce((s, r) => s + r.value, 0))
    .slice(0, 3)
  if (!ranked.length) return null
  const parts = ranked.map(([g, list]) => {
    const names = list.length <= 3 ? `（${list.map(label).join('、')}）` : ''
    return `${g} ${list.length} 家${names}`
  })
  if (ranked.length === 1 && ranked[0][1].length === rows.length) {
    const [g, list] = ranked[0]
    return `${list.length === 2 ? '两家' : `这 ${list.length} 家`}都属于${g}${list.length <= 3 ? `（${list.map(label).join('、')}）` : ''}`
  }
  return `按行业看，${parts.join('、')}`
}

function sentenceNew(added: HoldingRow[], total: number, groupOf: GroupOf): string {
  if (!added.length) return '这一季没有新买入任何一家。'
  const sorted = [...added].sort((a, b) => b.value - a.value)
  const sum = total > 0 ? sorted.reduce((s, r) => s + r.value, 0) / total : 0
  if (sorted.length === 1) return `这一季只新买了 1 家：${label(sorted[0])}，占 ${fmtWeight(sorted[0].weight)}。`
  const groups = groupSummary(sorted, groupOf)
  return `这一季新进 ${sorted.length} 家，合计占 ${fmtWeight(sum)}，最大一笔是 ${label(sorted[0])}（${fmtWeight(sorted[0].weight)}）${groups ? `；${groups}` : ''}。`
}

function sentenceExits(master: MasterEntry): string {
  const { cleared, stockGoneSideLeft } = classifyExits(master)
  const optionsGone = optionsNotRelisted(master)
  if (!cleared.length && !stockGoneSideLeft.length && !optionsGone.length) return '上季的持仓一家都没清掉。'
  const parts: string[] = []
  if (cleared.length) {
    const named = cleared.slice(0, 3).map(e => `${label(e)}（${fmtWeight(e.prevWeight)}）`)
    parts.push(cleared.length === 1
      ? `清仓了 1 家：${named[0]}，括号里是它上季的占比`
      : `清仓 ${cleared.length} 家，上季占比最大的是 ${named.join('、')}`)
  }
  if (stockGoneSideLeft.length) {
    const named = stockGoneSideLeft.slice(0, 3).map(e => label(e))
    parts.push(stockGoneSideLeft.length === 1
      ? `${named[0]} 的股票已清，但仍留期权或可转债`
      : `另有 ${stockGoneSideLeft.length} 家股票已清、仍留期权或可转债（如 ${named.join('、')}）`)
  }
  if (optionsGone.length) {
    const named = optionsGone.slice(0, 3).map(e => label(e))
    parts.push(optionsGone.length === 1
      ? `${named[0]} 上季有期权、本季未再列出`
      : `另有 ${optionsGone.length} 家上季有期权、本季未再列出（如 ${named.join('、')}）`)
  }
  return `${parts.join('；')}。`
}

function sentenceAddTrim(compared: HoldingRow[]): string | null {
  const adds = compared.filter(r => r.action === 'add')
  const trims = compared.filter(r => r.action === 'trim')
  const holds = compared.filter(r => r.action === 'hold')
  if (!adds.length && !trims.length) return holds.length ? `老持仓 ${holds.length} 家，股数基本都没动。` : null
  const counts = [adds.length ? `加仓 ${adds.length} 家` : null, trims.length ? `减仓 ${trims.length} 家` : null, holds.length ? `${holds.length} 家基本没动` : null]
    .filter(Boolean).join('、')
  const biggest = (rows: HoldingRow[]): HoldingRow | null => rows.reduce<HoldingRow | null>((best, r) => !best || tradedValue(r) > tradedValue(best) ? r : best, null)
  const add = biggest(adds)
  const trim = biggest(trims)
  const parts = [counts]
  if (add && add.sharesChangePct != null) parts.push(`买得最多的是 ${label(add)}，股数多了 ${pctWord(add.sharesChangePct)}，现在占 ${fmtWeight(add.weight)}`)
  if (trim && trim.sharesChangePct != null) {
    parts.push(trim.sharesChangePct <= -99.5
      ? `卖得最多的是 ${label(trim)}，几乎全卖了，只剩 ${fmtWeight(trim.weight)}`
      : `卖得最多的是 ${label(trim)}，股数少了 ${pctWord(trim.sharesChangePct)}，还剩 ${fmtWeight(trim.weight)}`)
  }
  return `${parts.join('；')}。`
}

function optionTotals(rows: HoldingRow[], pick: (row: HoldingRow) => HoldingRow['options'] | undefined): { call: number; put: number } {
  const out = { call: 0, put: 0 }
  for (const row of rows) {
    for (const o of pick(row) ?? []) {
      if (o.putCall === 'Call') out.call += o.value
      else out.put += o.value
    }
  }
  return out
}

function optionPhrase(kind: '看涨' | '看跌', now: number, prev: number): string | null {
  if (!now && !prev) return null
  if (!prev) return `新开了${kind}期权，名义值 ${fmtUsd(now)}`
  if (!now) return `${kind}期权全部平掉了（上季名义值 ${fmtUsd(prev)}）`
  const diff = now - prev
  if (Math.abs(diff) / prev < 0.02) return `${kind}期权名义值 ${fmtUsd(now)}，和上季差不多`
  return `${kind}期权名义值从上季的 ${fmtUsd(prev)}${diff > 0 ? '加到' : '降到'} ${fmtUsd(now)}`
}

function sentenceOptions(master: MasterEntry): string | null {
  const rows = master.holdings
  const now = optionTotals(rows, r => r.options)
  const withPrev = rows.some(r => r.prevOptions !== undefined)
  if (!withPrev) {
    if (!now.call && !now.put) return null
    const parts = [now.call ? `看涨 ${fmtUsd(now.call)}` : null, now.put ? `看跌 ${fmtUsd(now.put)}` : null].filter(Boolean)
    return `另外持有期权（名义值）${parts.join('、')}，没有上季数据可比。`
  }
  const prev = optionTotals(rows, r => r.prevOptions)
  const parts = [optionPhrase('看涨', now.call, prev.call), optionPhrase('看跌', now.put, prev.put)].filter((p): p is string => !!p)
  if (!parts.length) return null
  const caveat = master.exits.length ? '（只和本季仍在表里的公司比）' : ''
  return `期权方面${caveat}，${parts.join('；')}。`
}

function sentenceWarnings(master: MasterEntry): string | null {
  const failed = master.checkStatus === 'failed' || master.status === 'error'
  const parts = [
    failed ? '这次没能从 EDGAR 核验，上面用的是上次抓到的数据' : null,
    master.confidentialOmitted ? '公开表有保密省略，没列出来的不一定是卖掉了' : null,
  ].filter(Boolean)
  return parts.length ? `提醒一句：${parts.join('；')}。` : null
}

function sentenceTopGroup(stocks: HoldingRow[], total: number, groupOf: GroupOf): string | null {
  const values = new Map<string, number>()
  for (const row of stocks) {
    const g = groupOf(row)
    values.set(g, (values.get(g) ?? 0) + row.value)
  }
  const top = [...values.entries()].filter(([g]) => g !== UNGROUPED).sort((a, b) => b[1] - a[1])[0]
  if (!top || total <= 0) return null
  return `按行业看，钱最多的是${top[0]}，占 ${fmtWeight(top[1] / total)}。`
}

/** 主函数：返回 0–5 句；没有股票持仓时返回空数组 */
export function buildNarrative(master: MasterEntry, groupOf: GroupOf = defaultGroupOf): string[] {
  const stocks = master.holdings.filter(r => r.shares > 0).sort((a, b) => b.value - a.value)
  if (!stocks.length) return []
  const total = stocks.reduce((s, r) => s + r.value, 0)
  const compared = stocks.filter(hasComparison)

  const first = sentenceTop(stocks, total)
  const moves: string[] = []
  if (!compared.length) {
    moves.push('这是本站拿到的第一期申报，没有上季可比，看不出这一季买了什么、卖了什么。')
  } else {
    moves.push(sentenceNew(stocks.filter(r => hasComparison(r) && r.action === 'new'), total, groupOf))
    moves.push(sentenceExits(master))
    const addTrim = sentenceAddTrim(compared)
    if (addTrim) moves.push(addTrim)
  }
  const tail = [sentenceOptions(master), sentenceWarnings(master)].filter((s): s is string => !!s)

  let sentences = [first, ...moves, ...tail]
  if (sentences.length > 5 && compared.length) {
    const merged = `${moves[0].replace(/。$/, '')}；${moves[1]}`
    sentences = [first, merged, ...moves.slice(2), ...tail]
  }
  if (sentences.length < 3) {
    const extra = sentenceTopGroup(stocks, total, groupOf)
    if (extra) sentences.splice(1, 0, extra)
  }
  return sentences.slice(0, 5)
}

export type QuarterCounts = {
  /** 有上季可比的股票只数；0 表示整期都没有上季对比 */
  compared: number
  added: number
  adds: number
  trims: number
  holds: number
  /** 真正清仓（发行人不再留股票，也不留期权/可转债） */
  exits: number
  /** 股票已清，但仍留期权或可转债 */
  sideLeft: number
}

/** 卡片上的动作计数：新进 / 加仓 / 减仓 / 持平只算有上季可比的股票行；清仓与「清股票仍有其他持仓」分开 */
export function quarterCounts(master: MasterEntry): QuarterCounts {
  const compared = master.holdings.filter(r => r.shares > 0 && hasComparison(r))
  const { cleared, stockGoneSideLeft } = classifyExits(master)
  return {
    compared: compared.length,
    added: compared.filter(r => r.action === 'new').length,
    adds: compared.filter(r => r.action === 'add').length,
    trims: compared.filter(r => r.action === 'trim').length,
    holds: compared.filter(r => r.action === 'hold').length,
    exits: cleared.length,
    sideLeft: stockGoneSideLeft.length,
  }
}

/**
 * 总览卡片上最关键的一句，如「31.5% 押在 NTRA；新进 17 家、清仓 43 家」。
 * 前半句看集中：最大一笔 ≥15% 写「x% 押在 X」；持仓 50 只以上且前 5 大不到 30% 写「N 只撒得很开，最大的 X 占 x%」；其余写「前 5 大占 x%，最大是 X（x%）」。
 * 后半句看动作：新进、清仓家数（保密省略时不写清仓数）；两者合计不到 3 家时补加减仓家数；都没有时写「股数几乎没动」。
 */
export function headline(master: MasterEntry): string | null {
  const stocks = master.holdings.filter(r => r.shares > 0).sort((a, b) => b.value - a.value)
  if (!stocks.length) return null
  const total = stocks.reduce((s, r) => s + r.value, 0)
  const share = (rows: HoldingRow[]): number => total > 0 ? rows.reduce((s, r) => s + r.value, 0) / total : 0
  const top = stocks[0]
  const topShare = share([top])

  let head: string
  if (topShare >= 0.15 || stocks.length <= 5) head = `${fmtWeight(topShare)} 押在 ${label(top)}`
  else if (stocks.length >= 50 && share(stocks.slice(0, 5)) < 0.3) head = `${stocks.length.toLocaleString('en-US')} 只撒得很开，最大的 ${label(top)} 占 ${fmtWeight(topShare)}`
  else head = `前 5 大占 ${fmtWeight(share(stocks.slice(0, 5)))}，最大是 ${label(top)}（${fmtWeight(topShare)}）`

  const c = quarterCounts(master)
  if (!c.compared) return `${head}；没有上季可比`
  const showExits = !master.confidentialOmitted
  const exitBits = showExits
    ? [
      c.exits ? `清仓 ${c.exits} 家` : null,
      c.sideLeft ? `股票已清，仍有期权等 ${c.sideLeft} 家` : null,
    ].filter(Boolean)
    : []
  const moves = [c.added ? `新进 ${c.added} 家` : null, ...exitBits].filter(Boolean).join('、')
  const tweaks = [c.adds ? `加仓 ${c.adds} 家` : null, c.trims ? `减仓 ${c.trims} 家` : null].filter(Boolean).join('、')
  const turnover = c.added + (showExits ? c.exits + c.sideLeft : 0)
  if (!moves && !tweaks) return `${head}；这一季股数几乎没动`
  if (!moves) return `${head}；没有新进${showExits ? '也没有清仓' : ''}，${tweaks}`
  return turnover < 3 && tweaks ? `${head}；${moves}，${tweaks}` : `${head}；${moves}`
}
