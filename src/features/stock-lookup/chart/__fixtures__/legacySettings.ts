// 冻结副本：CHT-2 之前的 settings.ts（基线 cdad10878），只用于单测模拟「回滚到旧代码后读取 v2 设置」。页面代码不得引用。
import { MA_OPTIONS, type MaPeriod } from '../indicators'

export const CHART_SETTINGS_KEY = 'stock-lookup.chart.settings'

export interface ChartSettings {
  /** 启用的均线周期 */
  ma: MaPeriod[]
  /** 价位成交量（未保存过偏好时：桌面开、手机关，见 defaultVolumeProfileOn） */
  volumeProfile: boolean
  /** MACD 副图 */
  macd: boolean
  /** 成交量副图 */
  volume: boolean
  /** 常见指标（金叉死叉 + 成交量突增），默认关 */
  commonSignals: boolean
  /** 新闻打点（工具栏另有即时开关；此字段作为默认） */
  newsMarkers: boolean
}

/** 与 chart-workbench.css 的手机断点一致 */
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

export const DEFAULT_CHART_SETTINGS: ChartSettings = {
  ma: [5, 10, 20, 60],
  volumeProfile: true,
  macd: true,
  volume: true,
  commonSignals: false,
  newsMarkers: true,
}

function defaults(): ChartSettings {
  return { ...DEFAULT_CHART_SETTINGS, ma: [...DEFAULT_CHART_SETTINGS.ma], volumeProfile: defaultVolumeProfileOn() }
}

function isMaPeriod(n: unknown): n is MaPeriod {
  return typeof n === 'number' && (MA_OPTIONS as readonly number[]).includes(n)
}

export function normalizeSettings(raw: unknown): ChartSettings {
  if (!raw || typeof raw !== 'object') return defaults()
  const o = raw as Record<string, unknown>
  const ma = Array.isArray(o.ma) ? o.ma.filter(isMaPeriod) : [...DEFAULT_CHART_SETTINGS.ma]
  return {
    ma: ma.length ? [...new Set(ma)].sort((a, b) => a - b) as MaPeriod[] : [...DEFAULT_CHART_SETTINGS.ma],
    volumeProfile: typeof o.volumeProfile === 'boolean' ? o.volumeProfile : defaultVolumeProfileOn(),
    macd: typeof o.macd === 'boolean' ? o.macd : DEFAULT_CHART_SETTINGS.macd,
    volume: typeof o.volume === 'boolean' ? o.volume : DEFAULT_CHART_SETTINGS.volume,
    commonSignals: typeof o.commonSignals === 'boolean' ? o.commonSignals : DEFAULT_CHART_SETTINGS.commonSignals,
    newsMarkers: typeof o.newsMarkers === 'boolean' ? o.newsMarkers : DEFAULT_CHART_SETTINGS.newsMarkers,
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

export function saveChartSettings(settings: ChartSettings): void {
  try {
    localStorage.setItem(CHART_SETTINGS_KEY, JSON.stringify(settings))
  } catch {
    /* quota / private mode */
  }
}
