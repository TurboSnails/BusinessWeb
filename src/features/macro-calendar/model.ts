// 宏观数据日历：public/data/macro-calendar.json（scripts/macro-calendar.mjs 生成）的形状、校验与筛选。
export type RegionId = 'us' | 'cn' | 'hk' | 'eu' | 'uk' | 'jp' | 'other'
export type MacroKind = 'data' | 'event'

export interface MacroItem {
  id: string
  kind: MacroKind
  /** ISO 时间；timeKnown 为 false 时只有日期可信 */
  at: string
  /** 北京时间日期 */
  day: string
  timeKnown: boolean
  country: string
  region: RegionId
  title: string
  /** 源站重要性 1–4 星 */
  importance: number
  unit: string | null
  actual: string | null
  forecast: string | null
  previous: string | null
  revised: string | null
  url: string | null
  /** 源站没有、按官方日程手动补录的条目（目前是美联储 FOMC） */
  manual: boolean
  /** 补录依据 */
  note: string | null
}

export interface MacroCalendar {
  fetchedAt: string
  window: { from: string; to: string }
  status: 'ok' | 'partial'
  items: MacroItem[]
}

const REGIONS = new Set<RegionId>(['us', 'cn', 'hk', 'eu', 'uk', 'jp', 'other'])
const DAY = /^\d{4}-\d{2}-\d{2}$/

function fail(path: string): never {
  throw new Error(`宏观日历数据结构异常：${path}`)
}
const obj = (v: unknown, p: string): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : fail(p))
const str = (v: unknown, p: string): string => (typeof v === 'string' && v.trim() ? v : fail(p))
const opt = (v: unknown, p: string): string | null => (v === null || v === undefined ? null : str(v, p))
const day = (v: unknown, p: string): string => (DAY.test(str(v, p)) ? v as string : fail(p))
const iso = (v: unknown, p: string): string => (Number.isFinite(Date.parse(str(v, p))) ? v as string : fail(p))

/** 源站同一天会把同一个数据写两遍，一条有时间、一条没有；有时间的那条在，就不列没时间的 */
export function dropUntimedTwins(items: MacroItem[]): MacroItem[] {
  const key = (i: MacroItem): string => [i.day, i.kind, i.country, i.title].join('|')
  const timed = new Set(items.filter(i => i.timeKnown).map(key))
  return items.filter(i => i.timeKnown || !timed.has(key(i)))
}

export function parseMacroCalendar(value: unknown): MacroCalendar {
  const body = obj(value, '根')
  const window = obj(body.window, 'window')
  if (!Array.isArray(body.items)) fail('items')
  const items = body.items.map((raw, i): MacroItem => {
    const row = obj(raw, `items[${i}]`)
    const p = (key: string) => `items[${i}].${key}`
    const kind = row.kind === 'data' || row.kind === 'event' ? row.kind : fail(p('kind'))
    const region = REGIONS.has(row.region as RegionId) ? row.region as RegionId : 'other'
    const importance = typeof row.importance === 'number' && Number.isInteger(row.importance) ? row.importance : fail(p('importance'))
    return {
      id: str(row.id, p('id')), kind, at: iso(row.at, p('at')), day: day(row.day, p('day')), timeKnown: row.timeKnown === true,
      country: str(row.country, p('country')), region, title: str(row.title, p('title')), importance,
      unit: opt(row.unit, p('unit')), actual: opt(row.actual, p('actual')), forecast: opt(row.forecast, p('forecast')),
      previous: opt(row.previous, p('previous')), revised: opt(row.revised, p('revised')), url: opt(row.url, p('url')),
      manual: row.manual === true, note: opt(row.note, p('note')),
    }
  })
  return {
    fetchedAt: iso(body.fetchedAt, 'fetchedAt'),
    window: { from: day(window.from, 'window.from'), to: day(window.to, 'window.to') },
    status: body.status === 'ok' ? 'ok' : 'partial',
    items: dropUntimedTwins(items),
  }
}

export const REGION_LABEL: Record<RegionId, string> = { us: '美国', cn: '中国', hk: '香港', eu: '欧洲', uk: '英国', jp: '日本', other: '其他' }

export type ViewId = 'upcoming' | 'released'
export type LevelId = 'key' | 'all'
export interface MacroFilter { view: ViewId; region: RegionId | 'all'; level: LevelId }

export const DEFAULT_FILTER: MacroFilter = { view: 'upcoming', region: 'all', level: 'key' }
/** 「重要」= 源站三星及以上（数据和宏观事件同一标准；小国央行决议多为一两星） */
export const isKey = (item: MacroItem): boolean => item.importance >= 3

export function filterFromSearch(params: URLSearchParams): MacroFilter {
  const region = params.get('region')
  return {
    view: params.get('view') === 'released' ? 'released' : 'upcoming',
    region: region && REGIONS.has(region as RegionId) ? region as RegionId : 'all',
    level: params.get('level') === 'all' ? 'all' : 'key',
  }
}

export function filterToSearch(filter: MacroFilter): URLSearchParams {
  const params = new URLSearchParams()
  if (filter.view !== DEFAULT_FILTER.view) params.set('view', filter.view)
  if (filter.region !== DEFAULT_FILTER.region) params.set('region', filter.region)
  if (filter.level !== DEFAULT_FILTER.level) params.set('level', filter.level)
  return params
}

/**
 * 按天分组。「接下来」= 今天及以后（今天已公布的也留在这里，带公布值），按时间正序；
 * 「已公布」= 今天以前，最近的一天在最上面。
 */
export function groupDays(items: MacroItem[], filter: MacroFilter, today: string): Array<{ day: string; items: MacroItem[] }> {
  const kept = items.filter(item =>
    (filter.view === 'upcoming' ? item.day >= today : item.day < today)
    && (filter.region === 'all' || item.region === filter.region)
    && (filter.level === 'all' || isKey(item)))
  const days = new Map<string, MacroItem[]>()
  for (const item of kept) days.set(item.day, [...(days.get(item.day) ?? []), item])
  const order = [...days.keys()].sort()
  if (filter.view === 'released') order.reverse()
  return order.map(d => ({
    day: d,
    items: (days.get(d) ?? []).sort((a, b) => Number(b.timeKnown) - Number(a.timeKnown) || a.at.localeCompare(b.at) || b.importance - a.importance),
  }))
}

/** 近十天先展开，其余收进折叠块；十天内一项都没有时，至少展开最近的一天 */
export function splitNear<T extends { day: string }>(days: T[], today: string, within = 10): { near: T[]; far: T[] } {
  const away = (d: string): number => Math.abs(Date.parse(`${d}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000
  const cut = Math.max(1, days.filter(d => away(d.day) <= within).length)
  return { near: days.slice(0, cut), far: days.slice(cut) }
}

/** 还没公布的里面星级最高的几件，按时间排；同星级先到的先列 */
export function topAhead(items: MacroItem[], today: string, limit = 3): MacroItem[] {
  return items
    .filter(item => item.day >= today && !item.actual && isKey(item))
    .sort((a, b) => b.importance - a.importance || a.at.localeCompare(b.at))
    .slice(0, limit)
    .sort((a, b) => a.at.localeCompare(b.at))
}

/** 卡片里的一句话：日期已经单独写了，去掉标题里重复的日期和国名 */
export function aheadLine(item: MacroItem): string {
  const title = item.title.replace(/^\d{1,2}月\d{1,2}日[：:]\s*/, '')
  return title.startsWith(item.country) ? title : `${item.country}：${title}`
}

function numeric(value: string | null): number | null {
  if (!value) return null
  const n = Number(value.replace(/[,%\s]/g, ''))
  return Number.isFinite(n) ? n : null
}

/** 公布值相对预期：只比数字，不判断好坏（通胀高于预期和就业高于预期含义相反）。 */
export function surprise(item: MacroItem): 'above' | 'below' | 'inline' | null {
  const actual = numeric(item.actual)
  const forecast = numeric(item.forecast)
  if (actual === null || forecast === null) return null
  if (Math.abs(actual - forecast) < 1e-9) return 'inline'
  return actual > forecast ? 'above' : 'below'
}

/** 只补百分号：其他单位（万人、亿美元…）源站已写在标题括号里。 */
export function withUnit(value: string | null, unit: string | null): string {
  if (value === null) return '—'
  return unit === '%' ? `${value}%` : value
}
