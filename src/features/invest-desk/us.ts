import { lastMonths, valuationWindow } from './valuationWindow'
import type { Datasets, Metric, Point, Reading } from './types'

const MAX_POINTS = 120
/** 月频估值分位：少于此只报读数、不下结论 */
const MIN_PE_SAMPLE = 24
const PE_HIGH = 0.8
const PE_LOW = 0.2
/** 和指数估值页最上面的卡片同一条线：按十年平均利润算，过去十年里七成时候都没现在贵就算偏贵 */
const CAPE_HIGH = 0.7
const CAPE_LOW = 0.3
const SAHM_TRIGGER = 0.5
/** 几类官方数据发布得慢，按正常发布间隔算过期；写死 62 / 145 天会把「还没到发布日」误报成待更新。 */
/** FactSet 周报逢感恩节停一期，间隔 14 天，再留 2 天采集 */
const FACTSET_MAX_AGE = 16
/** 就业数据记在当月 1 日，次月初公布下一期前最旧约 70 天 */
const JOBS_MAX_AGE = 75
/** PCE 记在当月 1 日，次月底公布下一期前最旧约 92 天 */
const PCE_MAX_AGE = 100
/** 季末盈利、企业利润约三个月后才有下一季，与市场雷达每股盈利的 200 天一致 */
const QUARTER_END_MAX_AGE = 200

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

function asFile(data: Datasets, key: string): Record<string, unknown> | null {
  const v = data[key]
  return isRecord(v) ? v : null
}

function seriesMap(file: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!file || !isRecord(file.series)) return null
  return file.series
}

function seriesOf(file: Record<string, unknown> | null, key: string): Record<string, unknown> | null {
  const map = seriesMap(file)
  if (!map) return null
  const s = map[key]
  return isRecord(s) ? s : null
}

/** 严格日历日 YYYY-MM-DD，拒绝非法月日。 */
export function normalizeDate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const date = raw.slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null
  const y = Number(date.slice(0, 4))
  const m = Number(date.slice(5, 7))
  const d = Number(date.slice(8, 10))
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null
  if (m < 1 || m > 12 || d < 1 || d > 31) return null
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null
  return date
}

/** 严格解析 [date, value]；空/缺/非有限数丢弃，不把空转成 0。同日去重留最后，升序，最多 120 点。 */
export function parsePoints(raw: unknown, limit = MAX_POINTS): Point[] {
  if (!Array.isArray(raw)) return []
  const byDate = new Map<string, number>()
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 2) continue
    const date = normalizeDate(row[0])
    if (!date) continue
    const value = row[1]
    if (typeof value !== 'number' || !Number.isFinite(value)) continue
    byDate.set(date, value)
  }
  return [...byDate.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(-limit)
    .map(([d, v]) => [d, v] as Point)
}

function historyPoints(series: Record<string, unknown> | null, preferLong = false): Point[] {
  if (!series) return []
  const long = preferLong ? series.long : undefined
  const hist = series.history
  const raw = Array.isArray(long) && long.length > 0 ? long : hist
  return parsePoints(raw)
}

function mapFreq(raw: unknown): Metric['frequency'] | null {
  if (typeof raw !== 'string') return null
  const s = raw.toLowerCase()
  if (s.includes('日') || s === 'daily' || s === 'day') return '日'
  if (s.includes('周') || s === 'weekly' || s === 'week') return '周'
  if (s.includes('季') || s === 'quarterly' || s === 'quarter') return '季'
  if (s.includes('月') || s === 'monthly' || s === 'month') return '月'
  return null
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined
}

/** macro-us 等源里的 pp → 百分点；其余原样。 */
function displayUnit(raw: unknown, fallback: string): string {
  const u = str(raw) || fallback
  if (u === 'pp' || u === 'PP' || u === '百分点') return '百分点'
  return u
}

function releasedAtOf(series: Record<string, unknown> | null): string | undefined {
  if (!series) return undefined
  return normalizeDate(str(series.releasedAt) ?? null) ?? undefined
}

function sourceNameAndUrl(series: Record<string, unknown> | null, fallbackName: string): { source: string; url?: string } {
  const raw = str(series?.source)
  if (!raw) return { source: fallbackName }
  if (/^https?:\/\//i.test(raw)) {
    let host = ''
    try {
      host = new URL(raw).hostname.replace(/^www\./, '')
    } catch {
      host = ''
    }
    const name =
      /shiller/i.test(raw) ? 'Shiller 数据'
      : /multpl/i.test(host) || /multpl/i.test(raw) ? 'multpl'
      : /factset/i.test(host) || /factset/i.test(raw) ? 'FactSet'
      : /finra/i.test(host) || /finra/i.test(raw) ? 'FINRA'
      : /cftc/i.test(host) || /cftc/i.test(raw) ? 'CFTC'
      : /stlouisfed|fred/i.test(host) || /fred/i.test(raw) ? 'FRED'
      : /cboe/i.test(host) ? 'Cboe'
      : /ici\.org/i.test(host) ? 'ICI'
      : fallbackName
    return { source: name, url: raw }
  }
  return { source: raw.length > 24 ? fallbackName : raw }
}

function metricFromUs(
  series: Record<string, unknown> | null,
  opts: { label: string; note: string; sourceFallback: string; unitFallback: string; freqFallback: Metric['frequency']; maxAge?: number },
): Metric | null {
  const points = historyPoints(series, false)
  if (!points.length) return null
  const unit = displayUnit(series?.unit, opts.unitFallback)
  const frequency = mapFreq(series?.frequency) ?? opts.freqFallback
  const { source, url } = sourceNameAndUrl(series, opts.sourceFallback)
  const releasedAt = releasedAtOf(series)
  const m: Metric = {
    label: opts.label,
    unit,
    points,
    source,
    frequency,
    note: opts.note,
  }
  if (url) m.url = url
  if (releasedAt) m.releasedAt = releasedAt
  if (opts.maxAge) m.maxAge = opts.maxAge
  // multpl 的最新一点是当天股价算的临时值；来源连不上时它很快就不准，不能按月频等 62 天
  if (series?.refreshError && !points[points.length - 1]![0].endsWith('-01')) m.maxAge = 14
  return m
}

function metricFromMacro(
  series: Record<string, unknown> | null,
  opts: { label: string; note: string; sourceFallback: string; unitFallback: string; freqFallback: Metric['frequency']; maxAge?: number },
): Metric | null {
  const points = historyPoints(series, true)
  if (!points.length) return null
  const unit = displayUnit(series?.unit, opts.unitFallback)
  const frequency = mapFreq(series?.frequency) ?? opts.freqFallback
  const fred = str(series?.fred)
  const sourceField = str(series?.source)
  const source = fred ? 'FRED' : sourceField && sourceField.length <= 24 ? sourceField : opts.sourceFallback
  const url = fred
    ? `https://fred.stlouisfed.org/series/${fred}`
    : sourceField && /^https?:\/\//i.test(sourceField) ? sourceField : undefined
  const m: Metric = {
    label: opts.label,
    unit,
    points,
    source,
    frequency,
    note: opts.note,
  }
  if (url) m.url = url
  if (opts.maxAge) m.maxAge = opts.maxAge
  return m
}

function lastOf(m: Metric | null): Point | null {
  if (!m || !m.points.length) return null
  return m.points[m.points.length - 1]!
}

/** 末值在样本中的分位（≤末值占比）。 */
export function samplePercentile(points: Point[]): number | null {
  if (points.length < 1) return null
  const last = points[points.length - 1]![1]
  let le = 0
  for (const [, v] of points) if (v <= last) le += 1
  return le / points.length
}

function ym(date: string): string {
  return date.slice(0, 7)
}

function emptyReading(id: Reading['id'], to: string, observation: string, counter: string): Reading {
  return {
    id,
    state: '资料不足',
    observation,
    counter,
    to,
    metrics: [],
  }
}

function takeMetrics(...items: Array<Metric | null>): Metric[] {
  return items.filter((m): m is Metric => m !== null).slice(0, 3)
}

function joinObs(parts: string[]): string {
  return `${parts.filter(Boolean).join('。')}。`.replace(/。。+/g, '。')
}

/** 从 series.name 取季度用语，缺省用「当季」。 */
export function quarterFromName(name: unknown): string {
  const s = str(name) || ''
  const m = s.match(/第?\s*([一二三四])\s*季度?/) || s.match(/\bQ([1-4])\b/i)
  if (!m) return '当季'
  if (m[1] && /[1-4]/.test(m[1])) {
    return ({ 1: '一季度', 2: '二季度', 3: '三季度', 4: '四季度' } as Record<string, string>)[m[1]]!
  }
  return `${m[1]}季度`
}

const LONG_YEARS = 50

/** 同一序列的近 50 年月度版本：只作长期对照，维度判断仍按近十年。 */
function longMetric(series: Record<string, unknown> | null, short: Metric | null, label: string, note: string): Metric | null {
  if (!series || !short) return null
  const points = lastMonths(parsePoints(series.history, Infinity), LONG_YEARS * 12)
  if (points.length <= short.points.length) return null
  return { ...short, label, points, frequency: '月', note: note +
    '近 ' + LONG_YEARS + ' 年每月只取最后一条有效观测，共 ' + points.length + ' 个月（' + points[0]![0].slice(0, 7) + ' 至 ' + points.at(-1)![0].slice(0, 7) + '），最新月可能未结束。' +
    '长样本包含高通胀和高利率年代，分位基准与近十年不同，维度判断仍按近十年。' }
}

function valuationReading(us: Record<string, unknown> | null): Reading {
  const to = '/invest/index-valuation'
  const peSeries = seriesOf(us, 'spxPe')
  const window = valuationWindow(parsePoints(peSeries?.history, Infinity))
  const pe = metricFromUs({ ...peSeries, history: window.points }, {
    label: '标普500实际PE',
    note: '价格除以过去 12 个月 GAAP 每股盈利，最新月为估算。' + window.note,
    sourceFallback: 'multpl',
    unitFallback: '倍',
    freqFallback: '月',
  })
  const fpe = metricFromUs(seriesOf(us, 'spxFactSetFpe'), {
    label: '标普500远期PE',
    note: 'FactSet未来12个月预期盈利口径，时标独立于实际PE',
    sourceFallback: 'FactSet',
    unitFallback: '倍',
    freqFallback: '周',
    maxAge: FACTSET_MAX_AGE,
  })
  const cape = metricFromUs(seriesOf(us, 'shillerCape'), {
    label: '标普500 CAPE',
    note: '价格÷过去10年经通胀调整平均盈利（Shiller/multpl）',
    sourceFallback: 'multpl',
    unitFallback: '倍',
    freqFallback: '月',
  })
  const peLong = longMetric(peSeries, pe, '标普500实际PE · 近50年', '价格除以过去 12 个月 GAAP 每股盈利。盈利骤降的月份 PE 会暴涨（如 2009 年盈利塌陷时超过 100 倍），会压扁整条曲线，长期位置可对照 CAPE。')
  const capeLong = longMetric(seriesOf(us, 'shillerCape'), cape, '标普500 CAPE · 近50年', '价格除以过去 10 年经通胀调整的平均盈利。')
  const metrics = [pe, peLong, fpe, cape, capeLong].filter((m): m is Metric => !!m)
  const longPct = peLong ? samplePercentile(peLong.points) : null
  const longPart = peLong && longPct !== null
    ? `放到近${LONG_YEARS}年（${ym(peLong.points[0]![0])}起${peLong.points.length}个月）看分位约${Math.round(longPct * 100)}%`
    : ''

  if (!pe) {
    return {
      id: 'valuation',
      state: '资料不足',
      observation: '缺实际市盈率主序列，不作估值判断。',
      counter: '待实际市盈率恢复有效观测后再读。',
      to,
      metrics: [],
    }
  }

  const peLast = lastOf(pe)!
  const peVal = peLast[1]
  const n = pe.points.length
  const from = pe.points[0]![0]
  const toDate = peLast[0]
  const pct = samplePercentile(pe.points)
  const fpeLast = lastOf(fpe)
  const fpePart = fpeLast
    ? `FactSet远期PE ${fpeLast[1].toFixed(1)}倍（${fpeLast[0]}）`
    : ''

  if (n < MIN_PE_SAMPLE || pct === null) {
    return {
      id: 'valuation',
      state: '仅报读数',
      observation: joinObs([
        `标普500实际PE ${peVal.toFixed(2)}倍（${peLast[0]}）`,
        `有效样本仅${n}点（${ym(from)}至${ym(toDate)}），不足${MIN_PE_SAMPLE}点，只报数不下分位结论`,
        fpePart,
      ]),
      counter: '样本补到足够月数后再用近十年的月度分位复核。',
      to,
      metrics,
    }
  }

  let state: string
  let capeNote = ''
  if (pct >= PE_HIGH) state = '估值偏高'
  else if (pct <= PE_LOW) state = '估值偏低'
  else {
    // 利润冲高的年份，只看最近一年的市盈率会显得一般；再看一眼十年平均利润的算法，免得和指数估值页说反
    const capeRank = cape ? samplePercentile(lastMonths(parsePoints(seriesOf(us, 'shillerCape')?.history, Infinity), 120)) : null
    capeNote = capeRank === null || !lastOf(cape) ? '' : `按十年平均利润算（CAPE）${lastOf(cape)![1].toFixed(1)}倍，近十年分位约${Math.round(capeRank * 100)}%`
    state = capeRank !== null && capeRank >= CAPE_HIGH ? '估值略高' : capeRank !== null && capeRank <= CAPE_LOW ? '估值略低' : '估值中性'
  }

  const pctPct = Math.round(pct * 100)
  return {
    id: 'valuation',
    state,
    observation: joinObs([
      `标普500实际PE ${peVal.toFixed(2)}倍（${peLast[0]}）`,
      `近${n}点有效样本（${ym(from)}至${ym(toDate)}）分位约${pctPct}%`,
      `标准为分位≥${Math.round(PE_HIGH * 100)}%偏高、≤${Math.round(PE_LOW * 100)}%偏低、其余中性`,
      capeNote,
      longPart,
      fpePart,
    ]),
    counter: pct >= PE_HIGH
      ? '若近十年的月度分位回落到80%以下，则偏高判断需复核。'
      : pct <= PE_LOW
        ? '若近十年的月度分位升到20%以上，则偏低判断需复核。'
        : '若近十年的月度分位达到80%或降至20%及以下，则中性判断需复核。',
    to,
    metrics,
  }
}

function macroReading(macro: Record<string, unknown> | null): Reading {
  const to = '/invest/macro-posture'
  const sahm = metricFromMacro(seriesOf(macro, 'sahm'), {
    label: '萨姆规则',
    note: '失业率三月均值相对一年低点的升幅',
    sourceFallback: 'FRED',
    unitFallback: '百分点',
    freqFallback: '月',
    maxAge: JOBS_MAX_AGE,
  })
  const unrate = metricFromMacro(seriesOf(macro, 'unrate'), {
    label: '失业率',
    note: '美国民用失业率',
    sourceFallback: 'FRED',
    unitFallback: '%',
    freqFallback: '月',
    maxAge: JOBS_MAX_AGE,
  })
  const corePce = metricFromMacro(seriesOf(macro, 'corePce'), {
    label: '核心PCE同比',
    note: '剔除食品能源的PCE物价同比',
    sourceFallback: 'FRED',
    unitFallback: '%',
    freqFallback: '月',
    maxAge: PCE_MAX_AGE,
  })

  if (!sahm) {
    return {
      id: 'macro',
      state: '资料不足',
      observation: '缺萨姆规则主序列，不作触发判断。',
      counter: '待萨姆规则恢复有效观测后再读。',
      to,
      metrics: [],
    }
  }

  const sLast = lastOf(sahm)!
  const sVal = sLast[1]
  const state = sVal >= SAHM_TRIGGER ? '萨姆规则触发' : '萨姆规则未触发'

  const uLast = lastOf(unrate)
  const pLast = lastOf(corePce)
  return {
    id: 'macro',
    state,
    observation: joinObs([
      `萨姆规则 ${sVal.toFixed(2)}（${sLast[0]}），触发线${SAHM_TRIGGER}`,
      uLast ? `失业率 ${uLast[1].toFixed(1)}%（${uLast[0]}）` : '',
      pLast ? `核心PCE同比 ${pLast[1].toFixed(2)}%（${pLast[0]}）` : '',
    ]),
    counter: state === '萨姆规则触发'
      ? '若萨姆规则回落到0.5以下，则触发判断需复核。'
      : '若萨姆规则达到或超过0.5，则未触发判断需复核。',
    to,
    metrics: takeMetrics(sahm, unrate, corePce),
  }
}

function liquidityReading(us: Record<string, unknown> | null): Reading {
  const to = '/monitor?tab=us-market&view=liquidity'
  const yoy = metricFromUs(seriesOf(us, 'finraDebtYoy'), {
    label: '融资余额同比',
    note: 'FINRA保证金借方余额相对去年同月增速',
    sourceFallback: 'FINRA',
    unitFallback: '%',
    freqFallback: '月',
  })
  const cftc = metricFromUs(seriesOf(us, 'cftcSpxLev'), {
    label: 'CFTC杠杆净仓',
    note: '杠杆基金标普500期货净仓占未平仓比重',
    sourceFallback: 'CFTC',
    unitFallback: '%',
    freqFallback: '周',
  })
  const asset = metricFromUs(seriesOf(us, 'cftcSpxAsset'), {
    label: 'CFTC资管净仓',
    note: '资管机构标普500期货净仓占未平仓比重',
    sourceFallback: 'CFTC',
    unitFallback: '%',
    freqFallback: '周',
  })

  if (!yoy) {
    return {
      id: 'liquidity',
      state: '资料不足',
      observation: '缺融资余额同比主序列，不作正负判断。',
      counter: '待融资余额同比恢复有效观测后再读。',
      to,
      metrics: [],
    }
  }

  const yLast = lastOf(yoy)!
  const yVal = yLast[1]
  const state = yVal > 0 ? '融资同比增加' : yVal < 0 ? '融资同比减少' : '融资同比持平'

  const cLast = lastOf(cftc)
  return {
    id: 'liquidity',
    state,
    observation: joinObs([
      `融资余额同比 ${yVal.toFixed(2)}%（${yLast[0]}）`,
      cLast ? `CFTC杠杆基金净仓 ${cLast[1].toFixed(2)}%（${cLast[0]}）` : '',
    ]),
    counter: yVal > 0
      ? '若融资同比转负或为零，则融资同比增加需复核。'
      : yVal < 0
        ? '若融资同比转正或为零，则融资同比减少需复核。'
        : '若融资同比离开零，则融资同比持平需复核。',
    to,
    metrics: takeMetrics(yoy, cftc, asset),
  }
}

const RADAR_SOURCES: Record<string, { label: string; frequency: Metric['frequency']; maxAge: number; source: string; url: string; note: string }> = {
  epsYoy: {
    label: '标普过去12个月EPS同比 · 近50年', frequency: '季', maxAge: QUARTER_END_MAX_AGE, source: 'Shiller / multpl', url: 'https://shillerdata.com/',
    note: '已实现口径：过去 12 个月每股盈利较去年同期的变化，只取季末月。Shiller 数据之后的月份用 multpl 每股盈利补算，季末后约 3 个月才能拿到。衰退期同比大幅转负（2001 年末 −50.6%，2009 年一季度 −88.6%，2020 年末 −32.5%），随后因基数极低反弹（2010 年二季度 +793%），这几段会拉高纵轴。',
  },
  forwardEps: {
    label: '前瞻EPS三个月修正', frequency: '周', maxAge: FACTSET_MAX_AGE, source: 'FactSet Earnings Insight', url: 'https://advantage.factset.com/',
    note: '未来 12 个月预期每股盈利（标普收盘 ÷ FactSet 前瞻市盈率推算）较约 3 个月前的变化。2016 年 12 月起，早年每月取一期。前瞻市盈率只有一位小数，变化值误差约 ±0.5 个百分点。',
  },
  profitGdp: {
    label: '企业利润占GDP · 近50年', frequency: '季', maxAge: QUARTER_END_MAX_AGE, source: 'FRED · 美国经济分析局', url: 'https://fred.stlouisfed.org/series/CP',
    note: '全美企业税后利润占名义 GDP 的比例，覆盖范围比标普 500 宽，用来对照盈利是否只集中在大公司。',
  },
}

/** 市场雷达摘要里的长序列（只作对照，不改维度判断）。 */
function radarMetrics(data: Datasets): Record<string, Metric> {
  const file = asFile(data, 'market-radar-summary')
  const rows = file && Array.isArray(file.histories) ? file.histories : []
  const out: Record<string, Metric> = {}
  for (const row of rows) {
    if (!isRecord(row) || typeof row.id !== 'string') continue
    const spec = RADAR_SOURCES[row.id]
    const points = spec ? parsePoints(row.history, 600) : []
    if (!spec || points.length < 2 || row.unit !== '%') continue
    out[row.id] = { label: spec.label, unit: '%', points, source: spec.source, url: spec.url, frequency: spec.frequency, maxAge: spec.maxAge, note: spec.note }
  }
  return out
}

function earningsReading(us: Record<string, unknown> | null, data: Datasets = {}): Reading {
  const to = '/invest/market-radar'
  const nowSeries = seriesOf(us, 'spxEarningsNow')
  const q = quarterFromName(nowSeries?.name)
  const estimated = /预估/.test(str(nowSeries?.name) ?? '')
  const kind = estimated ? '预估' : '混合'
  const now = metricFromUs(nowSeries, {
    label: `标普${q}盈利同比（${kind}）`,
    note: 'FactSet 周报头条季度的盈利同比。财报季开始前全部是分析师预估，财报季中是已报告与未报告预测的混合，都不是已实现盈利。每期取周报当时的头条季度，财报季结束后切换到下一季度，切换处会跳变。',
    sourceFallback: 'FactSet',
    unitFallback: '%',
    freqFallback: '周',
    maxAge: FACTSET_MAX_AGE,
  })
  const fwd = metricFromUs(seriesOf(us, 'spxForwardEpsChange'), {
    label: '预期EPS较季末变动',
    note: '未来 12 个月预期 EPS 相对上一个季末的变动幅度，不等于上修家数。每个新季度开始后换成新的季末基准，读数会从零附近重新累计。',
    sourceFallback: 'FactSet',
    unitFallback: '%',
    freqFallback: '周',
    maxAge: FACTSET_MAX_AGE,
  })
  const thisYear = metricFromUs(seriesOf(us, 'spxEarningsThisYear'), {
    label: '本年盈利增长预期',
    note: 'FactSet 日历年盈利同比预测。每年 1 月起切换到新的一年，切换处会跳变。',
    sourceFallback: 'FactSet',
    unitFallback: '%',
    freqFallback: '周',
    maxAge: FACTSET_MAX_AGE,
  })

  const radar = radarMetrics(data)
  const extra = [radar.epsYoy, radar.forwardEps, radar.profitGdp].filter((m): m is Metric => !!m)
  const eps = radar.epsYoy
  const epsLast = eps?.points.at(-1)
  const epsPct = eps ? samplePercentile(eps.points) : null
  const realized = eps && epsLast && epsPct !== null
    ? `已实现口径的过去12个月EPS同比 ${epsLast[1] > 0 ? '+' : ''}${epsLast[1].toFixed(1)}%（${ym(epsLast[0])}季末），在近50年${eps.points.length}个季度中分位约${Math.round(epsPct * 100)}%`
    : ''

  if (!now) {
    return {
      id: 'earnings',
      state: '资料不足',
      observation: '缺季度混合盈利同比主序列，不作同比方向判断。',
      counter: '待混合盈利同比恢复有效观测后再读。',
      to,
      metrics: [],
    }
  }

  const nLast = lastOf(now)!
  const nVal = nLast[1]
  const state = nVal > 0 ? '同比为正' : nVal < 0 ? '同比为负' : '同比持平'

  const fLast = lastOf(fwd)
  return {
    id: 'earnings',
    state,
    observation: joinObs([
      `标普${q}盈利同比（${kind}） ${nVal.toFixed(1)}%（${nLast[0]}），${estimated ? '财报季前全部为分析师预估' : '已报与未报预测混合'}，非已实现盈利`,
      fLast ? `预期EPS较季末变动 ${fLast[1].toFixed(1)}%（${fLast[0]}），不等于上修家数` : '',
      realized,
    ]),
    counter: nVal > 0
      ? '若混合同比转负或为零，则同比为正需复核。'
      : nVal < 0
        ? '若混合同比转正或为零，则同比为负需复核。'
        : '若混合同比离开零，则同比持平需复核。',
    to,
    metrics: [...takeMetrics(now, fwd, thisYear), ...extra],
  }
}

/** 美股四维读数：估值 / 宏观 / 流动性 / 盈利。纯函数，不 throw。 */
export function usReadings(data: Datasets): Reading[] {
  try {
    const us = asFile(data, 'us-market-data')
    const macro = asFile(data, 'macro-us')
    return [
      valuationReading(us),
      macroReading(macro),
      liquidityReading(us),
      earningsReading(us, data),
    ]
  } catch {
    return [
      emptyReading('valuation', '/invest/index-valuation', '美股估值数据解析失败。', '修复数据后再读。'),
      emptyReading('macro', '/invest/macro-posture', '美股宏观数据解析失败。', '修复数据后再读。'),
      emptyReading('liquidity', '/monitor?tab=us-market&view=liquidity', '美股流动性数据解析失败。', '修复数据后再读。'),
      emptyReading('earnings', '/invest/market-radar', '美股盈利数据解析失败。', '修复数据后再读。'),
    ]
  }
}
