// ETF 清单（/industry-etf）的数据模型：把宽基、策略/商品/货币、场外债基、7 个行业组统一成一种行，
// 再和每日技术面快照（public/data/etf-technical-latest.json）拼起来，算出给普通人看的走势标签、
// 页顶概览、筛选与排序。纯函数，页面组件只负责渲染。
import { BROAD_ETFS, type BroadEtf, type BroadEtfCandidate } from '../../data/broadEtf'
import { INDUSTRY_GROUPS, internalNoteSlug, type EtfItem } from '../../data/industryEtf'
import type { EtfTechRecord, TechPeriod } from '../../data/etfTechnical'
import { latestEtfNote } from '../../utils/etfJudgment'

export type EtfCategory = 'broad' | 'other' | 'bond' | 'industry'
export type EtfLink = { label: string; to?: string; href?: string; title?: string }

/** 宽基规模/成交快照：入选日与规模日、成交日分开标，避免和技术面或笔记日期混读 */
export type BroadMetricsPeer = {
  code: string
  name: string
  annualFeePct: number
  aumYi: number
  aumAsOf: string
  turnoverYi: number
  quoteAsOf: string
  sourceUrl: string
  quoteUrl: string
  selected: boolean
}

export type BroadMetrics = {
  indexName: string
  /** 当初写入清单的入选日（历史决策时点，不是本次规模/成交快照） */
  selectedAsOf: string
  annualFeePct: number
  aumYi: number
  aumAsOf: string
  turnoverYi: number
  quoteAsOf: string
  sourceUrl: string
  quoteUrl: string
  peers: BroadMetricsPeer[]
}

export type EtfRow = {
  code: string
  /** 清单里登记的名称；策略/商品/货币与债基没有登记，用行情数据里的名称 */
  name: string | null
  category: EtfCategory
  sectionId: string
  sectionName: string
  /** 跟踪什么：宽基写指数与定位，策略类写类别，行业写持仓分布 */
  profileTitle?: string
  profileText?: string
  profileNote?: string
  holdings: string[]
  weights?: Pick<EtfItem, 'weightAsOf' | 'weightBasis'>
  noteSlug: string | null
  links: EtfLink[]
  gridHref: string | null
  /** 仅宽基：规模、成交与同指数候选对照（只展示数据，不改选品） */
  broadMetrics?: BroadMetrics
}

/** 策略 / 商品 / 货币 ETF 与场外债基的代码清单；名称与行情指标来自 etf-technical 数据 */
export const OTHER_ETFS: Array<{ code: string; kind: '策略' | '商品' | '货币'; role: string }> = [
  { code: '512890', kind: '策略', role: '红利低波因子' },
  { code: '518880', kind: '商品', role: '黄金现货' },
  { code: '511880', kind: '货币', role: '场内现金管理' },
]
export const BOND_FUNDS = ['000015', '006337', '161716', '110017', '019372', '010011', '000143']

export const gridHref = (code: string, name: string): string => `/grid-trading?code=${code}&name=${encodeURIComponent(name)}`

/** 持仓分布「芯片设计 30.81%、半导体设备 18.92%」拆成一项一项 */
export function splitSubTheme(subTheme: string): string[] {
  if (subTheme.includes('%')) {
    const list = subTheme.split(/(?<=%)[、\s]*/).map(s => s.trim()).filter(Boolean)
    if (list.length > 0) return list
  }
  return subTheme.includes('、') ? subTheme.split('、').map(s => s.trim()).filter(Boolean) : [subTheme]
}

/**
 * 研究链接：本产品笔记优先，去重后再附清单登记的行业/参考笔记；外链保留。
 * F004：有 referenceUrl 时不能丢掉 latestEtfNote（如 562500 / 159865）。
 */
export function industryLinks(item: EtfItem): EtfLink[] {
  const links: EtfLink[] = []
  const seen = new Set<string>()
  const push = (link: EtfLink) => {
    const key = link.to ?? link.href
    if (!key || seen.has(key)) return
    seen.add(key)
    links.push(link)
  }

  const own = latestEtfNote(item.code)
  const refSlug = internalNoteSlug(item.referenceUrl)
  if (own) {
    // 参考笔记就是本产品分析时，沿用清单里的短标题，避免把长 note.title 塞进链接列
    const label = refSlug === own.slug && item.referenceTitle ? item.referenceTitle : own.title
    push({ label, to: `/notes/${own.slug}`, title: label })
  }
  if (item.referenceUrl) {
    const label = item.referenceTitle || '参考'
    if (refSlug) push({ label, to: `/notes/${refSlug}`, title: label })
    else push({ label: `${label} ↗`, href: item.referenceUrl, title: label })
  }
  return links
}

function peerOf(candidate: BroadEtfCandidate, selectedCode: string): BroadMetricsPeer {
  return {
    code: candidate.code,
    name: candidate.name,
    annualFeePct: candidate.annualFeePct,
    aumYi: candidate.aumYi,
    aumAsOf: candidate.aumAsOf,
    turnoverYi: candidate.turnoverYi,
    quoteAsOf: candidate.quoteAsOf,
    sourceUrl: candidate.sourceUrl,
    quoteUrl: candidate.quoteUrl,
    selected: candidate.code === selectedCode,
  }
}

export function broadMetricsOf(item: BroadEtf): BroadMetrics {
  return {
    indexName: item.indexName,
    selectedAsOf: item.selectedAsOf,
    annualFeePct: item.annualFeePct,
    aumYi: item.aumYi,
    aumAsOf: item.aumAsOf,
    turnoverYi: item.turnoverYi,
    quoteAsOf: item.quoteAsOf,
    sourceUrl: item.sourceUrl,
    quoteUrl: item.quoteUrl,
    peers: item.candidates.map(c => peerOf(c, item.code)),
  }
}

export const SECTION_BROAD = { id: 'broad-etf', name: '宽基 ETF' }
export const SECTION_OTHER = { id: 'other-etf', name: '策略、商品与货币 ETF' }
export const SECTION_BOND = { id: 'bond-fund', name: '债券基金（场外）' }

export function buildRows(): EtfRow[] {
  const broad: EtfRow[] = BROAD_ETFS.map(item => {
    const slug = latestEtfNote(item.code)?.slug ?? null
    return {
      code: item.code, name: item.name, category: 'broad', sectionId: SECTION_BROAD.id, sectionName: '宽基',
      profileTitle: item.family, profileText: item.category, profileNote: item.coverage, holdings: [],
      noteSlug: slug,
      links: [...(slug ? [{ label: '分析报告', to: `/notes/${slug}` }] : []), { label: '基金档案 ↗', href: item.sourceUrl }],
      gridHref: gridHref(item.code, item.name),
      broadMetrics: broadMetricsOf(item),
    }
  })
  const other: EtfRow[] = OTHER_ETFS.map(item => ({
    code: item.code, name: null, category: 'other', sectionId: SECTION_OTHER.id, sectionName: item.kind,
    profileTitle: item.kind, profileText: item.role, holdings: [],
    noteSlug: latestEtfNote(item.code)?.slug ?? null, links: [], gridHref: null,
  }))
  const bond: EtfRow[] = BOND_FUNDS.map(code => ({
    code, name: null, category: 'bond', sectionId: SECTION_BOND.id, sectionName: '债基',
    profileTitle: '场外债基', profileText: '按披露净值', holdings: [],
    noteSlug: null, links: [{ label: '债基研究报告', to: '/invest/bond-fund-report' }], gridHref: null,
  }))
  const industry: EtfRow[] = INDUSTRY_GROUPS.flatMap(group => group.items.map(item => ({
    code: item.code, name: item.name, category: 'industry' as const, sectionId: group.id, sectionName: group.name,
    holdings: splitSubTheme(item.subTheme),
    weights: { weightAsOf: item.weightAsOf, weightBasis: item.weightBasis },
    // 有研究笔记就点代码/名称直接跳转；优先该 ETF 自己的分析笔记，其次是清单里登记的站内参考。
    noteSlug: latestEtfNote(item.code)?.slug ?? internalNoteSlug(item.referenceUrl),
    links: industryLinks(item),
    gridHref: gridHref(item.code, item.name),
  })))
  return [...broad, ...other, ...bond, ...industry]
}

// ---------- 走势标签 ----------

export type TrendStatus = 'up' | 'sideways' | 'down' | 'na'
export type Trend = { status: TrendStatus; label: string; hint: string | null; reason: string }

export const TREND_LABEL: Record<TrendStatus, string> = { up: '上升趋势', sideways: '震荡', down: '下降趋势', na: '暂不判断' }

const MA_PLAIN: Record<'多头' | '空头' | '震荡', string> = {
  多头: '均线向上排开（价格在 5、10、20 根均线之上，短的在长的上面）',
  空头: '均线向下排开（价格在 5、10、20 根均线之下，短的在长的下面）',
  震荡: '均线交错，没排成一个方向',
}

function periodText(label: string, p: TechPeriod): string {
  if (p.ma == null) return `${label}：K 线不足 20 根，不判断`
  return `${label}${p.complete ? '' : '（本期未结束）'}：${MA_PLAIN[p.ma]}`
}

/**
 * 一只 ETF 一个走势标签：周线定中期方向，日线做确认。
 * 周线向上排开且日线没转成向下 → 上升趋势；周线向下排开且日线没转成向上 → 下降趋势；其余为震荡。
 * 只描述价格走势，不是买卖建议。
 */
export function trendOf(rec: EtfTechRecord | undefined): Trend {
  if (!rec) return { status: 'na', label: TREND_LABEL.na, hint: null, reason: '还没有取到这只基金的行情数据。' }
  if (rec.kind === '货币') {
    return { status: 'na', label: '现金类', hint: null, reason: '货币 ETF 收的是利息，价格每天只涨一点点，均线信号没有意义。' }
  }
  const { day, week } = rec
  if (day.ma == null || week.ma == null) {
    return { status: 'na', label: TREND_LABEL.na, hint: null, reason: `上市时间短，K 线不够 20 根，暂不判断。${periodText('周线', week)}；${periodText('日线', day)}。` }
  }
  const status: TrendStatus = week.ma === '多头' && day.ma !== '空头' ? 'up'
    : week.ma === '空头' && day.ma !== '多头' ? 'down'
      : 'sideways'
  let hint: string | null = null
  if (status === 'sideways') {
    if (week.ma === '多头' && day.ma === '空头') hint = '短期回调'
    else if (week.ma === '空头' && day.ma === '多头') hint = '短期反弹'
    else if (day.ma === '多头') hint = '短期转强'
    else if (day.ma === '空头') hint = '短期转弱'
  }
  const bondTail = rec.kind === '债基' ? '债基净值波动很小，走势标签参考价值有限。' : ''
  const reason = `${periodText('周线', week)}；${periodText('日线', day)}。周线定方向，日线做确认。${bondTail}`
  return { status, label: TREND_LABEL[status], hint, reason }
}

// ---------- 拼上行情 ----------

export type EtfView = EtfRow & { rec?: EtfTechRecord; displayName: string; trend: Trend }

export function joinTech(rows: EtfRow[], tech: Map<string, EtfTechRecord>): EtfView[] {
  return rows.map(row => {
    const rec = tech.get(row.code)
    const displayName = row.name ?? rec?.name ?? row.code
    // 策略/商品/货币 ETF 的名称来自行情数据，网格链接在这里补上
    const grid = row.category === 'other' ? gridHref(row.code, displayName) : row.gridHref
    return { ...row, gridHref: grid, rec, displayName, trend: trendOf(rec) }
  })
}

// ---------- 页顶概览 ----------

/** 概览只统计场内 ETF：场外债基按披露净值、货币 ETF 不看走势，都不计入 */
export const countsInSummary = (v: EtfView): boolean => !!v.rec && v.category !== 'bond' && v.rec.kind !== '货币'

export type GroupStat = { name: string; avg20: number; count: number }
export type Mover = { code: string; name: string; ret20: number }
export type EtfSummary = {
  counted: number
  up: number; sideways: number; down: number; na: number
  todayUp: number; todayDown: number; todayFlat: number
  /** 多数 ETF 的数据日 */
  asOf: string | null
  /** 数据日是收盘后取的（close）还是盘中取的（intraday，附北京时间） */
  session: { kind: 'close' | 'intraday'; time: string | null }
  /** 数据日和多数不同的只数及日期（行情更新时个别基金先到或缺更新） */
  otherDates: Array<{ date: string; count: number }>
  groups: GroupStat[]
  leaders: Mover[]
  laggards: Mover[]
}

const isNum = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v)

export function summarize(views: EtfView[]): EtfSummary {
  const list = views.filter(countsInSummary)
  const count = (s: TrendStatus) => list.filter(v => v.trend.status === s).length
  const dateCount = new Map<string, number>()
  for (const v of list) dateCount.set(v.rec!.asOf, (dateCount.get(v.rec!.asOf) ?? 0) + 1)
  const dates = [...dateCount].sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]))
  const asOf = dates[0]?.[0] ?? null

  const byGroup = new Map<string, number[]>()
  for (const v of list) {
    if (v.category !== 'broad' && v.category !== 'industry') continue
    const r = v.rec!.return20SessionsPct
    if (!isNum(r)) continue
    byGroup.set(v.sectionName, [...(byGroup.get(v.sectionName) ?? []), r])
  }
  const groups = [...byGroup].map(([name, rs]) => ({ name, count: rs.length, avg20: rs.reduce((s, x) => s + x, 0) / rs.length }))
    .sort((a, b) => b.avg20 - a.avg20)

  const movers = list.filter(v => isNum(v.rec!.return20SessionsPct))
    .map(v => ({ code: v.code, name: v.displayName, ret20: v.rec!.return20SessionsPct as number }))
    .sort((a, b) => b.ret20 - a.ret20)

  const changes = list.map(v => v.rec!.changePct).filter(isNum)
  const retrieved = list.filter(v => v.rec!.asOf === asOf).map(v => v.rec!.retrievedAt).filter((t): t is string => !!t).sort().at(-1)
  return {
    counted: list.length,
    up: count('up'), sideways: count('sideways'), down: count('down'), na: count('na'),
    todayUp: changes.filter(c => c >= 0.005).length,
    todayDown: changes.filter(c => c <= -0.005).length,
    todayFlat: changes.filter(c => Math.abs(c) < 0.005).length,
    asOf,
    session: asOf ? sessionOf(asOf, retrieved) : { kind: 'close', time: null },
    otherDates: dates.slice(1).map(([date, n]) => ({ date, count: n })),
    groups,
    leaders: movers.slice(0, 3),
    laggards: movers.slice(-3).reverse(),
  }
}

/**
 * 行情是不是收盘后取的：取数时间（换成北京时间）和数据日同一天且早于 15:00，就是盘中价，
 * 「日涨跌」只算到取数那一刻。没有取数时间时按收盘处理。
 */
export function sessionOf(asOf: string, retrievedAt: string | undefined): EtfSummary['session'] {
  const t = retrievedAt ? Date.parse(retrievedAt) : NaN
  if (!Number.isFinite(t)) return { kind: 'close', time: null }
  const bj = new Date(t + 8 * 3_600_000).toISOString()
  const time = bj.slice(11, 16)
  return bj.slice(0, 10) === asOf && time < '15:00' ? { kind: 'intraday', time } : { kind: 'close', time }
}

// ---------- 筛选 ----------

/** 分类筛选：全部 / 四个大类 / 某个行业组 id */
export type SectionFilter = 'all' | 'broad-etf' | 'other-etf' | 'bond-fund' | 'industry' | string
export type EtfFilters = { q: string; section: SectionFilter; trend: 'all' | TrendStatus }
export const DEFAULT_FILTERS: EtfFilters = { q: '', section: 'all', trend: 'all' }

export function matchesSection(v: EtfView, section: SectionFilter): boolean {
  if (section === 'all') return true
  if (section === 'industry') return v.category === 'industry'
  return v.sectionId === section
}

export function matchesQuery(v: EtfView, q: string): boolean {
  const needle = q.trim().toLowerCase()
  if (!needle) return true
  const hay = [v.code, v.displayName, v.profileTitle, v.profileText, ...v.holdings].filter(Boolean).join(' ').toLowerCase()
  return needle.split(/\s+/).every(part => hay.includes(part))
}

export function filterRows(views: EtfView[], f: EtfFilters): EtfView[] {
  return views.filter(v => matchesSection(v, f.section) && matchesQuery(v, f.q) && (f.trend === 'all' || v.trend.status === f.trend))
}

// ---------- 排序 ----------

export type SortKey = 'name' | 'change' | 'ret20'
export type SortDir = 'asc' | 'desc'
export type SortState = { key: SortKey; dir: SortDir } | null

export const SORT_LABEL: Record<SortKey, string> = { name: '名称', change: '日涨跌', ret20: '近 20 日涨跌' }

/** 名称先升序、涨跌先从高到低；再点一次反过来，第三次回到清单默认顺序 */
export function nextSort(cur: SortState, key: SortKey): SortState {
  const first: SortDir = key === 'name' ? 'asc' : 'desc'
  if (!cur || cur.key !== key) return { key, dir: first }
  if (cur.dir === first) return { key, dir: first === 'asc' ? 'desc' : 'asc' }
  return null
}

const sortValue = (v: EtfView, key: SortKey): number | null => {
  const r = key === 'change' ? v.rec?.changePct : key === 'ret20' ? v.rec?.return20SessionsPct : null
  return isNum(r) ? r : null
}

/** 稳定排序；缺数据的始终排在最后 */
export function sortRows(views: EtfView[], sort: SortState): EtfView[] {
  if (!sort) return views
  const sign = sort.dir === 'asc' ? 1 : -1
  return views.map((v, i) => ({ v, i })).sort((a, b) => {
    if (sort.key === 'name') return sign * a.v.displayName.localeCompare(b.v.displayName, 'zh-Hans-CN') || a.i - b.i
    const x = sortValue(a.v, sort.key)
    const y = sortValue(b.v, sort.key)
    if (x == null || y == null) return x == null && y == null ? a.i - b.i : x == null ? 1 : -1
    return sign * (x - y) || a.i - b.i
  }).map(({ v }) => v)
}

export const ariaSort = (sort: SortState, key: SortKey): 'ascending' | 'descending' | 'none' =>
  sort?.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'

// ---------- 研究笔记备注 ----------

/** 「2026-10-13 收盘｜判断」拆成日期和正文；没有日期前缀时整段当正文 */
export function parseRemark(remark: string): { date: string | null; text: string } {
  const m = /^(\d{4}-\d{2}-\d{2})\s*收盘\s*[｜|]\s*([\s\S]*)$/.exec(remark.trim())
  return m ? { date: m[1], text: m[2].trim() } : { date: null, text: remark.trim() }
}

/** 两个 YYYY-MM-DD 相差几天（b − a） */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)
}

/** 同年写「10-13」，跨年写完整日期 */
export function shortDate(date: string, ref?: string | null): string {
  return ref && ref.slice(0, 4) === date.slice(0, 4) ? date.slice(5) : date
}
