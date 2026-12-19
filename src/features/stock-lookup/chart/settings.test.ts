// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { countInstances, parseInd, serializeInd } from '../../chart-kernel'
import { normalizeSettings as legacyNormalize } from './__fixtures__/legacySettings'
import {
  CHART_SETTINGS_KEY, DEFAULT_CHART_SETTINGS, defaultVolumeProfileOn, loadChartSettings, normalizeSettings, saveChartSettings,
  serializeSettings, withIndicators,
} from './settings'

const OLD_DEFAULT = { ma: [5, 10, 20, 60], macd: true, volume: true, volumeProfile: true, commonSignals: false, newsMarkers: true }
const smaPeriods = (s: ReturnType<typeof normalizeSettings>) => s.indicators.find(i => i.key === 'sma')?.params.periods
/** 模拟回滚：把 v2 写入的 JSON 交给旧代码的 normalizeSettings */
const rollback = (s: ReturnType<typeof normalizeSettings>) => legacyNormalize(JSON.parse(JSON.stringify(serializeSettings(s))))

describe('chart settings', () => {
  it('normalize 容错', () => {
    expect(normalizeSettings(null).ma).toEqual(DEFAULT_CHART_SETTINGS.ma)
    expect(normalizeSettings({ ma: [5, 999], volumeProfile: true }).ma).toEqual([5])
    expect(normalizeSettings({ ma: [20, 5, 20] }).ma).toEqual([5, 20])
  })

  it('读写 localStorage，异常时静默', () => {
    localStorage.removeItem(CHART_SETTINGS_KEY)
    saveChartSettings(withIndicators({ ...DEFAULT_CHART_SETTINGS, volumeProfile: true }, [{ key: 'sma', params: { periods: [10, 20] } }]))
    expect(loadChartSettings().volumeProfile).toBe(true)
    expect(loadChartSettings().ma).toEqual([10, 20])

    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota')
    })
    expect(() => saveChartSettings(DEFAULT_CHART_SETTINGS)).not.toThrow()
    spy.mockRestore()

    const getSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => '{')
    expect(loadChartSettings().macd).toBe(DEFAULT_CHART_SETTINGS.macd)
    getSpy.mockRestore()
  })

  it('价位成交量默认值：桌面开、手机关；已保存偏好优先', () => {
    localStorage.removeItem(CHART_SETTINGS_KEY)
    expect(defaultVolumeProfileOn()).toBe(true) // 无 matchMedia 按桌面
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('640px') }))
    try {
      expect(defaultVolumeProfileOn()).toBe(false)
      expect(loadChartSettings().volumeProfile).toBe(false)
      expect(normalizeSettings({ macd: false }).volumeProfile).toBe(false)
      saveChartSettings({ ...DEFAULT_CHART_SETTINGS, volumeProfile: true })
      expect(loadChartSettings().volumeProfile).toBe(true)
    } finally {
      vi.unstubAllGlobals()
      localStorage.removeItem(CHART_SETTINGS_KEY)
    }
  })
})

describe('v1 → v2 迁移（design 第 4.2 节兼容用例）', () => {
  it('旧默认：1 个 SMA 组实例 {5,10,20,60}（主图 4 条线）+ VOL（副图 1）+ MACD(12,26,9)（副图 2）；其余布尔字段原样', () => {
    const s = normalizeSettings(OLD_DEFAULT)
    expect(s.version).toBe(2)
    expect(s.indicators).toEqual([
      { key: 'sma', params: { periods: [5, 10, 20, 60] } },
      { key: 'vol', params: {} },
      { key: 'macd', params: { fast: 12, slow: 26, signal: 9 } },
    ])
    expect(countInstances(s.indicators)).toEqual({ overlay: 1, pane: 2 })
    expect(s).toMatchObject({ volumeProfile: true, commonSignals: false, newsMarkers: true })
  })

  it('{ma:[], macd:false, volume:false}：旧代码把空 ma 当默认 4 条，迁移后保持 4 条 SMA、无副图', () => {
    const s = normalizeSettings({ ma: [], macd: false, volume: false })
    expect(s.indicators).toEqual([{ key: 'sma', params: { periods: [5, 10, 20, 60] } }])
    expect(legacyNormalize({ ma: [], macd: false, volume: false }).ma).toEqual(smaPeriods(s))
  })

  it('{ma:[7,20]}：7 不在允许列表，只留 SMA 20；其他字段取默认', () => {
    const s = normalizeSettings({ ma: [7, 20] })
    expect(smaPeriods(s)).toEqual([20])
    expect(s.indicators.map(i => i.key)).toEqual(['sma', 'vol', 'macd'])
  })

  it('不是对象、键缺失：全部取默认；价位成交量按设备', () => {
    for (const raw of [null, 'x', 42, undefined]) {
      const s = normalizeSettings(raw)
      expect(smaPeriods(s)).toEqual([5, 10, 20, 60])
      expect(s.indicators.map(i => i.key)).toEqual(['sma', 'vol', 'macd'])
      expect(s.volumeProfile).toBe(true)
    }
    const getSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => '{not json')
    try {
      expect(smaPeriods(loadChartSettings())).toEqual([5, 10, 20, 60])
    } finally {
      getSpy.mockRestore()
    }
  })

  it('已是 v2：丢弃未知指标键；副图按列表顺序保留前 3 个', () => {
    const s = normalizeSettings({
      version: 2,
      indicators: [
        { key: 'sma', params: { periods: [5] } }, { key: 'zzz', params: {} },
        { key: 'rsi', params: { n: 6 } }, { key: 'vol', params: {} }, { key: 'macd', params: {} }, { key: 'kdj', params: {} },
      ],
    })
    expect(s.indicators.map(i => i.key)).toEqual(['sma', 'rsi', 'vol', 'macd'])
  })
})

describe('回滚与网址往返：三处可见均线一致', () => {
  it('旧默认迁移后 4 条线；写成网址再打开仍是 4 条；回滚给旧代码读仍是 4 条', () => {
    const s = normalizeSettings(OLD_DEFAULT)
    expect(smaPeriods(s)).toEqual([5, 10, 20, 60])
    const url = serializeInd(s.indicators)
    expect(url).toBe('ma:5,10,20,60~vol~macd')
    expect(parseInd(url).instances.find(i => i.key === 'sma')?.params.periods).toEqual([5, 10, 20, 60])
    const old = rollback(s)
    expect(old.ma).toEqual([5, 10, 20, 60])
    expect(old).toMatchObject({ macd: true, volume: true })
  })

  it('v2 写入后被旧代码读取：只读旧字段，显示均线、MACD、成交量，新增指标不显示、不报错', () => {
    const s = withIndicators(DEFAULT_CHART_SETTINGS, [
      { key: 'sma', params: { periods: [5, 20] } }, { key: 'boll', params: { n: 20, k: 2 } },
      { key: 'rsi', params: { n: 6 } }, { key: 'macd', params: { fast: 12, slow: 26, signal: 9 } },
    ])
    const old = rollback(s)
    expect(old).toEqual(expect.objectContaining({ ma: [5, 20], macd: true, volume: false }))
    expect(Object.keys(old).sort()).toEqual(['commonSignals', 'ma', 'macd', 'newsMarkers', 'volume', 'volumeProfile'])
  })

  it('SMA 组改成 6 个周期：旧字段 ma 只写允许的 5/10/20/60/120/250，回滚后可见线是新代码的子集', () => {
    const s = withIndicators(DEFAULT_CHART_SETTINGS, [{ key: 'sma', params: { periods: [5, 7, 20, 30, 60, 250] } }])
    expect(s.ma).toEqual([5, 20, 60, 250])
    const old = rollback(s)
    expect(old.ma).toEqual([5, 20, 60, 250])
    for (const p of old.ma) expect(smaPeriods(s)).toContain(p)
  })

  it('v2 JSON 存的是 version、indicators（含 placement）与同步后的旧字段', () => {
    const json = serializeSettings(normalizeSettings(OLD_DEFAULT))
    expect(json.version).toBe(2)
    expect(json.indicators).toEqual([
      { key: 'sma', params: { periods: [5, 10, 20, 60] }, placement: 'overlay' },
      { key: 'vol', params: {}, placement: 'pane' },
      { key: 'macd', params: { fast: 12, slow: 26, signal: 9 }, placement: 'pane' },
    ])
    expect(json).toMatchObject({ ma: [5, 10, 20, 60], macd: true, volume: true })
    // 读回来时 placement 由注册表决定，不信任存储值
    expect(normalizeSettings(json).indicators).toEqual(normalizeSettings(OLD_DEFAULT).indicators)
  })
})
