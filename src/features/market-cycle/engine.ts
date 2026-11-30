export const RULE_VERSION = 'cycle-observation-v1.3-us-indexes'
export const MARKETS = [{ id: 'csi300', label: 'A股 · 沪深300' }, { id: 'hsi', label: '港股 · 恒生指数' }, { id: 'hstech', label: '港股 · 恒生科技' }, { id: 'spx', label: '美股 · 标普500' }, { id: 'ndx', label: '美股 · 纳指100' }] as const
export type Market = typeof MARKETS[number]['id']
export const isUs = (market: Market): boolean => market === 'spx' || market === 'ndx'
export type Signal = 'bottom' | 'positive' | 'risk' | 'neutral' | 'missing'
export type ManualDimension = 'valuation' | 'funding' | 'breadth'
export interface Bar { date: string; close: number; volume: number }
export interface TechnicalPoint extends Bar { rsi: number | null; dif: number | null; dea: number | null; histogram: number | null; mid: number | null; upper: number | null; lower: number | null; bandwidth: number | null }
export interface Observation { date: string; source: string; values: Record<string, number> }
export interface Evidence { id: string; name: string; signal: Signal; detail: string; headline?: string; gauges?: Gauge[]; values?: Record<string, number>; methodDetail?: string; pendingReason?: string; date?: string; source?: string; available: boolean }
export interface PriceData { week: Bar[]; month: Bar[]; source: string; fetchedAt: string }
export interface CycleSnapshot { schemaVersion: 1; generatedAt: string; markets: Partial<Record<Market, PriceData>>; warnings: string[] }
export interface ContextSeries { latest: { date: string; value: number }; history: [string, number][]; long?: [string, number][]; source?: string }
export interface MacroContext { series: Record<string, ContextSeries> }
export const SIGNAL_LABEL: Record<Signal, string> = { bottom: '偏低估', positive: '偏多', risk: '偏空 / 风险', neutral: '中性', missing: '数据不足' }

/** One coloured band on a gauge. Bands are contiguous and their edges are the rule thresholds. */
export interface GaugeZone { to: number; tone: Exclude<Signal, 'missing'>; label: string }
export interface Gauge {
  label: string; value: number; prior?: number; priorLabel?: string; min: number; max: number
  unit: string; digits: number; zones: (GaugeZone & { from: number })[]; hint: string
}
interface Spec { label: string; value: number; prior?: number; priorLabel?: string; min: number; zones: GaugeZone[]; unit?: string; digits?: number; hint?: string; note?: string }

const fmt = (n: number, digits: number) => Number(n.toFixed(digits)).toString()

/** Builds a gauge whose hint says, in plain words, which band the value sits in and how far the nearest other band is. */
export function gauge({ label, value, prior, priorLabel, min, zones, unit = '', digits = 1, hint, note }: Spec): Gauge {
  const bands = zones.map((z, i) => ({ ...z, from: i === 0 ? min : zones[i - 1].to }))
  const max = bands.at(-1)!.to
  const index = Math.max(0, bands.findIndex((z, i) => value < z.to || i === bands.length - 1))
  const here = bands[index]
  const options = [
    index > 0 && value > min ? { d: value - here.from, dir: '下降', to: bands[index - 1] } : null,
    index < bands.length - 1 ? { d: here.to - value, dir: '上升', to: bands[index + 1] } : null,
  ].filter((o): o is NonNullable<typeof o> => !!o && o.to.label !== here.label)
  const nearest = options.sort((a, b) => a.d - b.d)[0]
  const auto = `当前位于「${here.label}」区${nearest ? `，再${nearest.dir}${fmt(Math.max(nearest.d, 10 ** -digits), digits)}${unit}进入「${nearest.to.label}」区` : ''}。`
  return { label, value, prior, priorLabel, min, max, unit, digits, zones: bands, hint: (hint ?? auto) + (note ? ` ${note}` : '') }
}

// ---- per-dimension gauges; edges mirror DIMENSION_RULES exactly ----
export const valuationGauges = (csi: boolean, x: number, us = false): Gauge[] => [csi
  ? gauge({ label: 'ERP 标准分（越高 = 股票相对国债越便宜）', value: x, min: -3, digits: 2, zones: [{ to: -1, tone: 'risk', label: '偏贵' }, { to: 1.5, tone: 'neutral', label: '中间' }, { to: 3, tone: 'bottom', label: '低估' }] })
  : gauge({ label: `${us ? 'Forward PE' : 'PE'} 在近5年的分位（越低 = 越便宜）`, value: x, min: 0, unit: '个百分点', zones: [{ to: 10, tone: 'bottom', label: '低估' }, { to: 90, tone: 'neutral', label: '中间' }, { to: 100, tone: 'risk', label: '偏贵' }] })]

const turnoverGauge = (ratio: number, note?: string, label = '本周成交额 ÷ 过去52周日均（倍）') => gauge({ label, value: ratio, min: 0, unit: '倍', digits: 2, note,
  zones: [{ to: 0.5, tone: 'bottom', label: '极度缩量' }, { to: 1.5, tone: 'neutral', label: '正常' }, { to: 2.5, tone: 'positive', label: '明显放量' }] })
export const fundingGauges = (csi: boolean, ratio: number, other: number): Gauge[] => csi
  ? [turnoverGauge(ratio), gauge({ label: '融资买入占成交额（杠杆热度）', value: other, min: 0, unit: '个百分点', digits: 2, note: '“底部”需缩量且融资<6%同时满足；“偏多”需放量且融资<10%。',
      zones: [{ to: 6, tone: 'bottom', label: '低杠杆' }, { to: 10, tone: 'neutral', label: '正常' }, { to: 15, tone: 'risk', label: '过热' }] })]
  : [turnoverGauge(ratio, `放量时看南向方向：南向近20日${other >= 0 ? '净买入' : '净卖出'}${Math.abs(other).toLocaleString()}亿元，${other >= 0 ? '放量会判偏多' : '放量会判风险'}。`)]

/** US funding: index volume vs its 52-week norm, plus FINRA customer cash ÷ margin debt as a historical percentile (low = heavy leverage). */
export const usFundingGauges = (ratio: number, cashPct: number): Gauge[] => [
  turnoverGauge(ratio, '放量只在当周收涨时算偏多；美股放量常伴随恐慌下跌。', '完整周成交量 ÷ 此前52周平均（倍）'),
  gauge({ label: '客户现金 ÷ 保证金债务的历史分位（越低 = 杠杆越重）', value: cashPct, min: 0, unit: '个百分点', digits: 1, note: '分位 ≤10 判风险，≥90 判杠杆出清（偏低估）。',
    zones: [{ to: 10, tone: 'risk', label: '杠杆过重' }, { to: 90, tone: 'neutral', label: '正常' }, { to: 100, tone: 'bottom', label: '杠杆出清' }] }),
]

export const breadthGauges = (now: number, prior: number): Gauge[] => [gauge({ label: '站上200日均线的成分股占比', value: now, prior, priorLabel: '4周前', min: 0, unit: '个百分点',
  note: now >= 40 ? prior < 40 ? '4周前在40%以下、现在上穿，判偏多。' : '已在40%以上较久，不再算新的转强。' : '从40%以下向上穿越40%才算转强。',
  zones: [{ to: 10, tone: 'bottom', label: '极度低迷' }, { to: 40, tone: 'neutral', label: '偏弱' }, { to: 100, tone: 'positive', label: '偏强' }] })]

export const technicalGauges = (distance: number, rsi: number, histogram: number, brokenTwice: boolean): Gauge[] => [
  gauge({ label: '周收盘距20周均线', value: Math.max(-15, Math.min(15, distance)), min: -15, unit: '%', digits: 1,
    hint: distance < 0 ? `收在20周线下方${fmt(-distance, 1)}%。${brokenTwice ? '已连续两周在线下，触发“风险”。' : '若下周仍在线下，将触发“风险”。'}` : `收在20周线上方${fmt(distance, 1)}%，趋势未破。`,
    zones: [{ to: 0, tone: 'risk', label: '线下' }, { to: 15, tone: 'positive', label: '线上' }] }),
  gauge({ label: '月 RSI（动能，50为强弱分界）', value: rsi, min: 0, digits: 1, note: `偏多还需月MACD柱>0（当前${fmt(histogram, 2)}）且周收盘在20周线上。`,
    zones: [{ to: 35, tone: 'bottom', label: '超卖' }, { to: 50, tone: 'neutral', label: '偏弱' }, { to: 100, tone: 'positive', label: '强势' }] }),
]

export const macroGauges = (values: number[], label = 'M1−M2 近3个月：改善(+1) / 恶化(−1) 合计', improveWhenFalling = false): Gauge[] => {
  const steps = values.slice(1).map((v, i) => Math.sign(v - values[i]) * (improveWhenFalling ? -1 : 1))
  const net = steps.reduce((s, n) => s + n, 0)
  return [gauge({ label, value: net, min: -3.5, digits: 0,
    hint: `近3次变化：${steps.map(s => s > 0 ? '改善' : s < 0 ? '恶化' : '持平').join('、')}。需3次全部改善才判偏多，全部恶化才判风险。`,
    zones: [{ to: -2.5, tone: 'risk', label: '连续恶化' }, { to: 2.5, tone: 'neutral', label: '方向不一' }, { to: 3.5, tone: 'positive', label: '连续改善' }] })]
}

export const overseasGauges = (vix: number, change: number): Gauge[] => [
  gauge({ label: 'VIX 恐慌指数', value: Math.min(45, vix), min: 10, digits: 1, note: '“偏多”还需美债利率下行≥0.25个百分点。',
    zones: [{ to: 25, tone: 'positive', label: '平稳' }, { to: 30, tone: 'neutral', label: '紧张' }, { to: 45, tone: 'risk', label: '恐慌' }] }),
  gauge({ label: '美债10年利率近4期变化', value: Math.max(-1, Math.min(1, change)), min: -1, unit: '个百分点', digits: 2,
    zones: [{ to: -0.25, tone: 'positive', label: '明显下行' }, { to: 0.5, tone: 'neutral', label: '平稳' }, { to: 1, tone: 'risk', label: '快速上行' }] }),
]

/** Gauges for the three collectable dimensions, from the same value keys as manual entry. */
export function dimensionGauges(id: string, market: Market, v: Record<string, number> | undefined): Gauge[] | undefined {
  const ok = (...keys: string[]) => !!v && keys.every(k => Number.isFinite(v[k]))
  if (id === 'valuation') return market === 'csi300' ? ok('erpZ') ? valuationGauges(true, v!.erpZ) : undefined : ok('pePercentile') ? valuationGauges(false, v!.pePercentile, isUs(market)) : undefined
  if (id === 'funding' && isUs(market)) return ok('volumeRatio', 'cashPercentile') ? usFundingGauges(v!.volumeRatio, v!.cashPercentile) : undefined
  if (id === 'funding') return market === 'csi300' ? ok('volumeRatio', 'financing') ? fundingGauges(true, v!.volumeRatio, v!.financing) : undefined : ok('volumeRatio', 'south') ? fundingGauges(false, v!.volumeRatio, v!.south) : undefined
  if (id === 'breadth') return ok('breadth', 'priorBreadth') ? breadthGauges(v!.breadth, v!.priorBreadth) : undefined
  return undefined
}
const DAY = 86400000
export const validDate = (d: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d
export const safeUrl = (s: string): boolean => { try { return ['https:', 'http:'].includes(new URL(s).protocol) } catch { return false } }
const monthEnd = (d: string) => new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 0)).toISOString().slice(0, 10)
const weekEnd = (d: string) => { const t = new Date(`${d}T00:00:00Z`); return new Date(t.getTime() + ((6 - t.getUTCDay() + 7) % 7) * DAY).toISOString().slice(0, 10) }
const fresh = (d: string | undefined, asOf: string, days: number) => !!d && validDate(d) && d <= asOf && (Date.parse(asOf) - Date.parse(d)) / DAY <= days
const mean = (v: number[]) => v.reduce((s, n) => s + n, 0) / v.length
const missing = (id: string, name: string, detail: string): Evidence => ({ id, name, signal: 'missing', detail, available: false })
const evidence = (id: string, name: string, signal: Signal, detail: string, date: string, source: string, headline?: string): Evidence => ({ id, name, signal, detail, headline, date, source, available: true })

/** Conservatively exclude the current calendar week/month, even after Friday's close.
 *  Yahoo sometimes returns a period-start bar plus a trailing single-day bar for the same period (e.g. the
 *  post-Thanksgiving half day). Volume is additive, so the larger volume is the bar covering more of the period;
 *  the latest-dated bar carries the period's final close. Merge them instead of letting the stub overwrite. */
export function completedBars(input: Bar[], period: 'week' | 'month', asOf: string): Bar[] {
  const byPeriod = new Map<string, Bar>()
  for (const b of [...input].sort((a, b) => a.date.localeCompare(b.date))) {
    if (!validDate(b.date) || !Number.isFinite(b.close) || b.close <= 0 || !Number.isFinite(b.volume) || b.volume < 0) continue
    const end = period === 'week' ? weekEnd(b.date) : monthEnd(b.date)
    if (end > asOf || b.date > asOf || (period === 'month' && b.date.slice(0, 7) >= asOf.slice(0, 7))) continue
    const prior = byPeriod.get(end)
    byPeriod.set(end, { ...b, volume: Math.max(b.volume, prior?.volume ?? 0) })
  }
  return [...byPeriod.values()]
}

/** SMA-seeded EMA(12,26,9), histogram = DIF−DEA; Wilder RSI(14); population σ for BOLL(20,2). */
export function technicalSeries(bars: Bar[]): TechnicalPoint[] {
  let fast: number | null = null, slow: number | null = null, dea: number | null = null
  let gain = 0, loss = 0
  const difs: number[] = []
  return bars.map((bar, i) => {
    if (i > 0) {
      const change = bar.close - bars[i - 1].close
      if (i <= 14) { gain += Math.max(0, change) / 14; loss += Math.max(0, -change) / 14 }
      else { gain = (gain * 13 + Math.max(0, change)) / 14; loss = (loss * 13 + Math.max(0, -change)) / 14 }
    }
    fast = i === 11 ? mean(bars.slice(0, 12).map(b => b.close)) : fast === null ? null : fast + (bar.close - fast) * 2 / 13
    slow = i === 25 ? mean(bars.slice(0, 26).map(b => b.close)) : slow === null ? null : slow + (bar.close - slow) * 2 / 27
    const dif: number | null = fast !== null && slow !== null ? fast - slow : null
    if (dif !== null) {
      difs.push(dif)
      dea = difs.length === 9 ? mean(difs) : dea === null ? null : dea + (dif - dea) * 2 / 10
    }
    const window = bars.slice(Math.max(0, i - 19), i + 1).map(b => b.close)
    const mid = i >= 19 ? mean(window) : null
    const sigma = mid === null ? null : Math.sqrt(mean(window.map(v => (v - mid) ** 2)))
    return { ...bar, rsi: i < 14 ? null : loss === 0 ? gain === 0 ? 50 : 100 : 100 - 100 / (1 + gain / loss), dif, dea,
      histogram: dif !== null && dea !== null ? dif - dea : null, mid,
      upper: mid !== null && sigma !== null ? mid + 2 * sigma : null,
      lower: mid !== null && sigma !== null ? mid - 2 * sigma : null,
      bandwidth: mid !== null && sigma !== null ? 4 * sigma / mid * 100 : null }
  })
}

export const MANUAL_NAMES: Record<ManualDimension, string> = { valuation: '估值与赔率', funding: '资金与杠杆', breadth: '市场宽度' }
export function manualFields(id: ManualDimension, market: Market): { key: string; label: string; min: number; max: number }[] {
  if (id === 'valuation' && isUs(market)) return [{ key: 'pePercentile', label: '该指数12个月Forward PE近5年分位（%，周度同口径）', min: 0, max: 100 }]
  if (id === 'funding' && isUs(market)) return [{ key: 'volumeRatio', label: '完整周成交量 / 前52周平均', min: 0, max: 30 }, { key: 'cashPercentile', label: 'FINRA客户现金÷保证金债务的历史分位（%）', min: 0, max: 100 }, { key: 'weekChange', label: '当周涨跌幅（%）', min: -50, max: 50 }]
  if (id === 'valuation') return market === 'csi300' ? [{ key: 'erpZ', label: 'ERP z-score（股债收益率差的标准分，同口径至少5年窗口）', min: -10, max: 10 }] : [{ key: 'pePercentile', label: '该指数PE历史分位（%，同口径至少5年；注明盈利及采样口径）', min: 0, max: 100 }]
  if (id === 'breadth') return [{ key: 'breadth', label: '本期站上MA200占比（%）', min: 0, max: 100 }, { key: 'priorBreadth', label: '4周前同一股票池占比（%）', min: 0, max: 100 }]
  return [{ key: 'volumeRatio', label: '完整周日均成交额 / 前52周日均成交额', min: 0, max: 30 }, market === 'csi300' ? { key: 'financing', label: '同覆盖市场融资买入占成交额（%）', min: 0, max: 100 } : { key: 'south', label: '南向近20日净买入（亿元人民币，背景代理）', min: -100000, max: 100000 }]
}

export const usFundingSignal = (volumeRatio: number, cashPercentile: number, weekChange: number): Signal =>
  cashPercentile <= 10 ? 'risk' : cashPercentile >= 90 ? 'bottom' : volumeRatio >= 1.5 && weekChange > 0 ? 'positive' : 'neutral'
const usFundingDetail = (volumeRatio: number, cashPercentile: number, weekChange: number) =>
  `完整周成交量为此前52周平均的${volumeRatio.toFixed(2)}倍，当周${weekChange >= 0 ? '上涨' : '下跌'}${Math.abs(weekChange).toFixed(1)}%；FINRA客户现金÷保证金债务处于1997年以来${cashPercentile.toFixed(1)}%分位${cashPercentile <= 10 ? '，杠杆相对现金处在历史最重的一成' : cashPercentile >= 90 ? '，杠杆已基本出清' : ''}。保证金数据为全美券商口径，不是本指数专属。`

/** US funding is computed from the index's own weekly volume and the FINRA series already in the US macro snapshot. */
export function usFundingEvidence(weekly: Bar[], us: MacroContext | null, asOf: string): Evidence {
  const name = MANUAL_NAMES.funding
  const s = us?.series.cashDebt
  const long = (s?.long ?? []).filter(([d, v]) => validDate(d) && d <= asOf && Number.isFinite(v))
  const w = weekly.at(-1), prev = weekly.at(-2), base = weekly.slice(-53, -1).map(b => b.volume)
  if (!s || long.length < 120 || !fresh(monthEnd(s.latest.date), asOf, 75)) return { ...missing('funding', name, '缺少75天内的FINRA客户现金÷保证金债务，或其长历史不足10年。'), pendingReason: '保证金数据待更新' }
  if (!w || !prev || base.length < 52 || mean(base) <= 0 || w.volume <= 0 || !fresh(w.date, asOf, 21)) return { ...missing('funding', name, '缺少21天内的完整周成交量或此前52周基准。'), pendingReason: '缺少成交量基准' }
  const values = { volumeRatio: Number((w.volume / mean(base)).toFixed(2)), cashPercentile: Number((long.filter(([, v]) => v <= s.latest.value).length / long.length * 100).toFixed(1)), weekChange: Number(((w.close / prev.close - 1) * 100).toFixed(2)) }
  const signal = usFundingSignal(values.volumeRatio, values.cashPercentile, values.weekChange)
  return { ...evidence('funding', name, signal, usFundingDetail(values.volumeRatio, values.cashPercentile, values.weekChange), `${w.date} / ${s.latest.date.slice(0, 7)}`, 'https://www.finra.org/rules-guidance/key-topics/margin-accounts/margin-statistics',
    `成交量 ${values.volumeRatio.toFixed(2)}倍52周基准 · 客户现金/保证金债务 ${values.cashPercentile.toFixed(1)}%分位`), values,
    methodDetail: `成交量取指数自身完整周K线（雅虎财经），与此前52个完整周平均相比。客户现金=现金账户+保证金账户闲置现金，分母为保证金借方余额，月度，${long[0][0].slice(0, 4)}年起共${long.length}个月。` }
}

export function assessManual(id: ManualDimension, market: Market, o: Observation | undefined, asOf: string, indexNewHigh = false): Evidence {
  const name = MANUAL_NAMES[id]
  if (!o || !fresh(o.date, asOf, 14) || !safeUrl(o.source) || !manualFields(id, market).every(f => Number.isFinite(o.values[f.key]) && o.values[f.key] >= f.min && o.values[f.key] <= f.max)) return missing(id, name, '需补齐数值、14天内的观测日期与公开来源链接；空白、未来或过期数据不计票。')
  const v = o.values
  let signal: Signal = 'neutral', detail = '', headline = ''
  if (id === 'valuation') {
    const x = market === 'csi300' ? v.erpZ : v.pePercentile
    signal = market === 'csi300' ? x >= 1.5 ? 'bottom' : x <= -1 ? 'risk' : 'neutral' : x <= 10 ? 'bottom' : x >= 90 ? 'risk' : 'neutral'
    headline = market === 'csi300' ? `ERP z-score ${x.toFixed(2)}` : `PE历史分位 ${x.toFixed(1)}%`
    detail = market === 'csi300' ? `简化ERP z-score ${x.toFixed(2)}（股债收益率差相对近5年的标准分）；≥1.5为便宜候选，≤−1为昂贵预警。口径变体：中证官网沪深300 PE、东财转载10年国债，只看近5年z分数；本站股债利差的规范口径（乐咕乐股沪深300）见指数估值页。` : `该指数同口径PE分位 ${x.toFixed(1)}%；≤10%为便宜候选，≥90%为昂贵预警。来源需注明盈利及采样口径。`
  } else if (id === 'funding' && isUs(market)) {
    signal = usFundingSignal(v.volumeRatio, v.cashPercentile, v.weekChange)
    headline = `成交量 ${v.volumeRatio.toFixed(2)}倍52周基准 · 客户现金/保证金债务 ${v.cashPercentile.toFixed(1)}%分位`
    detail = usFundingDetail(v.volumeRatio, v.cashPercentile, v.weekChange)
  } else if (id === 'funding') {
    signal = market === 'csi300' ? v.financing >= 10 ? 'risk' : v.volumeRatio <= 0.5 && v.financing < 6 ? 'bottom' : v.volumeRatio >= 1.5 && v.financing < 10 ? 'positive' : 'neutral'
      : v.volumeRatio >= 1.5 ? v.south > 0 ? 'positive' : v.south < 0 ? 'risk' : 'neutral' : v.volumeRatio <= 0.5 ? 'bottom' : 'neutral'
    headline = `成交额 ${v.volumeRatio.toFixed(2)}倍52周基准 · ${market === 'csi300' ? `融资占比 ${v.financing.toFixed(1)}%` : `南向 ${v.south.toFixed(1)}亿`}`
    detail = `周成交额相对52周基准 ${v.volumeRatio.toFixed(2)}倍；${market === 'csi300' ? `融资买入占比 ${v.financing.toFixed(1)}%` : `南向净买入 ${v.south.toFixed(1)}亿元（全港股背景，不能证明本指数获流入）`}。放量本身不确定方向，需技术维度确认。`
  } else {
    signal = v.breadth <= 10 ? 'bottom' : v.priorBreadth >= 85 && v.breadth < 60 && indexNewHigh ? 'risk' : v.breadth >= 40 && v.priorBreadth < 40 ? 'positive' : 'neutral'
    headline = `站上MA200 ${v.breadth.toFixed(1)}%（4周前 ${v.priorBreadth.toFixed(1)}%）`
    detail = `站上MA200 ${v.breadth.toFixed(1)}%，4周前 ${v.priorBreadth.toFixed(1)}%；${indexNewHigh ? '周收盘创52周新高' : '无周收盘52周新高确认'}。需保持股票池与复权口径一致。`
  }
  return { ...evidence(id, name, signal, detail, o.date, o.source, headline), values: { ...v } }
}

/** 趋势防守的价格条件：最近两根完整周K都收在20周线下。实时面板与 scripts/cycle-backtest.mjs 共用同一判定。 */
export const trendBroken = (w: TechnicalPoint | undefined, prev: TechnicalPoint | undefined): boolean =>
  !!w && !!prev && w.mid != null && prev.mid != null && w.close < w.mid && prev.close < prev.mid

export function technicalEvidence(price: PriceData | undefined, asOf: string): { evidence: Evidence; weekly: TechnicalPoint[]; monthly: TechnicalPoint[]; newHigh: boolean; weeklyBars: Bar[] } {
  const weekly = technicalSeries(completedBars(price?.week ?? [], 'week', asOf))
  const monthly = technicalSeries(completedBars(price?.month ?? [], 'month', asOf))
  const w = weekly.at(-1), prev = weekly.at(-2), m = monthly.at(-1)
  const newHigh = weekly.length >= 52 && !!w && w.close >= Math.max(...weekly.slice(-52).map(b => b.close))
  let e = missing('technical', '周 / 月技术', '需要至少60个月、52周完整K线；周数据21天内、月数据75天内。')
  if (weekly.length >= 52 && monthly.length >= 60 && w?.mid != null && prev?.mid != null && m?.histogram != null && m.rsi != null && fresh(w.date, asOf, 21) && fresh(m.date, asOf, 75)) {
    const broken = trendBroken(w, prev)
    const signal: Signal = broken ? 'risk' : m.rsi < 35 ? 'bottom' : m.histogram > 0 && m.rsi >= 50 && w.close >= w.mid ? 'positive' : 'neutral'
    e = evidence('technical', '周 / 月技术', signal, `月RSI ${m.rsi.toFixed(1)}；月MACD柱 ${m.histogram.toFixed(2)}；周收盘${w.close >= w.mid ? '高于' : '低于'}20周线 ${w.mid.toFixed(2)}。${broken ? '连续两周收于20周线下，独立触发防守复核。' : '多个价格指标合计只算一个维度。'}`, `${w.date} / ${m.date}`, price?.source ?? '', `月RSI ${m.rsi.toFixed(1)} · 月MACD柱 ${m.histogram.toFixed(2)} · 周收盘${w.close >= w.mid ? '在' : '跌破'}20周线`)
    e.gauges = technicalGauges((w.close / w.mid - 1) * 100, m.rsi, m.histogram, broken)
  }
  return { evidence: e, weekly, monthly, newHigh, weeklyBars: weekly }
}

export function macroEvidence(cn: MacroContext | null, asOf: string): Evidence {
  const s = cn?.series.m1m2
  // Existing macro snapshots label observations by month-start, not publication date.
  const h = (s?.history ?? []).filter(([d, v]) => validDate(d) && d >= '2025-01-01' && monthEnd(d) < asOf && Number.isFinite(v)).sort((a, b) => a[0].localeCompare(b[0])).slice(-4)
  if (h.length < 4 || !fresh(monthEnd(h[3][0]), asOf, 75)) return missing('macro', '国内流动性', '缺少2025年新口径下连续4个月可用M1−M2；不跨口径拼接。')
  const consecutive = h.every((p, i) => i === 0 || Number(p[0].slice(0, 4)) * 12 + Number(p[0].slice(5, 7)) === Number(h[i - 1][0].slice(0, 4)) * 12 + Number(h[i - 1][0].slice(5, 7)) + 1)
  if (!consecutive) return missing('macro', '国内流动性', 'M1−M2月份不连续，等待完整数据。')
  const up = h.every((p, i) => i === 0 || p[1] > h[i - 1][1]), down = h.every((p, i) => i === 0 || p[1] < h[i - 1][1])
  const e = evidence('macro', '国内流动性', up ? 'positive' : down ? 'risk' : 'neutral', `M1−M2近4个月：${h.map(p => p[1].toFixed(1)).join(' → ')}个百分点。连续3次改善 / 恶化才改变方向；月度统计为背景，不代表资金直接入市。快照缺原始发布日期，不用于历史交易回测。`, h[3][0].slice(0, 7), 'https://www.pbc.gov.cn/', `M1−M2 ${h.map(p => p[1].toFixed(1)).join(' → ')}`)
  return { ...e, gauges: macroGauges(h.map(p => p[1])) }
}

/** US financial conditions: Chicago Fed NFCI, last 4 monthly samples. Lower NFCI = looser conditions. */
export function usLiquidityEvidence(us: MacroContext | null, asOf: string): Evidence {
  const s = us?.series.nfci
  const h = (s?.history ?? []).filter(([d, v]) => validDate(d) && d <= asOf && Number.isFinite(v)).sort((a, b) => a[0].localeCompare(b[0])).slice(-4)
  if (h.length < 4 || !fresh(h[3][0], asOf, 45)) return missing('macro', '美国金融条件', '缺少45天内连续4个月度采样的芝加哥联储金融条件指数（NFCI）。')
  // NFCI moves by thousandths week to week; three tiny same-direction steps are noise, so the move must total ≥0.1.
  const total = h[3][1] - h[0][1]
  const looser = h.every((p, i) => i === 0 || p[1] < h[i - 1][1]) && total <= -0.1, tighter = h.every((p, i) => i === 0 || p[1] > h[i - 1][1]) && total >= 0.1
  const e = evidence('macro', '美国金融条件', looser ? 'positive' : tighter ? 'risk' : 'neutral', `NFCI近4个采样点：${h.map(p => p[1].toFixed(3)).join(' → ')}。数值越低金融条件越宽松，0为历史平均；连续3次放松 / 收紧且累计变动≥0.1才改变方向（本次累计${total >= 0 ? '+' : ''}${total.toFixed(3)}）。`, h[3][0], 'https://fred.stlouisfed.org/series/NFCI', `NFCI ${h.map(p => p[1].toFixed(2)).join(' → ')}`)
  const [g] = macroGauges(h.map(p => p[1]), 'NFCI 近3次：放松(+1) / 收紧(−1) 合计', true)
  const sameWay = h.every((p, i) => i === 0 || p[1] < h[i - 1][1]) || h.every((p, i) => i === 0 || p[1] > h[i - 1][1])
  const hint = `${g.hint.split('。')[0]}，累计${total >= 0 ? '+' : ''}${total.toFixed(3)}。${sameWay && !looser && !tighter ? '方向一致但累计变动不足0.1，按微小波动判中性。' : '需3次同向且累计≥0.1才判偏多 / 风险。'}`
  return { ...e, gauges: [{ ...g, hint }] }
}

export function overseasEvidence(us: MacroContext | null, asOf: string, name = '海外环境'): Evidence {
  const vix = us?.series.vix?.latest, rate = us?.series.tenYear
  const h = (rate?.history ?? []).filter(([d, v]) => validDate(d) && d <= asOf && Number.isFinite(v)).sort((a, b) => a[0].localeCompare(b[0])).slice(-4)
  if (!vix || !fresh(vix.date, asOf, 14) || !rate || !fresh(rate.latest.date, asOf, 14) || h.length < 4 || !Number.isFinite(vix.value) || !Number.isFinite(rate.latest.value)) return missing('overseas', name, '缺少14天内VIX或美债10年利率及4期利率历史；人民币与跨市场比值尚作人工复核。')
  const change = rate.latest.value - h[0][1]
  const e = evidence('overseas', name, vix.value >= 30 || change >= 0.5 ? 'risk' : change <= -0.25 && vix.value < 25 ? 'positive' : 'neutral', `VIX ${vix.value.toFixed(2)}（${vix.date}）；美债10年 ${rate.latest.value.toFixed(2)}%（${rate.latest.date}），相对近4期首值 ${change >= 0 ? '+' : ''}${change.toFixed(2)}个百分点。${name === '海外环境' ? '仅利率 / 波动代理；需另核人民币、港元与相对收益，' : ''}不把恐慌当必然买点。`, `${vix.date} / ${rate.latest.date}`, 'https://fred.stlouisfed.org/series/DGS10', `VIX ${vix.value.toFixed(1)} · 美债10年 ${rate.latest.value.toFixed(2)}%（${change >= 0 ? '+' : ''}${change.toFixed(2)}）`)
  return { ...e, gauges: overseasGauges(vix.value, change) }
}

export const DIMENSION_RULES: Record<string, (market: Market) => string> = {
  valuation: market => isUs(market) ? '12个月Forward PE近5年周度分位 ≤10% → 偏低估；≥90% → 偏贵预警；其余中性。' : market === 'csi300' ? 'ERP z-score（股债收益率差的标准分）≥1.5 → 偏低估；≤−1 → 偏贵预警；其余中性。' : '指数同口径PE历史分位 ≤10% → 偏低估；≥90% → 偏贵预警；其余中性。',
  funding: market => isUs(market) ? 'FINRA客户现金÷保证金债务历史分位 ≤10% → 风险；≥90% → 底部（杠杆出清）；成交量 ≥1.5倍52周基准且当周收涨 → 偏多；其余中性。' : market === 'csi300' ? '融资买入占成交额 ≥10% → 风险；成交额 ≤0.5倍52周基准且融资占比 <6% → 底部；成交额 ≥1.5倍且融资占比 <10% → 偏多；其余中性。' : '成交额 ≥1.5倍52周基准：南向净买入为正 → 偏多，为负 → 风险；成交额 ≤0.5倍 → 底部；其余中性。',
  breadth: market => isUs(market) ? '标普500 / 纳指100 成分股宽度暂未接入，本维度不计票。' : '站上MA200 ≤10% → 底部；4周前 ≥85% 且现在 <60% 且指数创52周新高 → 风险；现在 ≥40% 且4周前 <40% → 偏多；其余中性。',
  macro: market => isUs(market) ? 'NFCI 连续3次下降（放松）且累计≥0.1 → 偏多；连续3次上升（收紧）且累计≥0.1 → 风险；其余中性。' : 'M1−M2 连续3次改善 → 偏多；连续3次恶化 → 风险；其余中性。只用2025年新口径的近4个月。',
  technical: () => '连续两周收于20周线下 → 风险；月RSI <35 → 底部；月MACD柱 >0、月RSI ≥50 且周收盘在20周线上 → 偏多；其余中性。',
  overseas: () => 'VIX ≥30 或美债10年近4期上行 ≥0.5个百分点 → 风险；下行 ≥0.25个百分点且VIX <25 → 偏多；其余中性。',
}
/** Ordered by precedence — the first matching state wins in summarize(). */
export const STATE_RULES = [
  { state: '趋势防守', lead: '价格趋势已破位，先复核仓位与风险预算', rule: '周 / 月技术维度为“风险”（连续两周收于20周线下），不看其他维度。' },
  { state: '等待证据', lead: '有效证据不足4维，先不下结论', rule: '有效维度少于4个。缺失维度不当作中性。' },
  { state: '信号分歧', lead: '多空证据冲突，先查清冲突来源', rule: '风险维度 ≥2 且 偏多 + 底部 ≥2。' },
  { state: '顶部风险候选', lead: '多维风险叠加，复核分批退出条件', rule: '风险维度 ≥3。' },
  { state: '底部候选', lead: '估值与情绪偏低，可研究分批建仓，但尚未确认转强', rule: '底部维度 ≥3 且无风险维度。' },
  { state: '右侧修复候选', lead: '趋势转强且多维配合，可复核仓位档位', rule: '技术偏多、偏多维度 ≥3、偏多 + 底部 ≥4，且无风险维度。' },
  { state: '趋势持有观察', lead: '趋势仍在，按周检查20周线', rule: '技术偏多且无风险维度，但未达到右侧修复的共振门槛。' },
  { state: '震荡观察', lead: '没有形成共振，保持原配置', rule: '以上条件都不满足。' },
] as const

export function summarize(rows: Evidence[]): { state: string; note: string; valid: number; bottom: number; positive: number; risk: number } {
  const active = rows.filter(r => r.available && r.signal !== 'missing')
  const count = (s: Signal) => active.filter(r => r.signal === s).length
  const bottom = count('bottom'), positive = count('positive'), risk = count('risk'), valid = active.length
  const technical = active.find(r => r.id === 'technical')?.signal
  let state = '震荡观察', note = '尚未形成共振；保持既定配置，下一完整周 / 月复核。'
  if (technical === 'risk') { state = '趋势防守'; note = '先复核策略风险预算与减仓条件；无需等待估值和杠杆同时极端。' }
  else if (valid < 4) { state = '等待证据'; note = '不足4个有效维度，暂停提高策略风险的建议；缺失维度不视为中性票。' }
  else if (risk >= 2 && positive + bottom >= 2) { state = '信号分歧'; note = '支持与风险信号并存，先核对冲突来源，不能靠多数票直接加仓。' }
  else if (risk >= 3) { state = '顶部风险候选'; note = '多维风险共振，复核分批退出条件；不承诺已经见顶。' }
  else if (bottom >= 3 && risk === 0) { state = '底部候选'; note = '赔率 / 悲观状态共振，研究分批建仓条件；低估可以持续，尚非右侧确认。' }
  else if (technical === 'positive' && positive >= 3 && positive + bottom >= 4 && risk === 0) { state = '右侧修复候选'; note = '趋势与多维证据支持修复；完成风险预算复核后再决定策略资金档位。' }
  else if (technical === 'positive' && risk === 0) { state = '趋势持有观察'; note = '趋势仍在，按周检查20周线与证伪条件；证据尚不满足提高风险的共振门槛。' }
  return { state, note, valid, bottom, positive, risk }
}

export function evaluate(market: Market, price: PriceData | undefined, manual: Partial<Record<ManualDimension, Observation>>, cn: MacroContext | null, us: MacroContext | null, asOf: string, automatic: Partial<Record<ManualDimension, Evidence>> = {}, manualOnly: ManualDimension[] = []) {
  const tech = technicalEvidence(price, asOf)
  const dimensions: ManualDimension[] = ['valuation', 'funding', 'breadth']
  const rows = [...dimensions.map(id => {
    const entered = assessManual(id, market, manual[id], asOf, tech.newHigh)
    const withGauges = (row: Evidence): Evidence => row.available ? { ...row, gauges: dimensionGauges(id, market, row.values) } : row
    if (manualOnly.includes(id)) return withGauges({ ...entered, detail: `人工覆盖 · ${entered.detail}` })
    const collected = id === 'funding' && isUs(market) && !automatic.funding ? usFundingEvidence(tech.weeklyBars, us, asOf) : automatic[id]
    if (collected?.available) return withGauges(collected)
    if (entered.available) return withGauges({ ...entered, detail: `人工补缺 · ${entered.detail}` })
    return collected ?? entered
  }), isUs(market) ? usLiquidityEvidence(us, asOf) : macroEvidence(cn, asOf), tech.evidence, overseasEvidence(us, asOf, isUs(market) ? '利率与波动' : '海外环境')]
  return { ...tech, rows, summary: summarize(rows) }
}
