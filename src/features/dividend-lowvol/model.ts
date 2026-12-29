// 红利低波穿透页的文案：只把算好的数换成话，不重新估值
import { isCalendarDate, type DatasetFreshness } from '../../utils/datasetEnvelope'
import { monthDay } from '../../utils/monthDay'
import type { PlainTone } from '../../components/PlainCard'
import type { Constituent, Lookthrough, StockClass, Triple } from './types'

export const pct = (v: number | null | undefined, digits = 1): string => (v == null || !Number.isFinite(v) ? '—' : `${(v * 100).toFixed(digits)}%`)
export const num = (v: number | null | undefined, digits = 1): string => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(digits))
export const signedPct = (v: number | null, digits = 1): string => (v == null ? '—' : `${v > 0 ? '+' : ''}${pct(v, digits)}`)
export const yearMonth = (d: string): string => `${d.slice(0, 4)} 年 ${Number(d.slice(5, 7))} 月`
export const fullDate = (d: string): string => `${d.slice(0, 4)} 年 ${monthDay(d)}`

/** 行业名后面的「Ⅱ」是数据商的分级记号，不给读者看 */
export const boardName = (b: string): string => b.replace(/[ⅠⅡⅢ]+$/, '')

/** 四舍五入后看着像到了界线、其实没到时，多写几位 */
export function precise(v: number, digits: number, marks: readonly number[]): string {
  for (let d = digits; d < digits + 3; d++) {
    const t = v.toFixed(d)
    const mark = marks.find(m => m.toFixed(d) === t)
    if (mark === undefined || Math.abs(v - mark) < 1e-9) return t
  }
  return v.toFixed(digits + 3)
}

/** 四舍五入会跨过分档线时往下取整，免得写着 80 分却说没到 80；50 分上下写出小数 */
export function scoreText(score: number): string {
  const r = Math.round(score)
  return [20, 40, 60, 80].includes(r) && score < r ? String(r - 1) : precise(score, 0, [50])
}
export const vpText = (v: number | null | undefined): string => (v == null || !Number.isFinite(v) ? '—' : precise(v, 2, [1]))

/** 现价和估出的价值比，高了还是低了 */
export type Relation = 'below' | 'equal' | 'above'
export const relation = (vp: number): Relation => (Math.abs(vp - 1) < 1e-6 ? 'equal' : vp > 1 ? 'below' : 'above')
export const RELATION_WORD: Record<Relation, string> = { below: '现价低于估出的价值', equal: '现价正好等于估出的价值', above: '现价高于估出的价值' }

export interface Verdict { word: '便宜' | '偏便宜' | '差不多' | '偏贵' | '贵'; tone: PlainTone; line: string }
export function verdict(score: number): Verdict {
  if (score >= 80) return { word: '便宜', tone: 'good', line: '达到 80 分的便宜线' }
  if (score >= 60) return { word: '偏便宜', tone: 'good', line: '还没到 80 分的便宜线' }
  if (score >= 40) return { word: '差不多', tone: 'mid', line: '不便宜也不贵' }
  if (score >= 20) return { word: '偏贵', tone: 'bad', line: '低于 20 分才算贵' }
  return { word: '贵', tone: 'bad', line: '低于 20 分的贵线' }
}

/** lateDate 有值表示数据没跟上，只能当那天的历史估算 */
export function conclusion(vpMid: number, score: number, lateDate?: string): string {
  const v = verdict(score)
  const price = `${lateDate ? '当时的价格' : '现价'}约是估出价值的 ${Math.round(100 / vpMid)}%`
  const who = lateDate ? `截至 ${fullDate(lateDate)}的历史估算` : '按本站中性估算'
  return `${who}，${vpMid > 0 ? price : '估出的价值是零'}，评分 ${scoreText(score)}：${v.word}，${v.line}`
}

/** 三种算法的结论稳不稳 */
export function robustness([low, mid, high]: Triple): string {
  const [a, b, c] = [verdict(low), verdict(mid), verdict(high)]
  const same = a.word === b.word && b.word === c.word
  if (low < 50 && high > 50) {
    if (same) return `三种算法都在「${b.word}」这一档，分档没变：保守算 ${scoreText(low)} 分，现价略高于估出的价值；乐观算 ${scoreText(high)} 分，现价略低。`
    return `换个假设结论就会变：保守算 ${scoreText(low)} 分（${a.word}），乐观算 ${scoreText(high)} 分（${c.word}）。所以别只看中间那个数。`
  }
  if (same) return `三种算法结论一样，都是「${b.word}」。`
  return low >= 50 ? '三种算法都不低于 50 分，都没说贵，只是便宜多少不一样。' : '三种算法都不高于 50 分，都没说便宜，只是贵多少不一样。'
}

/** 和自己过去比：评分说便宜，不等于是难得的低点 */
export function versusPast(p: number | null, since: string, score: number): string {
  if (p == null) return '缺历史分位，没法和它自己的过去比。'
  const start = since.slice(5, 7) === '12' ? `${since.slice(0, 4)} 年底` : yearMonth(since)
  const place = p >= 90 ? '离最贵的时候不远' : p >= 50 ? '不算难得的低点' : p >= 30 ? '在中间偏低的位置' : p >= 10 ? '算比较低的位置' : '是少见的低点'
  const contrary = (score >= 60 && p >= 50) || (score < 40 && p < 50)
  return `${contrary ? '不过' : ''}和它自己 ${start}以来比，约 ${Math.round(p)}% 的周比现在便宜，${place}。`
}

/** 数据没跟上或不完整时要提示的话；空数组表示正常 */
export function dataNotices(asOf: string, readDate: string, freshness: DatasetFreshness | null): string[] {
  const out: string[] = []
  if (!freshness) out.push('这份数据没有写更新情况，没法确认是不是最新的')
  else if (freshness.stale) out.push(freshness.lag == null ? '数据日期看着不对，先别当成最新的' : `评分只算到 ${fullDate(readDate)}，按进度应该有 ${fullDate(freshness.expected)}前后的数据`)
  if (freshness?.partial) out.push('这次有一部分来源没更新，数字里可能混着旧数据')
  if (readDate < asOf) out.push(`文件标的是 ${fullDate(asOf)}，每周评分只到 ${fullDate(readDate)}`)
  return out
}

/** 停更的、没算进去的股票 */
export function stockNotices({ stale, dropped }: Lookthrough['checks']): string[] {
  return [
    ...stale.map(s => `${s.name}（${s.code}）的数据停在 ${isCalendarDate(s.date) ? fullDate(s.date) : s.date}`),
    ...dropped.map(s => `${s.name}（${s.code}）没算进去：${s.reason}`),
  ]
}

export type Side = 'cheap' | 'mid' | 'dear' | 'unknown'
export const SIDE_WORD: Record<Side, string> = { cheap: '便宜', mid: '一般', dear: '偏贵', unknown: '无法判断' }
/** 和指数估值页同一套 30% / 70% 分界，按原始数值比 */
export const pctSide = (p: number | null): Side => (p == null ? 'unknown' : p <= 30 ? 'cheap' : p >= 70 ? 'dear' : 'mid')
export const scoreSide = (s: number): Side => (s >= 60 ? 'cheap' : s < 40 ? 'dear' : 'mid')

export function comparison({ current: c }: Lookthrough) {
  const rows = [
    { id: 'pe', label: '官方市盈率', hint: '几年利润能买下它', value: c.peOfficial == null ? null : `${num(c.peOfficial, 2)} 倍`, p: c.pct.peOfficial },
    { id: 'dy', label: '股息率', hint: '一年分红占股价多少', value: c.dy == null ? null : pct(c.dy, 2), p: c.pct.dy },
    { id: 'spread', label: '股息率减国债', hint: c.cgb10y == null ? '国债利率缺数' : `10 年期国债 ${pct(c.cgb10y, 2)}`, value: c.spread == null ? null : `${(c.spread * 100).toFixed(2)} 个百分点`, p: c.pct.spread },
  ].map(r => ({
    ...r,
    value: r.value ?? '缺数',
    side: r.value == null ? 'unknown' as const : pctSide(r.p),
    note: r.p == null ? '缺历史分位' : `历史上 ${precise(r.p, 0, [30, 70])}% 的周比现在便宜`,
  }))
  const side = scoreSide(c.score[1])
  const word = verdict(c.score[1]).word
  const known = rows.filter(r => r.side !== 'unknown')
  const lacking = rows.filter(r => r.side === 'unknown').map(r => r.label).join('、')
  return { rows, side, word, title: compareTitle(known, side, word) + (lacking && known.length ? `；${lacking}缺数，没法比` : '') }
}

function compareTitle(known: { label: string; side: Side; p: number | null }[], side: Side, word: string): string {
  if (!known.length) return `软件上的数缺数，没法对照；穿透说${word}`
  if (known.every(r => r.side === side)) return `方向相同：软件上的数说${SIDE_WORD[side]}，穿透说${word}`
  // 位置特别极端的把分位写进标题
  const name = (r: { label: string; p: number | null }): string => (r.p != null && (r.p >= 90 || r.p <= 10) ? `${r.label}（历史 ${Math.round(r.p)}% ${r.p >= 90 ? '高位' : '低位'}）` : r.label)
  const said = (['dear', 'mid', 'cheap'] as const).flatMap(s => {
    const names = known.filter(r => r.side === s).map(name).join('、')
    return names ? [`${names}说${SIDE_WORD[s]}`] : []
  })
  const all = new Set([side, ...known.map(r => r.side)])
  return `${all.has('cheap') && all.has('dear') ? '说法打架' : '说法不一样'}：${said.join('，')}；穿透说${word}`
}

export type Hit = 'yes' | 'some' | 'no' | 'unknown'
export const HIT_WORD: Record<Hit, string> = { yes: '中了', some: '中了一点', no: '没中', unknown: '无法判断' }
export interface Trap { id: string; name: string; hit: Hit; big: string; unit: string; text: string }

/** 容差只用来抵消小数计算误差 */
const reach = (v: number, line: number): boolean => v >= line - 1e-9
const level = (v: number, some: number, yes: number): Hit => (reach(v, yes) ? 'yes' : reach(v, some) ? 'some' : 'no')
/** 差几个百分点；挨着分界线时多写一位 */
const points = (v: number): string => precise(v * 100, 2, [0.05, 0.5])

/** 各行业权重变化最大的几个，用于「换了一批股票」 */
export function sectorDrift({ drift: { snapshots } }: Lookthrough, count = 4) {
  if (!snapshots.length) return []
  const weightAt = (i: number, board: string): number => snapshots[i]!.sectors.find(s => s.board === board)?.weight ?? 0
  const boards = [...new Set(snapshots.flatMap(s => s.sectors.map(x => x.board)))]
  return boards
    .map(board => ({ board, weights: snapshots.map((_, i) => weightAt(i, board)) }))
    .sort((a, b) => Math.max(...b.weights) - Math.min(...b.weights) - Math.max(...a.weights) + Math.min(...a.weights))
    .slice(0, count)
}

function peTrap({ pe, peNormalized: norm }: Lookthrough['current']): Omit<Trap, 'id' | 'name'> {
  if (pe == null || norm == null || pe <= 0) return { hit: 'unknown', big: norm == null ? '缺数' : num(norm), unit: norm == null ? '' : '倍，按正常年份的利润算', text: '缺现在或正常年份的市盈率，没法比。' }
  const gap = norm / pe - 1
  const now = `同样按指数权重算，现在的利润对应 ${num(pe)} 倍。`
  return {
    hit: level(gap, 0.03, 0.1), big: num(norm), unit: '倍，按正常年份的利润算',
    text: now + (reach(gap, 0.03) ? `现在的利润比正常年份高，换成正常利润，市盈率要高 ${precise(gap * 100, 0, [3, 10])}%。`
      : reach(-gap, 0.03) ? '现在的利润反而比正常年份低，市盈率没有把它说便宜。' : '两个数差不多，现在的利润没有虚高。'),
  }
}

function driftTrap({ drift }: Lookthrough): Omit<Trap, 'id' | 'name'> {
  const last = drift.turnover[drift.turnover.length - 1]
  const [first, now] = [drift.snapshots[0], drift.snapshots[drift.snapshots.length - 1]]
  const own = first && now && first.fairPe != null && now.fairPe != null
    ? `这批股票本身值的市盈率，${yearMonth(first.date)}是 ${num(first.fairPe)} 倍，现在是 ${num(now.fairPe)} 倍，两头不能直接比。` : ''
  if (!last) return { hit: 'unknown', big: '缺数', unit: '', text: `缺换股记录，没法判断。${own}` }
  const shares = drift.turnover.map(t => t.weightReplaced)
  const range = shares.length > 1 ? `最近 ${shares.length} 次调样，每次换掉 ${pct(Math.min(...shares), 0)} 到 ${pct(Math.max(...shares), 0)}。` : ''
  return {
    hit: level(last.weightReplaced, 0.1, 0.25), big: `${precise(last.weightReplaced * 100, 0, [10, 25])}%`, unit: `的权重在 ${yearMonth(last.date)}换掉了`,
    text: `那次换了 ${last.namesReplaced} 只。${range}${own}`,
  }
}

function dyTrap({ current: c, params }: Lookthrough): Omit<Trap, 'id' | 'name'> {
  if (c.dy == null || c.g == null) return { hit: 'unknown', big: c.dy == null ? '缺数' : pct(c.dy, 2), unit: c.dy == null ? '' : '现在的股息率', text: '缺股息率或增长的数，没法判断。' }
  const need = c.rf + params.erp - c.g
  const short = need - c.dy
  return {
    hit: level(short, 0.0005, 0.005), big: pct(c.dy, 2), unit: '现在的股息率',
    text: `按国债利率加风险补偿、再减去增长，合理的股息率是 ${pct(need, 2)}。${reach(short, 0.0005) ? `现在还差 ${points(short)} 个百分点，光看股息不够。` : reach(-short, 0.0005) ? `现在高出 ${points(-short)} 个百分点。` : '现在正好差不多。'}`,
  }
}

function spreadTrap({ current: c, params }: Lookthrough): Omit<Trap, 'id' | 'name'> {
  const [low, mid, high] = c.impliedErp
  const spread = c.spread == null ? '股息率减当日国债缺数。' : `股息率减当日国债为 ${(c.spread * 100).toFixed(2)} 个百分点。`
  if (mid == null) return { hit: 'unknown', big: '算不出', unit: '', text: `${spread}按本站中性假设，找不到能让估值正好等于现价的风险补偿。` }
  const range = [low != null && `保守 ${pct(low)}`, high != null && `乐观 ${pct(high)}`].filter(Boolean).join('，')
  return {
    hit: level(params.erp - mid, 0.0005, 0.005), big: pct(mid), unit: '本站倒推的风险补偿',
    text: `${spread}这是另一种算法：按本站中性假设倒推，让估值正好等于现价的风险补偿约为 ${pct(mid)}${range && `（${range}）`}，本站要求 ${pct(params.erp, 0)}。`,
  }
}

export function traps(data: Lookthrough): Trap[] {
  return [
    { id: 'pe', name: '低市盈率', ...peTrap(data.current) },
    { id: 'drift', name: '换了一批股票', ...driftTrap(data) },
    { id: 'dy', name: '高股息率', ...dyTrap(data) },
    { id: 'spread', name: '利差', ...spreadTrap(data) },
  ]
}

export const CLASS_WORD: Record<StockClass, string> = { bank: '银行', cyclical: '周期股', infra: '公用事业', general: '一般公司' }

/** 便宜主要来自哪一类 */
export function cheapFrom(rows: Constituent[]): string {
  const total = rows.reduce((s, r) => s + r.weight, 0)
  if (!(total > 0)) return ''
  const groups = (Object.keys(CLASS_WORD) as StockClass[]).flatMap(cls => {
    const list = rows.filter(r => r.cls === cls)
    const weight = list.reduce((s, r) => s + r.weight, 0)
    return weight > 0 ? [{ name: CLASS_WORD[cls], weight: weight / total, vp: list.reduce((s, r) => s + r.weight * r.vp[1], 0) / weight }] : []
  }).sort((a, b) => b.weight * (b.vp - 1) - a.weight * (a.vp - 1))
  const [top, ...rest] = groups
  const each = (g: { name: string; weight: number; vp: number }): string => `${g.name}占 ${pct(g.weight)}、价值比 ${vpText(g.vp)}`
  const lead = relation(top!.vp) === 'below' ? `便宜主要来自${top!.name}：${each(top!)}` : `没有哪一类便宜：${each(top!)}`
  const below = rows.filter(r => relation(r.vp[1]) === 'above').reduce((s, r) => s + r.weight, 0) / total
  return `${lead}。${rest.length ? `其余的，${rest.map(each).join('；')}。` : ''}按权重算，${pct(below, 0)} 的持仓价值比低于 1，也就是现价比价值高。`
}

/** 增长顶在国债利率上限的权重占比 */
export function growthCapped({ constituents, current }: Lookthrough): number | null {
  const known = constituents.filter(r => r.growth != null)
  const total = known.reduce((s, r) => s + r.weight, 0)
  return total > 0 ? known.filter(r => r.growth! >= current.rf - 1e-6).reduce((s, r) => s + r.weight, 0) / total : null
}

export function profitRatio(c: Constituent): number | null {
  return c.normProfit != null && c.ttm != null && c.ttm > 0 ? c.normProfit / c.ttm : null
}

/** 金融企业不做现金检验 */
export const skipsCash = (c: Constituent): boolean => c.cls === 'bank' || /证券|保险|多元金融/.test(c.board)
const noCash = (c: Constituent): boolean => c.cashCover == null || c.flags.some(f => f.includes('现金'))
/** 系数最低记 0.5，等于 0.5 时实际可能更少 */
const atFloor = (k: number): boolean => k <= 0.5 + 1e-9
const cashShare = (k: number): string => `${precise(k * 100, 0, [50, 100])}%`
export function cashText(c: Constituent): string {
  if (skipsCash(c)) return '不查'
  if (noCash(c)) return '没数据'
  const k = c.cashCover!
  return reach(k, 1) ? '够' : atFloor(k) ? '最多够一半' : `够 ${cashShare(k)}`
}

/** 成分股的一句依据 */
export function basis(c: Constituent): string {
  const parts: string[] = []
  const ratio = profitRatio(c)
  if (c.normProfit == null) parts.push('缺正常利润的数')
  else if (c.normProfit <= 0) parts.push(`正常年份也不赚钱，价值按零算，价值比按下限 ${vpText(c.vp[1])} 记`)
  else if (c.cls !== 'bank') {
    const usual = c.cls === 'cyclical' ? '跨周期的正常利润' : '近几年的正常利润'
    if (c.ttm == null) parts.push('缺最近一年的利润，没法和正常年份比')
    else if (ratio == null) parts.push(`最近一年${c.ttm < 0 ? '亏损' : '没赚到钱'}，按${usual}估`)
    else if (ratio < 0.95) parts.push(`${usual}只有现在的 ${Math.round(ratio * 100)}%，现在赚得比平时多`)
    else if (ratio > 1.05) parts.push(`${usual}是现在的 ${Math.round(ratio * 100)}%，现在赚得比平时少`)
    else parts.push(`现在的利润和${usual}差不多`)
  }
  if (c.cls === 'bank') {
    parts.push(c.fairPb != null && c.pb != null ? `照它的赚钱能力，合理市净率 PB 约 ${num(c.fairPb, 2)}，现在 ${num(c.pb, 2)}` : '缺市净率的数')
    if (c.bank?.npl != null || c.bank?.coverage != null) parts.push(`不良率 ${pct(c.bank.npl, 2)}，拨备覆盖率 ${pct(c.bank.coverage, 0)}`)
  }
  if (!skipsCash(c)) {
    if (noCash(c)) parts.push('现金数据不全，分红没打折')
    else if (atFloor(c.cashCover!)) parts.push('扣掉投资后的现金最多够付一半的分红和利息')
    else if (!reach(c.cashCover!, 1)) parts.push(`扣掉投资后的现金只够付 ${cashShare(c.cashCover!)} 的分红和利息`)
  }
  for (const f of c.flags.filter(x => !x.includes('现金'))) {
    parts.push(f.includes('贷款') ? '没有贷款数据，坏账没扣' : f.includes('年报') ? '年报不到五年，估得更粗' : '有些数据不全，估得更粗')
  }
  return `${parts.join('；')}。`
}

export type SortKey = 'weight' | 'cheap' | 'dear'
export interface Group { board: string | null; rows: Constituent[] }
/** 按权重时分行业；按价值比时全部放在一起排，才看得出谁最便宜 */
export function arrange(rows: Constituent[], sort: SortKey): Group[] {
  if (sort !== 'weight') {
    const sign = sort === 'cheap' ? -1 : 1
    return [{ board: null, rows: [...rows].sort((a, b) => sign * (a.vp[1] - b.vp[1])) }]
  }
  const groups = new Map<string, Constituent[]>()
  for (const r of rows) groups.set(r.board, [...(groups.get(r.board) ?? []), r])
  const total = (list: Constituent[]): number => list.reduce((s, r) => s + r.weight, 0)
  return [...groups].map(([board, list]) => ({ board, rows: list.sort((a, b) => b.weight - a.weight) })).sort((a, b) => total(b.rows) - total(a.rows))
}

/** 每年最后一周加最新一周，给看不清曲线的人用 */
export function yearEnds(weekly: Lookthrough['weekly']): Lookthrough['weekly'] {
  return weekly.filter((w, i) => weekly[i + 1]?.[0].slice(0, 4) !== w[0].slice(0, 4))
}

/** 首尾日期隔了几年 */
export const spanYears = (weekly: Lookthrough['weekly']): number =>
  Math.max(1, Math.round((Date.parse(weekly[weekly.length - 1]![0]) - Date.parse(weekly[0]![0])) / 31_557_600_000))
