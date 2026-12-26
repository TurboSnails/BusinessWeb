import { asThsHk } from '../ths-hk/model'
import { isCalendarDate } from '../../utils/datasetEnvelope'
import type { Datasets, Market } from './types'

export type Tape = {
  title: string
  date: string
  source: string
  note: string
  to: string
  rows: { name: string; value: string; detail: string }[]
}

/** 各市场 tape 所需 public/data 文件名（不含 .json）。 */
export const tapeInputs: Record<Market, string[]> = {
  us: ['us-volume-surge', 'us-trending'],
  qqq: ['us-volume-surge', 'us-trending'],
  cn: ['kpl-plates'],
  hk: ['ths-tab-hk'],
}

const MAX_ROWS = 5

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

function asOfOnOrBefore(raw: unknown, day: string): string | null {
  if (!isRecord(raw) || !isCalendarDate(raw.asOf) || raw.asOf > day) return null
  return raw.asOf
}

function finite(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function text(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null
}

function signedPct(v: number | null, digits = 2): string {
  if (v === null) return '—'
  const abs = Math.abs(v).toFixed(digits)
  if (v === 0) return '0%'
  return (v > 0 ? '+' : '−') + abs + '%'
}

function compact(n: number, digits = 2): string {
  return n.toLocaleString('zh-CN', { maximumFractionDigits: digits })
}

/**
 * 盘面简报：每市场至多 1–2 组、每组至多 5 行。
 * 只读已加载的静态 JSON。非法 / 未来 asOf 丢弃。陈旧由 UI 判断。
 */
export function tape(market: Market, data: Datasets, day: string): Tape[] {
  if (!isCalendarDate(day)) return []
  if (market === 'us' || market === 'qqq') return usTape(data, day)
  if (market === 'cn') return cnTape(data, day)
  return hkTape(data, day)
}

function usTape(data: Datasets, day: string): Tape[] {
  const out: Tape[] = []
  const surge = volumeSurgeTape(data['us-volume-surge'], day)
  if (surge) out.push(surge)
  const trend = trendingTape(data['us-trending'], day)
  if (trend) out.push(trend)
  return out.slice(0, 2)
}

function volumeSurgeTape(raw: unknown, day: string): Tape | null {
  const asOf = asOfOnOrBefore(raw, day)
  if (!asOf || !isRecord(raw) || !isRecord(raw.lists)) return null
  const list = raw.lists.volume
  if (!Array.isArray(list)) return null
  const universe = isRecord(raw.universe) ? raw.universe : null
  const scanned = finite(universe?.scanned)
  const total = finite(universe?.total)
  const thr = isRecord(raw.thresholds) ? finite(raw.thresholds.volumeRatio) : null
  const rows: Tape['rows'] = []
  for (const item of list) {
    if (rows.length >= MAX_ROWS) break
    if (!isRecord(item)) continue
    const symbol = text(item.symbol)
    const ratio = finite(item.volumeRatio)
    if (!symbol || ratio === null || ratio <= 0) continue
    const name = text(item.name) ?? symbol
    const change1d = finite(item.change1d)
    const volume = finite(item.volume)
    rows.push({
      name: name === symbol ? symbol : name + '（' + symbol + '）',
      value: '成交是平时的 ' + (ratio >= 10 ? String(Math.round(ratio)) : compact(ratio)) + ' 倍',
      detail: '只是看看，不用跟着买 · 日涨跌 ' + signedPct(change1d) + (volume === null ? '' : ' · 成交 ' + compact(volume, 0) + ' 股'),
    })
  }
  if (!rows.length) return null
  const scope = scanned !== null && total !== null
    ? '扫描 ' + scanned + '/' + total + ' 只样本股（标普代理 + 纳指 + 站内库 + 筛选器并集）'
    : '扫描样本为标普代理、纳指、站内库与筛选器并集'
  return {
    title: '成交量异动',
    date: asOf,
    source: '美股数据中心 · 成交量激增（Yahoo 日线）',
    note: '美股样本不限于 SPY 或 QQQ 成分。买卖变多不代表买的人比卖的人多。' + scope
      + (thr === null ? '' : '。达到最近 20 天平均成交量的 ' + thr + ' 倍才列出')
      + '。按相对均量倍数列出前 ' + rows.length + ' 只。',
    to: '/invest/us-data?tab=volume-surge',
    rows,
  }
}

function trendingTape(raw: unknown, day: string): Tape | null {
  const asOf = asOfOnOrBefore(raw, day)
  if (!asOf || !isRecord(raw) || !isRecord(raw.sources)) return null
  const sources = raw.sources
  const pick = (['yahoo', 'apewisdom', 'stocktwits'] as const)
    .map(id => {
      const src = sources[id]
      if (!isRecord(src) || src.ok === false || !Array.isArray(src.rows) || !src.rows.length) return null
      const label = text(src.label) ?? id
      return { id, label, rows: src.rows }
    })
    .find(Boolean)
  if (!pick) return null
  const rows: Tape['rows'] = []
  for (const item of pick.rows) {
    if (rows.length >= MAX_ROWS) break
    if (!isRecord(item)) continue
    const symbol = text(item.symbol)
    const rank = finite(item.rank)
    if (!symbol || rank === null || rank <= 0) continue
    const name = text(item.name) ?? symbol
    const changePct = finite(item.changePct)
    const mentions = finite(item.mentions)
    rows.push({
      name: symbol,
      value: '#' + Math.round(rank),
      detail: name + ' · 日涨跌 ' + signedPct(changePct)
        + (pick.id === 'apewisdom' && mentions !== null ? ' · 提及 ' + compact(mentions, 0) : ''),
    })
  }
  if (!rows.length) return null
  const kind = pick.id === 'yahoo' ? 'Yahoo 热门排名'
    : pick.id === 'apewisdom' ? 'Reddit 提及关注度'
    : 'Stocktwits 讨论关注度'
  return {
    title: '关注度',
    date: asOf,
    source: '美股数据中心 · 今日热门股（' + pick.label + '）',
    note: '美股样本不限于纳指成分。关注度来自' + kind
      + '，只取当前可用来源的前 ' + rows.length + ' 名。周末/假日股票样本可能偏少。',
    to: '/invest/us-data?tab=trending',
    rows,
  }
}

function cnTape(data: Datasets, day: string): Tape[] {
  const raw = data['kpl-plates']
  const asOf = asOfOnOrBefore(raw, day)
  if (!asOf || !isRecord(raw)) return []
  const out: Tape[] = []
  const amount = industryAmountTape(raw, asOf)
  if (amount) out.push(amount)
  const hotspot = limitUpTape(raw, asOf)
  if (hotspot) out.push(hotspot)
  return out.slice(0, 2)
}

function industryAmountTape(raw: Record<string, unknown>, asOf: string): Tape | null {
  if (!Array.isArray(raw.industry)) return null
  const ranked = raw.industry
    .filter(isRecord)
    .map(b => ({
      name: text(b.name),
      amount: finite(b.amount),
      pct: finite(b.pct),
      zt: finite(b.zt),
    }))
    .filter((b): b is { name: string; amount: number; pct: number | null; zt: number | null } =>
      !!b.name && b.amount !== null && b.amount > 0)
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name, 'zh'))
    .slice(0, MAX_ROWS)
  if (!ranked.length) return null
  return {
    title: '行业成交额',
    date: asOf,
    source: '开盘啦 · 板块题材（东方财富申万二级行业）',
    note: '按行业板块当日成交额（亿元）降序，覆盖东方财富申万二级行业。买卖双方均计入成交，不能据此推断主力资金流向。',
    to: '/market-mood/plates',
    rows: ranked.map(b => ({
      name: b.name,
      value: compact(b.amount) + ' 亿元',
      detail: '涨跌 ' + signedPct(b.pct) + (b.zt === null ? '' : ' · 涨停 ' + Math.round(b.zt) + ' 家'),
    })),
  }
}

function limitUpTape(raw: Record<string, unknown>, asOf: string): Tape | null {
  const groups = isRecord(raw.groups) ? raw.groups : null
  const concept = groups && Array.isArray(groups.concept) ? groups.concept : null
  const industry = groups && Array.isArray(groups.industry) ? groups.industry : null
  const pool = (concept && concept.length ? concept : industry) ?? []
  const kind = concept && concept.length ? '概念' : '行业'
  const ranked = pool
    .filter(isRecord)
    .map(g => ({
      name: text(g.name),
      count: finite(g.count),
      maxBoards: finite(g.maxBoards),
      pct: finite(g.pct),
      lead: Array.isArray(g.stocks) && isRecord(g.stocks[0]) ? text(g.stocks[0].name) : null,
    }))
    .filter((g): g is { name: string; count: number; maxBoards: number; pct: number | null; lead: string | null } =>
      !!g.name && g.count !== null && g.count > 0 && g.maxBoards !== null && g.maxBoards > 0)
    .sort((a, b) => b.maxBoards - a.maxBoards || b.count - a.count || a.name.localeCompare(b.name, 'zh'))
    .slice(0, MAX_ROWS)
  if (!ranked.length) return null
  return {
    title: '热点涨停',
    date: asOf,
    source: '开盘啦 · 板块题材（涨停分组）',
    note: '按' + kind + '涨停分组的最高连板数、再按涨停家数排序，只反映短线持续性与集中度。'
      + '概念分组之间可重叠。概念侧通常只列涨停 ≥ 2 家的组。',
    to: '/market-mood/plates',
    rows: ranked.map(g => ({
      name: g.name,
      value: '最高 ' + Math.round(g.maxBoards) + ' 连板 · ' + Math.round(g.count) + ' 家',
      detail: (g.lead ? g.lead + ' · ' : '') + '板块涨跌 ' + signedPct(g.pct),
    })),
  }
}

function hkTape(data: Datasets, day: string): Tape[] {
  const raw = data['ths-tab-hk']
  const asOf = asOfOnOrBefore(raw, day)
  if (!asOf) return []
  const south = asThsHk(raw)?.south
  if (!south || !isCalendarDate(south.asOf) || south.asOf > asOf) return []
  const result:Tape[] = []
  for (const id of ['sh','sz'] as const) {
    const list = south.top10[id]
    if (!list || list.some((r,i)=>r.rank!==i+1 || r.total===null || r.total<0 ||
      (r.buy!==null && r.sell!==null && r.total!==r.buy+r.sell))) continue
    result.push({
      title: id==='sh' ? '港股通（沪）' : '港股通（深）', date:south.asOf,
      source:'港交所 · 港股通每日十大成交股',to:'/ths-mood/hk',
      note:'按本通道买卖成交额合计列前五。沪深两榜可能重合，仅覆盖南向交易，不能代表全港股市场。',
      rows:list.slice(0,MAX_ROWS).map(r=>({
        name:r.name, value:compact(r.total! / 1e8)+' 亿港元',
        detail:r.code+' · 买卖成交额合计',
      })),
    })
  }
  return result
}
