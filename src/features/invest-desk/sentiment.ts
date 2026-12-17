import { isCalendarDate } from '../../utils/datasetEnvelope'
import type { Datasets, Market, Metric, Point } from './types'

const MAX_POINTS = 120

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

function asFile(data: Datasets, key: string): Record<string, unknown> | null {
  const v = data[key]
  return isRecord(v) ? v : null
}

function seriesOf(file: Record<string, unknown> | null, key: string): Record<string, unknown> | null {
  if (!file || !isRecord(file.series)) return null
  const s = file.series[key]
  return isRecord(s) ? s : null
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined
}

function mapFreq(raw: unknown, fallback: Metric['frequency']): Metric['frequency'] {
  if (typeof raw !== 'string') return fallback
  if (raw.includes('日') || /^daily$/i.test(raw)) return '日'
  if (raw.includes('周') || /^weekly$/i.test(raw)) return '周'
  if (raw.includes('月') || /^monthly$/i.test(raw)) return '月'
  if (raw.includes('季') || /^quarterly$/i.test(raw)) return '季'
  return fallback
}

/** 外壳身份：calendar / status / asOf。asOf 晚于观测日视为未来包，整包丢弃。 */
function envelopeOk(
  file: Record<string, unknown> | null,
  day: string,
  calendar: 'us' | 'cn' | 'hk' | 'days',
): file is Record<string, unknown> {
  if (!file) return false
  if (file.calendar !== calendar) return false
  if (file.status !== 'complete' && file.status !== 'partial') return false
  const asOf = str(file.asOf)
  if (asOf && (!isCalendarDate(asOf) || asOf > day)) return false
  return true
}

type Bound = { min?: number; max?: number; exclusiveMin?: boolean }

/** 严格收集 [date,value]：非法日/非有限/越界丢弃；缺失不补 0；同日留最后；截到 day；升序最多 120。 */
function collectPoints(raw: unknown, day: string, bound: Bound = {}): Point[] {
  if (!Array.isArray(raw)) return []
  const byDate = new Map<string, number>()
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 2) continue
    const d = row[0]
    if (typeof d !== 'string' || !isCalendarDate(d) || d > day) continue
    const v = row[1]
    if (typeof v !== 'number' || !Number.isFinite(v)) continue
    if (bound.min !== undefined) {
      if (bound.exclusiveMin ? !(v > bound.min) : v < bound.min) continue
    }
    if (bound.max !== undefined && v > bound.max) continue
    byDate.set(d, v)
  }
  return [...byDate.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(-MAX_POINTS)
    .map(([d, v]) => [d, v] as Point)
}

function sourceUrl(series: Record<string, unknown> | null): { source: string; url?: string } {
  const raw = str(series?.source)
  if (!raw) return { source: '未标注来源' }
  if (/^https?:\/\//i.test(raw)) {
    let host = ''
    try { host = new URL(raw).hostname.replace(/^www\./, '') } catch { /* keep empty */ }
    const name =
      /cnn\.com/i.test(host) ? 'CNN'
      : /cboe\.com/i.test(host) ? 'Cboe'
      : /aaii\.com/i.test(host) ? 'AAII'
      : /eastmoney/i.test(host) || /quote\.eastmoney/i.test(raw) ? '东方财富'
      : /cffex/i.test(host) ? '中金所'
      : host || '来源链接'
    return { source: name, url: raw }
  }
  return { source: raw.length > 40 ? raw.slice(0, 40) : raw }
}

function metricOf(
  series: Record<string, unknown> | null,
  opts: {
    label: string
    note: string
    unitFallback: string
    freqFallback: Metric['frequency']
    points: Point[]
    sourceOverride?: string
  },
): Metric | null {
  if (!opts.points.length) return null
  const unit = str(series?.unit) || opts.unitFallback
  const { source, url } = sourceUrl(series)
  const m: Metric = {
    label: opts.label,
    unit,
    points: opts.points,
    source: opts.sourceOverride ?? source,
    frequency: mapFreq(series?.frequency, opts.freqFallback),
    note: opts.note,
  }
  if (url) m.url = url
  const released = str(series?.releasedAt)
  if (released && isCalendarDate(released)) {
    if (released > opts.points.at(-1)![0]) return null
    m.releasedAt = released
  }
  return m
}

/** 两序列同日相减；任一侧缺失则跳过该日，不把缺失当 0。 */
function pairedDiff(
  left: Point[],
  right: Point[],
  day: string,
  bound: Bound = {},
): Point[] {
  const rightMap = new Map(right)
  const out: Point[] = []
  for (const [d, a] of left) {
    if (d > day) continue
    const b = rightMap.get(d)
    if (b === undefined) continue
    const v = a - b
    if (!Number.isFinite(v)) continue
    if (bound.min !== undefined && v < bound.min) continue
    if (bound.max !== undefined && v > bound.max) continue
    out.push([d, v])
  }
  return out.slice(-MAX_POINTS)
}

const US_MARKET_NOTE =
  '覆盖美国全市场。高低只描述样本位置，不能据此判断单只股票的情绪。'

function usSentiment(data: Datasets, day: string): Metric[] {
  const file = asFile(data, 'us-market-data')
  if (!envelopeOk(file, day, 'us')) return []

  const fear = seriesOf(file, 'fearGreed')
  const vix = seriesOf(file, 'vixDaily')
  const bull = seriesOf(file, 'retailBull')
  const bear = seriesOf(file, 'retailBear')

  const fearPts = collectPoints(fear?.history, day, { min: 0, max: 100 })
  const vixPts = collectPoints(vix?.history, day, { min: 0, exclusiveMin: true, max: 150 })
  const bullPts = collectPoints(bull?.history, day, { min: 0, max: 100 })
  const bearPts = collectPoints(bear?.history, day, { min: 0, max: 100 })
  const spreadPts = pairedDiff(bullPts, bearPts, day, { min: -100, max: 100 })

  const metrics: Metric[] = []
  const fg = metricOf(fear, {
    label: 'CNN 恐惧与贪婪指数',
    unitFallback: '分',
    freqFallback: '日',
    points: fearPts,
    note: 'CNN 用 7 项市场指标合成的 0–100 分。分高偏贪婪、分低偏恐惧，只反映合成读数，' + US_MARKET_NOTE,
  })
  if (fg) metrics.push(fg)

  const vx = metricOf(vix, {
    label: 'VIX（Cboe）',
    unitFallback: '点',
    freqFallback: '日',
    points: vixPts,
    note: '标普 500 期权隐含波动率指数日收盘。读数抬升通常对应更贵的保险，不等于方向判断。' + US_MARKET_NOTE,
  })
  if (vx) metrics.push(vx)

  if (spreadPts.length) {
    const url = sourceUrl(bull).url ?? sourceUrl(bear).url
    const sp: Metric = {
      label: 'AAII 散户多空差',
      unit: '百分点',
      points: spreadPts,
      source: 'AAII',
      frequency: mapFreq(bull?.frequency, '周'),
      note: '同周「看多占比 − 看空占比」。任一侧缺失的周不记。会员调查样本窄，' + US_MARKET_NOTE,
    }
    if (url) sp.url = url
    metrics.push(sp)
  }

  return metrics.slice(0, 3)
}

function cnSentiment(data: Datasets, day: string): Metric[] {
  const file = asFile(data, 'cn-market-data')
  if (!envelopeOk(file, day, 'cn')) return []

  const up = seriesOf(file, 'cnLimitUp')
  const down = seriesOf(file, 'cnLimitDown')
  const seal = seriesOf(file, 'cnSealRate')
  const pcr = seriesOf(file, 'cnOptionPcr')

  const upPts = collectPoints(up?.history, day, { min: 0 })
  const downPts = collectPoints(down?.history, day, { min: 0 })
  const diffPts = pairedDiff(upPts, downPts, day)
  const sealPts = collectPoints(seal?.history, day, { min: 0, max: 100 })
  const pcrPts = collectPoints(pcr?.history, day, { min: 0, exclusiveMin: true, max: 20 })

  const metrics: Metric[] = []
  if (diffPts.length) {
    const url = sourceUrl(up).url
    const diff: Metric = {
      label: '涨跌停家数差',
      unit: '家',
      points: diffPts,
      source: '东方财富',
      frequency: mapFreq(up?.frequency, '日'),
      note: '同日涨停家数 − 跌停家数。任一侧缺失不记。东财样本覆盖近一个月，只反映涨跌停结构。',
    }
    if (url) diff.url = url
    metrics.push(diff)
  }

  const sealM = metricOf(seal, {
    label: '封板率',
    unitFallback: '%',
    freqFallback: '日',
    points: sealPts,
    note: '涨停家数 ÷（涨停 + 炸板）×100。分母为 0 的日期源端不记。封板高只说明涨停更稳，不构成追涨阈值。',
  })
  if (sealM) metrics.push(sealM)

  const pcrM = metricOf(pcr, {
    label: '股指期权成交量 PCR',
    unitFallback: '倍',
    freqFallback: '日',
    points: pcrPts,
    note: '中金所 IO+MO+HO 看跌成交量 ÷ 看涨成交量。偏高常被读作避险偏多，但与期指结构、到期日有关，不作情绪阈值。',
  })
  if (pcrM) metrics.push(pcrM)

  return metrics.slice(0, 3)
}

/** 恒指近 20 个交易日对数收益年化波动（%）。不足窗口不产出。 */
function hsiRealizedVol(data: Datasets, day: string): Metric | null {
  const file = asFile(data, 'index-history')
  if (!file) return null
  const indexes = isRecord(file.indexes) ? file.indexes : null
  const hsi = indexes && isRecord(indexes.hsi) ? indexes.hsi : null
  if (!hsi) return null
  const closes = collectPoints(hsi.daily, day, { min: 0, exclusiveMin: true })
  if (closes.length < 21) return null

  const points: Point[] = []
  for (let i = 20; i < closes.length; i++) {
    const rets: number[] = []
    let ok = true
    for (let j = i - 19; j <= i; j++) {
      const prev = closes[j - 1]![1]
      const cur = closes[j]![1]
      if (!(prev > 0 && cur > 0)) { ok = false; break }
      rets.push(Math.log(cur / prev))
    }
    if (!ok || rets.length !== 20) continue
    const mean = rets.reduce((s, x) => s + x, 0) / rets.length
    const varSum = rets.reduce((s, x) => s + (x - mean) ** 2, 0) / (rets.length - 1)
    const vol = Math.sqrt(varSum) * Math.sqrt(252) * 100
    if (!Number.isFinite(vol) || vol <= 0 || vol > 200) continue
    points.push([closes[i]![0], vol])
  }
  const trimmed = points.slice(-MAX_POINTS)
  if (!trimmed.length) return null
  return {
    label: '恒指近20日年化波动',
    unit: '%',
    points: trimmed,
    source: '指数历史 · 恒指日线',
    frequency: '日',
    note: '用恒指日收盘对数收益算近 20 个交易日样本标准差并年化。仅用已实现波动作为风险偏好的代理。',
  }
}

function hsiDrawdown(data: Datasets, day: string): Metric | null {
  const macro = asFile(data, 'macro-hk')
  // macro-hk 外壳 calendar 为 days（跨市混合日历），不是 hk；按 days 校验身份。
  if (!envelopeOk(macro, day, 'days')) return null
  const dd = seriesOf(macro, 'hsiDd')
  const byDate = new Map(collectPoints(dd?.history, day, { min: 0, max: 100 }))
  const latest = isRecord(dd?.latest) ? dd.latest : null
  const ld = latest ? str(latest.date) : undefined
  const lv = latest && typeof latest.value === 'number' && Number.isFinite(latest.value) ? latest.value : null
  if (ld && isCalendarDate(ld) && ld <= day && lv !== null && lv >= 0 && lv <= 100) {
    byDate.set(ld, lv)
  }
  const points = [...byDate.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(-MAX_POINTS)
    .map(([d, v]) => [d, v] as Point)
  return metricOf(dd, {
    label: '恒指十年高点回撤',
    unitFallback: '%',
    freqFallback: '周',
    points,
    sourceOverride: '雅虎财经',
    note: '距近十年周收盘最高点的回撤。回撤加深说明价格距高点更远，仅作为风险偏好的代理。',
  })
}

function hkSentiment(data: Datasets, day: string): Metric[] {
  const metrics: Metric[] = []
  const ddM = hsiDrawdown(data, day)
  if (ddM) metrics.push(ddM)
  const vol = hsiRealizedVol(data, day)
  if (vol) metrics.push(vol)
  return metrics.slice(0, 3)
}

/**
 * 市场情绪/风险偏好代理读数。纯函数，只读 model.ts inputs 已加载的公共 JSON。
 * us/qqq 共用美国全市场序列；cn 用 A 股涨跌停与期权 PCR；hk 仅在有可验证回撤/波动时代理，否则空。
 */
export function sentiment(market: Market, data: Datasets, day: string): Metric[] {
  if (!isCalendarDate(day)) return []
  if (market === 'us' || market === 'qqq') return usSentiment(data, day)
  if (market === 'cn') return cnSentiment(data, day)
  if (market === 'hk') return hkSentiment(data, day)
  return []
}
