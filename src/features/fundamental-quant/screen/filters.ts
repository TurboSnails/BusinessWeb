import type { PresetKey } from '../types'
import { FLAG, PRESET_KEYS } from '../types'
import { hasFlag } from './format'
import type { ScreenRow } from './rows'

export const DEFAULT_PRESET: PresetKey = 'cn_multi4'
/** 先列 20 只（手机上约三屏），点「显示更多」每次加 200 只 */
export const FIRST_ROWS = 20
export const PAGE_CHUNK = 200

export type ListMode = 'top20' | 'all'
export type SortKey =
  | 'code' | 'name' | 'industry' | 'mcap' | 'score' | 'rank'
  | 'pe' | 'pb' | 'dy' | 'roe' | 'gpa' | 'growth' | 'sue' | 'f8'

export interface ScreenFilters {
  preset: PresetKey
  list: ListMode
  /** 显示池外 */
  showOut: boolean
  /** 显示流通市值最小 30% */
  showMin30: boolean
  industry: string
  sizeTier: '' | '0' | '1' | '2'
  f8Min: number | null
  /** 名称 / 代码搜索（screen 用 sq，避免与 handbook 的 q 冲突） */
  sq: string
  /** 只看站内有研究页的股票 */
  researchedOnly: boolean
  excludeSt: boolean
  excludeFin: boolean
  excludeLoss: boolean
  sort: SortKey
  dir: 'asc' | 'desc'
}

export const DEFAULT_FILTERS: ScreenFilters = {
  preset: DEFAULT_PRESET,
  list: 'top20',
  showOut: false,
  showMin30: false,
  industry: '',
  sizeTier: '',
  f8Min: null,
  sq: '',
  researchedOnly: false,
  excludeSt: false,
  excludeFin: false,
  excludeLoss: false,
  sort: 'score',
  dir: 'desc',
}

const PRESET_SET = new Set<string>(PRESET_KEYS)

const SORT_SET = new Set<string>([
  'code', 'name', 'industry', 'mcap', 'score', 'rank',
  'pe', 'pb', 'dy', 'roe', 'gpa', 'growth', 'sue', 'f8',
])

export function parseScreenFilters(params: URLSearchParams, availablePresets: PresetKey[]): ScreenFilters {
  const rawPreset = params.get('preset')
  const preset = (availablePresets.includes(rawPreset as PresetKey)
    ? rawPreset
    : PRESET_SET.has(rawPreset ?? '') ? rawPreset : DEFAULT_PRESET) as PresetKey
  const list: ListMode = params.get('list') === 'all' ? 'all' : 'top20'
  const f8Raw = params.get('f8')
  const f8Parsed = f8Raw != null && f8Raw !== '' ? Number(f8Raw) : null
  const f8Min = f8Parsed != null && Number.isFinite(f8Parsed) ? f8Parsed : null
  const tier = params.get('tier')
  const sizeTier = tier === '0' || tier === '1' || tier === '2' ? tier : ''
  const sortRaw = params.get('sort')
  const sort = (SORT_SET.has(sortRaw ?? '') ? sortRaw : 'score') as SortKey
  const dir = params.get('dir') === 'asc' ? 'asc' : 'desc'
  // ?tier=0 深链若未开「含最小 30%」，自动视为打开，避免静默空结果
  const showMin30 = params.get('min30') === '1' || sizeTier === '0'
  return {
    preset: availablePresets.includes(preset) ? preset : (availablePresets[0] ?? DEFAULT_PRESET),
    list,
    showOut: params.get('out') === '1',
    showMin30,
    industry: params.get('ind') ?? '',
    sizeTier,
    f8Min,
    sq: params.get('sq') ?? '',
    researchedOnly: params.get('researched') === '1',
    excludeSt: params.get('exST') === '1',
    excludeFin: params.get('exFin') === '1',
    excludeLoss: params.get('exLoss') === '1',
    sort,
    dir,
  }
}

/** 把筛选写回 URL；默认值删除，保留其它页签参数 */
export function writeScreenFilters(
  prev: URLSearchParams,
  filters: ScreenFilters,
  defaults: ScreenFilters = DEFAULT_FILTERS,
): URLSearchParams {
  const next = new URLSearchParams(prev)
  const setOrDel = (key: string, value: string, isDefault: boolean) => {
    if (isDefault || value === '') next.delete(key)
    else next.set(key, value)
  }
  setOrDel('preset', filters.preset, filters.preset === defaults.preset)
  setOrDel('list', filters.list, filters.list === defaults.list)
  setOrDel('out', '1', !filters.showOut)
  setOrDel('min30', '1', !filters.showMin30)
  setOrDel('ind', filters.industry, !filters.industry)
  setOrDel('tier', filters.sizeTier, !filters.sizeTier)
  setOrDel('f8', filters.f8Min == null ? '' : String(filters.f8Min), filters.f8Min == null)
  setOrDel('sq', filters.sq.trim(), !filters.sq.trim())
  setOrDel('researched', '1', !filters.researchedOnly)
  setOrDel('exST', '1', !filters.excludeSt)
  setOrDel('exFin', '1', !filters.excludeFin)
  setOrDel('exLoss', '1', !filters.excludeLoss)
  setOrDel('sort', filters.sort, filters.sort === defaults.sort)
  setOrDel('dir', filters.dir, filters.dir === defaults.dir)
  return next
}

function sortValue(row: ScreenRow, key: SortKey, preset: PresetKey): number | string | null {
  switch (key) {
    case 'code': return row.code
    case 'name': return row.name
    case 'industry': return row.industry
    case 'mcap': return row.mcap
    case 'score': return row.scores[preset]
    case 'rank': return row.ranks[preset]
    case 'pe': return row.display.cn_ep_ttm
    case 'pb': return row.display.cn_bp
    case 'dy': return row.display.cn_dy_ttm
    case 'roe': return row.display.cn_roe_ttm
    case 'gpa': return row.display.cn_gpa_ttm
    case 'growth': return row.display.cn_np_growth_yoy
    case 'sue': return row.display.cn_sue
    case 'f8': return row.f8
    default: return null
  }
}

export function applyScreenFilters(
  rows: ScreenRow[],
  filters: ScreenFilters,
  options?: { researchedCodes?: Set<string> },
): ScreenRow[] {
  const q = filters.sq.trim().toLowerCase()
  const researched = options?.researchedCodes
  let out = rows.filter(row => {
    if (!filters.showOut && hasFlag(row.flags, FLAG.OUT_OF_UNIVERSE)) return false
    if (!filters.showMin30 && hasFlag(row.flags, FLAG.SIZE_CUT)) return false
    if (filters.list === 'top20' && row.top[filters.preset] !== 1) return false
    if (filters.industry && row.industry !== filters.industry) return false
    if (filters.sizeTier !== '' && String(row.sizeTier) !== filters.sizeTier) return false
    if (filters.f8Min != null && (row.f8 == null || row.f8 < filters.f8Min)) return false
    if (filters.researchedOnly && researched && !researched.has(row.code)) return false
    if (filters.excludeSt && hasFlag(row.flags, FLAG.ST)) return false
    if (filters.excludeFin && hasFlag(row.flags, FLAG.FINANCIAL)) return false
    if (filters.excludeLoss && hasFlag(row.flags, FLAG.LOSS)) return false
    if (q && !row.code.toLowerCase().includes(q) && !row.name.toLowerCase().includes(q)) return false
    return true
  })

  const { sort, dir, preset } = filters
  const mult = dir === 'asc' ? 1 : -1
  out = [...out].sort((a, b) => {
    const va = sortValue(a, sort, preset)
    const vb = sortValue(b, sort, preset)
    if (va == null && vb == null) return a.code.localeCompare(b.code)
    if (va == null) return 1
    if (vb == null) return -1
    if (typeof va === 'string' && typeof vb === 'string') {
      const cmp = va.localeCompare(vb, 'zh-CN')
      return cmp === 0 ? a.code.localeCompare(b.code) : cmp * (dir === 'asc' ? 1 : -1)
    }
    // 分数经过舍入，且同分证券的名次由导出端按稳定哈希决定。
    if (sort === 'score' && va === vb) {
      const ar = a.ranks[preset]
      const br = b.ranks[preset]
      if (ar != null && br != null) return (br - ar) * mult
    }
    const cmp = (Number(va) - Number(vb)) * mult
    return cmp === 0 ? a.code.localeCompare(b.code) : cmp
  })
  return out
}

export function toggleSort(current: ScreenFilters, key: SortKey): ScreenFilters {
  if (current.sort === key) {
    return { ...current, dir: current.dir === 'desc' ? 'asc' : 'desc' }
  }
  // 名次默认升序（1 最好）；其它默认降序
  return { ...current, sort: key, dir: key === 'rank' || key === 'code' || key === 'name' || key === 'industry' ? 'asc' : 'desc' }
}
