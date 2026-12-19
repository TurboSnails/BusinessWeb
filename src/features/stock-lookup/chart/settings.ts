// 工作台本机设置（design 第 4.2 节）。键沿用 stock-lookup.chart.settings；v2 新增 version 与指标列表 indicators，
// 同时保留旧字段 ma / macd / volume / volumeProfile / commonSignals / newsMarkers 并保持同步，
// 回滚到旧代码时旧的 normalizeSettings 仍能读出接近的图（旧代码只认 ma、macd、volume，新增指标不显示）。
// 已知限制：旧格式无法表达「没有均线」（旧代码把空 ma 当成默认 5/10/20/60），所以 v2 里删掉整组均线、
// 或均线组只剩旧代码不认的周期时，回滚后旧代码会显示默认 4 条均线。
import {
  normalizeInstances, placementOf,
  type IndicatorInstance, type Placement,
} from '../../chart-kernel'
import { MA_OPTIONS, type MaPeriod } from './indicators'

export const CHART_SETTINGS_KEY = 'stock-lookup.chart.settings'

export interface StoredIndicator extends IndicatorInstance {
  placement: Placement
}

export interface ChartSettings {
  version: 2
  /** 指标实例（均线组算 1 个）；主图、副图各 ≤ 3 */
  indicators: IndicatorInstance[]
  /** 旧字段：启用的均线周期（与 indicators 里的 SMA 组同步，只写旧代码允许的周期） */
  ma: MaPeriod[]
  /** 价位成交量（未保存过偏好时：桌面开、手机关，见 defaultVolumeProfileOn） */
  volumeProfile: boolean
  /** 旧字段：MACD 副图（与 indicators 同步） */
  macd: boolean
  /** 旧字段：成交量副图（与 indicators 同步） */
  volume: boolean
  /** 常见指标（金叉死叉 + 成交量突增），默认关 */
  commonSignals: boolean
  /** 新闻打点（工具栏另有即时开关；此字段作为默认） */
  newsMarkers: boolean
}

/** 与 chart-workbench.css 的手机断点一致（src/styles/breakpoints.ts 的 sm） */
export const MOBILE_QUERY = '(max-width: 640px)'

/**
 * 价位成交量默认值：手机窄屏上叠加条会挡住最近的 K 线，默认关；桌面默认开。
 * 拿不到 matchMedia（测试 / 旧浏览器）时按桌面处理。
 */
export function defaultVolumeProfileOn(): boolean {
  try {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true
    return !window.matchMedia(MOBILE_QUERY).matches
  } catch {
    return true
  }
}

const LEGACY_DEFAULT_MA: MaPeriod[] = [5, 10, 20, 60]

/** 旧字段 → 指标列表：SMA 组（主图）、成交量（副图 1）、MACD(12,26,9)（副图 2） */
export function indicatorsFromLegacy(ma: readonly number[], volume: boolean, macd: boolean): IndicatorInstance[] {
  const list: IndicatorInstance[] = [{ key: 'sma', params: { periods: [...ma] } }]
  if (volume) list.push({ key: 'vol', params: {} })
  if (macd) list.push({ key: 'macd', params: { fast: 12, slow: 26, signal: 9 } })
  return list
}

/** 指标列表 → 旧字段：只写旧代码允许的均线周期，其他周期在旧字段里丢弃 */
export function legacyFieldsOf(list: readonly IndicatorInstance[]): Pick<ChartSettings, 'ma' | 'macd' | 'volume'> {
  const smaInst = list.find(i => i.key === 'sma')
  const periods = smaInst && Array.isArray(smaInst.params.periods) ? smaInst.params.periods : []
  const ma = periods.filter(isMaPeriod).sort((a, b) => a - b)
  return { ma, macd: list.some(i => i.key === 'macd'), volume: list.some(i => i.key === 'vol') }
}

export const DEFAULT_CHART_SETTINGS: ChartSettings = {
  version: 2,
  indicators: indicatorsFromLegacy(LEGACY_DEFAULT_MA, true, true),
  ma: [...LEGACY_DEFAULT_MA],
  volumeProfile: true,
  macd: true,
  volume: true,
  commonSignals: false,
  newsMarkers: true,
}

function defaults(): ChartSettings {
  return {
    ...DEFAULT_CHART_SETTINGS,
    indicators: indicatorsFromLegacy(LEGACY_DEFAULT_MA, true, true),
    ma: [...LEGACY_DEFAULT_MA],
    volumeProfile: defaultVolumeProfileOn(),
  }
}

function isMaPeriod(n: unknown): n is MaPeriod {
  return typeof n === 'number' && (MA_OPTIONS as readonly number[]).includes(n)
}

/** 指标列表变了：同步旧字段 */
export function withIndicators(s: ChartSettings, indicators: IndicatorInstance[]): ChartSettings {
  return { ...s, indicators, ...legacyFieldsOf(indicators) }
}

export function normalizeSettings(raw: unknown): ChartSettings {
  if (!raw || typeof raw !== 'object') return defaults()
  const o = raw as Record<string, unknown>
  const bool = (k: string, d: boolean): boolean => (typeof o[k] === 'boolean' ? o[k] as boolean : d)
  let indicators: IndicatorInstance[]
  if (o.version === 2 && Array.isArray(o.indicators)) {
    indicators = normalizeInstances(o.indicators).instances
  } else {
    // 旧版：ma 只认允许的周期；空列表或缺失按旧代码当成默认 5/10/20/60（用户眼下看到的就是这 4 条）
    const ma = Array.isArray(o.ma) ? o.ma.filter(isMaPeriod) : [...LEGACY_DEFAULT_MA]
    const periods = ma.length ? [...new Set(ma)].sort((a, b) => a - b) : [...LEGACY_DEFAULT_MA]
    indicators = indicatorsFromLegacy(periods, bool('volume', true), bool('macd', true))
  }
  return {
    version: 2,
    indicators,
    ...legacyFieldsOf(indicators),
    volumeProfile: typeof o.volumeProfile === 'boolean' ? o.volumeProfile : defaultVolumeProfileOn(),
    commonSignals: bool('commonSignals', DEFAULT_CHART_SETTINGS.commonSignals),
    newsMarkers: bool('newsMarkers', DEFAULT_CHART_SETTINGS.newsMarkers),
  }
}

export function loadChartSettings(): ChartSettings {
  try {
    const raw = localStorage.getItem(CHART_SETTINGS_KEY)
    if (!raw) return defaults()
    return normalizeSettings(JSON.parse(raw))
  } catch {
    return defaults()
  }
}

/** 写入时带上每个实例的 placement，旧字段按指标列表同步 */
export function serializeSettings(settings: ChartSettings): Record<string, unknown> {
  const indicators: StoredIndicator[] = settings.indicators.map(i => ({ ...i, placement: placementOf(i.key) }))
  return { ...settings, version: 2, indicators, ...legacyFieldsOf(settings.indicators) }
}

export function saveChartSettings(settings: ChartSettings): void {
  try {
    localStorage.setItem(CHART_SETTINGS_KEY, JSON.stringify(serializeSettings(settings)))
  } catch {
    /* quota / private mode */
  }
}
