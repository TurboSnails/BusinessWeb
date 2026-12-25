import { valuationWindow } from './valuationWindow'
import { isCalendarDate } from '../../utils/datasetEnvelope'
import type { Datasets, Dimension, Metric, Point, Reading } from './types'

const MAX_POINTS = 120
/** 分位判断最低样本数。少于此数只展示读数、不判高低。 */
const MIN_PERCENTILE_N = 24
const INSUFFICIENT = '资料不足'
const SAMPLE_THIN = '样本不足'
/** 月度数据记在当月 1 日，下一期公布前的正常天数：美国利率约 65 天，中国 CPI、货币约 75 天，留几天采集 */
const RATE_MAX_AGE = 75
const CN_MONTHLY_MAX_AGE = 85
/** 美联储汇率表每周一公布到上周五，公布前最旧 10 天，遇假日再晚一两天 */
const WEEKLY_FX_MAX_AGE = 12

const TO: Record<'valuation' | 'macro' | 'liquidity' | 'earnings', string> = {
  valuation: '/invest/index-valuation',
  macro: '/monitor',
  liquidity: '/monitor?tab=market-cycle',
  earnings: '/invest/index-valuation',
}

type Freq = Metric['frequency']

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}

function finiteNumber(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v)
    if (Number.isFinite(n)) return n
  }
  return null
}

/** 只接受真实存在的 YYYY-MM-DD。可从带时间的字符串截日前 10 位再验。 */
function calendarDay(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const day = v.slice(0, 10)
  return isCalendarDate(day) ? day : null
}

/** 严格收集 [date, value]。空/null/NaN 丢弃，不转成 0。同日去重留最后，升序，不截断。 */
export function collectPoints(raw: unknown): Point[] {
  if (!Array.isArray(raw)) return []
  const byDate = new Map<string, number>()
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 2) continue
    const day = calendarDay(row[0])
    if (!day) continue
    const n = finiteNumber(row[1])
    if (n === null) continue
    byDate.set(day, n)
  }
  return [...byDate.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
}

/** 升序去重后只保留最近最多 120 个有效点（展示窗，不是全历史）。 */
export function normalizePoints(points: Point[]): Point[] {
  if (!points.length) return []
  const byDate = new Map<string, number>()
  for (const [d, v] of points) {
    const day = calendarDay(d)
    if (!day || !Number.isFinite(v)) continue
    byDate.set(day, v)
  }
  return [...byDate.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(-MAX_POINTS)
}

export function parsePoints(raw: unknown): Point[] {
  return normalizePoints(collectPoints(raw))
}

function dataset(data: Datasets, key: string): Record<string, unknown> | null {
  const v = data[key]
  return isRecord(v) ? v : null
}

function seriesBlock(file: Record<string, unknown> | null, id: string): Record<string, unknown> | null {
  if (!file || !isRecord(file.series)) return null
  const s = file.series[id]
  return isRecord(s) ? s : null
}

function historyAll(series: Record<string, unknown> | null): Point[] {
  return series ? collectPoints(series.history) : []
}

function mapFreq(raw: unknown): Freq | null {
  if (typeof raw !== 'string') return null
  if (raw.includes('日')) return '日'
  if (raw.includes('周')) return '周'
  if (raw.includes('月')) return '月'
  if (raw.includes('季')) return '季'
  return null
}

function percentileRank(values: number[], current: number): number | null {
  if (!values.length || !Number.isFinite(current)) return null
  let below = 0
  for (const v of values) if (v <= current) below++
  return below / values.length
}

function bandByPercentile(pct: number | null): '低' | '中' | '高' | null {
  if (pct === null) return null
  if (pct <= 0.2) return '低'
  if (pct >= 0.8) return '高'
  return '中'
}

type PctView = {
  pct: number | null
  band: '低' | '中' | '高' | null
  start: string
  n: number
  enough: boolean
}

/** 使用传入的完整窗口计算分位，估值按月取样，融资占比用全样本。 */
function percentileView(allPoints: Point[], current: number): PctView {
  const n = allPoints.length
  const start = allPoints[0]?.[0] ?? ''
  if (n < MIN_PERCENTILE_N || !start) {
    return { pct: null, band: null, start, n, enough: false }
  }
  const pct = percentileRank(allPoints.map(([, v]) => v), current)
  return { pct, band: bandByPercentile(pct), start, n, enough: true }
}

function pctPhrase(v: PctView): string {
  if (!v.enough) {
    return v.n > 0 && v.start
      ? `样本自 ${v.start} 起仅 ${v.n} 点，暂不判高低`
      : '有效样本不足，暂不判高低'
  }
  return `自 ${v.start} 起共 ${v.n} 点分位约 ${Math.round((v.pct ?? 0) * 100)}%。20% 及以下为偏低，80% 及以上为偏高`
}

function latest(points: Point[]): Point | null {
  return points.length ? points[points.length - 1]! : null
}

function reading(
  id: Dimension,
  state: string,
  observation: string,
  counter: string,
  metrics: Metric[],
): Reading {
  return { id, state, observation, counter, to: TO[id as keyof typeof TO] ?? '/monitor', metrics }
}

function insufficient(id: Dimension, observation: string, counter: string): Reading {
  return reading(id, INSUFFICIENT, observation, counter, [])
}

function metric(partial: {
  label: string
  unit: string
  points: Point[]
  source: string
  url?: string
  frequency: Freq
  note: string
  releasedAt?: string
  maxAge?: number
}): Metric | null {
  const points = normalizePoints(partial.points)
  if (!points.length) return null
  const m: Metric = {
    label: partial.label,
    unit: partial.unit,
    points,
    source: partial.source,
    frequency: partial.frequency,
    note: partial.note,
  }
  if (partial.url) m.url = partial.url
  if (partial.maxAge) m.maxAge = partial.maxAge
  const released = calendarDay(partial.releasedAt)
  if (released) m.releasedAt = released
  return m
}

// —— CN ——

function cnValuation(data: Datasets): Reading {
  const idx = dataset(data, 'index-history')
  const indexes = idx && isRecord(idx.indexes) ? idx.indexes : null
  const csi = indexes && isRecord(indexes.csi300) ? indexes.csi300 : null
  const ref = csi && isRecord(csi.ref) ? csi.ref : null
  const {points: peAll, note} = valuationWindow(ref ? collectPoints(ref.points) : [])
  const pe = latest(peAll)
  if (!pe) {
    return insufficient(
      'valuation',
      '沪深300滚动市盈率暂缺，无法给出估值读数。',
      '待中证滚动市盈率序列恢复后再核分位。',
    )
  }
  const view = percentileView(peAll, pe[1])
  const state = !view.enough
    ? SAMPLE_THIN
    : view.band === '低' ? '估值偏低' : view.band === '高' ? '估值偏高' : '估值中性'
  const metrics: Metric[] = []
  const peM = metric({
    label: '沪深300滚动PE',
    unit: '倍',
    points: peAll,
    source: '中证指数',
    url: 'https://www.csindex.com.cn/',
    frequency: '月',
    note: '中证指数滚动市盈率（TTM），从周线取样。' + note,
  })
  if (peM) metrics.push(peM)

  const cn = dataset(data, 'cn-market-data')
  const tenY = historyAll(seriesBlock(cn, 'cnTenYear'))
  const tenYM = metric({
    label: '中国10年国债收益率',
    unit: '%',
    points: tenY,
    source: '中债登',
    url: 'https://yield.chinabond.com.cn/',
    frequency: '日',
    note: '无风险利率对照，不作估值主判。',
  })
  if (tenYM && metrics.length < 3) metrics.push(tenYM)

  const fpe = csi ? collectPoints(csi.fpe) : []
  const fpeM = metric({
    label: '沪深300远期PE',
    unit: '倍',
    points: fpe,
    source: '成分股汇总',
    frequency: '月',
    note: '成分股 Forward PE 汇总，样本短，仅作对照。',
  })
  if (fpeM && metrics.length < 3) metrics.push(fpeM)

  return reading(
    'valuation',
    state,
    `沪深300滚动PE ${pe[1].toFixed(2)} 倍（${pe[0]}），${pctPhrase(view)}。`,
    '若中证滚动PE与成分股TTM/Forward口径持续背离，按官网PE重核分位。',
    metrics,
  )
}

function cnMacro(data: Datasets): Reading {
  const macro = dataset(data, 'macro-cn')
  const cn = dataset(data, 'cn-market-data')
  let pmiSeries = seriesBlock(macro, 'pmi')
  let pmiAll = historyAll(pmiSeries)
  let source = '国家统计局'
  let url: string | undefined
  let note = '制造业PMI，以50为荣枯线。'
  if (!pmiAll.length) {
    pmiSeries = seriesBlock(cn, 'cnPmi')
    pmiAll = historyAll(pmiSeries)
    if (pmiSeries && typeof pmiSeries.source === 'string' && pmiSeries.source.startsWith('http')) {
      url = pmiSeries.source
      source = '东方财富'
    }
    note = '制造业PMI，以50为荣枯线。'
  }
  const pmi = latest(pmiAll)
  if (!pmi) {
    return insufficient(
      'macro',
      '制造业PMI暂缺，无法判断景气方向。',
      '待官方制造业PMI发布后再核荣枯线上下。',
    )
  }
  const state = pmi[1] >= 50 ? '景气扩张' : '景气收缩'
  const freq = mapFreq(pmiSeries?.frequency) ?? '月'
  const metrics: Metric[] = []
  const pmiM = metric({
    label: '制造业PMI',
    unit: typeof pmiSeries?.unit === 'string' && pmiSeries.unit ? pmiSeries.unit : '点',
    points: pmiAll,
    source,
    url,
    frequency: freq,
    note,
  })
  if (pmiM) metrics.push(pmiM)

  const m1m2Macro = historyAll(seriesBlock(macro, 'm1m2'))
  const m1m2All = m1m2Macro.length ? m1m2Macro : historyAll(seriesBlock(cn, 'cnM1M2'))
  const m1m2M = metric({
    label: 'M1−M2剪刀差',
    unit: '个百分点',
    points: m1m2All,
    source: '人民银行',
    frequency: '月',
    maxAge: CN_MONTHLY_MAX_AGE,
    note: 'M1同比减M2同比，官方货币供应口径。辅助观察流动性结构。',
  })
  if (m1m2M && metrics.length < 3) metrics.push(m1m2M)

  const cpi = historyAll(seriesBlock(macro, 'cpi'))
  const cpiM = metric({
    label: 'CPI同比',
    unit: '%',
    points: cpi,
    source: '国家统计局',
    frequency: '月',
    maxAge: CN_MONTHLY_MAX_AGE,
    note: '居民消费价格同比。',
  })
  if (cpiM && metrics.length < 3) metrics.push(cpiM)

  return reading(
    'macro',
    state,
    `制造业PMI ${pmi[1].toFixed(1)}（${pmi[0]}），${pmi[1] >= 50 ? '位于荣枯线上方' : '位于荣枯线下方'}。`,
    '若下月官方PMI重新站上或跌破50，按新读数改判景气方向。',
    metrics,
  )
}

function cnLiquidity(data: Datasets): Reading {
  const cn = dataset(data, 'cn-market-data')
  const ratioAll = historyAll(seriesBlock(cn, 'cnMarginRatio'))
  const last = latest(ratioAll)
  if (!last) {
    return insufficient(
      'liquidity',
      '融资余额占流通市值暂缺，无法判断杠杆位置。',
      '待两融占比序列恢复后再核拥挤度。',
    )
  }
  const view = percentileView(ratioAll, last[1])
  const state = !view.enough
    ? SAMPLE_THIN
    : view.band === '低' ? '杠杆偏低' : view.band === '高' ? '杠杆偏高' : '杠杆中性'
  const metrics: Metric[] = []
  const ratioM = metric({
    label: '融资余额÷流通市值',
    unit: '%',
    points: ratioAll,
    source: '东方财富',
    url: 'https://data.eastmoney.com/rzrq/total.html',
    frequency: '日',
    note: '沪深北融资余额占三地流通市值的比例。最多展示最近 120 个读数，分位按全样本。',
  })
  if (ratioM) metrics.push(ratioM)

  const amount = historyAll(seriesBlock(cn, 'cnAmount'))
  const amountM = metric({
    label: '两市成交额',
    unit: '亿元',
    points: amount,
    source: '东方财富',
    url: 'https://quote.eastmoney.com/zs000001.html',
    frequency: '日',
    note: '沪深成交额，衡量交投活跃度。',
  })
  if (amountM && metrics.length < 3) metrics.push(amountM)

  const bal = historyAll(seriesBlock(cn, 'cnMarginBalance'))
  const balM = metric({
    label: '两融余额',
    unit: '亿元',
    points: bal,
    source: '东方财富',
    url: 'https://data.eastmoney.com/rzrq/total.html',
    frequency: '日',
    note: '融资+融券余额绝对水平。',
  })
  if (balM && metrics.length < 3) metrics.push(balM)

  return reading(
    'liquidity',
    state,
    `融资余额占流通市值 ${last[1].toFixed(2)}%（${last[0]}），${pctPhrase(view)}。`,
    '若占比跌破近一年低分位或成交额持续萎缩，需复核杠杆拥挤度。',
    metrics,
  )
}

function cnEarnings(data: Datasets): Reading {
  const cn = dataset(data, 'cn-market-data')
  const epsSeries = seriesBlock(cn, 'cnCsi300EpsYoy')
  const epsAll = historyAll(epsSeries)
  const last = latest(epsAll)
  if (!last) {
    return insufficient(
      'earnings',
      '沪深300每股盈利同比暂缺，无法判断盈利方向。',
      '待指数盈利同比序列恢复后再核扩张或下行。',
    )
  }
  const state = last[1] > 0.5 ? '盈利扩张' : last[1] < -0.5 ? '盈利下行' : '盈利走平'
  const metrics: Metric[] = []
  const url = typeof epsSeries?.source === 'string' && epsSeries.source.startsWith('http')
    ? epsSeries.source
    : 'https://legulegu.com/stockdata/hs300-ttm-lyr'
  const epsM = metric({
    label: '沪深300盈利同比',
    unit: '%',
    points: epsAll,
    source: '乐咕乐股',
    url,
    frequency: mapFreq(epsSeries?.frequency) ?? '月',
    note: '指数点位÷滚动PE反推过去12个月EPS同比。',
  })
  if (epsM) metrics.push(epsM)

  const roe = historyAll(seriesBlock(cn, 'cnCsi300Roe'))
  const roeM = metric({
    label: '沪深300 ROE',
    unit: '%',
    points: roe,
    source: '乐咕乐股',
    frequency: '月',
    note: '净资产收益率，辅助盈利质量。',
  })
  if (roeM && metrics.length < 3) metrics.push(roeM)

  return reading(
    'earnings',
    state,
    `沪深300每股盈利同比 ${last[1].toFixed(2)}%（${last[0]}）。`,
    '若同比重新转正或加速下行，按最新月度读数改判。',
    metrics,
  )
}

// —— HK ——

function hkOfficialPe(data: Datasets): { all: Point[]; releasedAt?: string; sourceUrl?: string } {
  const file = dataset(data, 'market-cycle-hk-pe-history')
  if (!file || !Array.isArray(file.rows)) return { all: [] }
  const byDate = new Map<string, number>()
  let releasedAt: string | undefined
  let sourceUrl: string | undefined
  let newest = ''
  let liveNewest = ''
  for (const row of file.rows) {
    if (!isRecord(row)) continue
    const day = calendarDay(row.date)
    if (!day) continue
    const pe = finiteNumber(row.hsi)
    if (pe === null || pe <= 0) continue
    byDate.set(day, pe)
    if (day < newest) continue
    newest = day
    releasedAt = calendarDay(row.publishedAt) ?? undefined
    sourceUrl = typeof row.source === 'string' && row.source.startsWith('https://') ? row.source : undefined
  }
  // 留档文件是冻结的 60 个月月报；其后的月份由每日采集写进 market-cycle-auto，同为恒生官网月末 PE。
  const live = dataset(data, 'market-cycle-auto')
  for (const fact of Array.isArray(live?.facts) ? live.facts : []) {
    if (!isRecord(fact) || fact.metricId !== 'pe' || fact.market !== 'hsi' || fact.kind !== 'observed' || fact.frequency !== 'monthly') continue
    if (typeof fact.source !== 'string' || !fact.source.startsWith('https://www.hsi.com.hk/')) continue
    const day = calendarDay(fact.observationDate)
    const pe = finiteNumber(fact.value)
    if (!day || pe === null || pe <= 0 || day.slice(0, 7) <= newest.slice(0, 7)) continue
    byDate.set(day, pe)
    if (day <= liveNewest) continue
    liveNewest = day
    releasedAt = undefined
    sourceUrl = fact.source
  }
  const all = [...byDate.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  return { all, releasedAt, sourceUrl }
}

function hkValuation(data: Datasets): Reading {
  const { all: history, releasedAt, sourceUrl } = hkOfficialPe(data)
  const {points: all, note} = valuationWindow(history)
  const pe = latest(all)
  if (!pe) {
    return insufficient(
      'valuation',
      '恒指官方月末市盈率暂缺，无法给出估值读数。',
      '待恒生指数公司月末市盈率更新后再核分位。',
    )
  }
  const view = percentileView(all, pe[1])
  const state = !view.enough
    ? SAMPLE_THIN
    : view.band === '低' ? '估值偏低' : view.band === '高' ? '估值偏高' : '估值中性'
  const metrics: Metric[] = []
  const peM = metric({
    label: '恒指官方月末PE',
    unit: '倍',
    points: all,
    source: '恒生指数公司',
    url: sourceUrl ?? 'https://www.hsi.com.hk/',
    frequency: '月',
    note: '恒生指数公司公布的月末市盈率。' + note,
    releasedAt,
  })
  if (peM) metrics.push(peM)

  const idx = dataset(data, 'index-history')
  const indexes = idx && isRecord(idx.indexes) ? idx.indexes : null
  const hsi = indexes && isRecord(indexes.hsi) ? indexes.hsi : null
  const ref = hsi && isRecord(hsi.ref) ? hsi.ref : null
  const third = ref ? collectPoints(ref.points) : []
  const thirdM = metric({
    label: '恒指第三方PE快照',
    unit: '倍',
    points: third,
    source: 'Siblis',
    frequency: '季',
    note: '稀疏季末/月末快照，仅作对照，不作主判。',
  })
  if (thirdM && metrics.length < 3) metrics.push(thirdM)

  return reading(
    'valuation',
    state,
    `恒指官方月末PE ${pe[1].toFixed(2)} 倍（${pe[0]}），${pctPhrase(view)}。`,
    '下期 Monthly Roundup 若PE显著偏离当前分位，按新月末读数重核。',
    metrics,
  )
}

function hkMacro(data: Datasets): Reading {
  const macro = dataset(data, 'macro-hk')
  // 先用目标区间上限：决议次日就变。月均的有效利率次月才出，12 月加了息，月底还会显示「没变」
  const target = seriesBlock(macro, 'fedTarget')
  const useTarget = historyAll(target).length > 0
  const fedSeries = useTarget ? target : seriesBlock(macro, 'fed')
  const fedAll = historyAll(fedSeries)
  const fed = latest(fedAll)
  if (!fed) {
    return insufficient(
      'macro',
      '外部联邦基金利率暂缺，无法描述港股利率环境。',
      '待美联储利率序列恢复后再核外部松紧。',
    )
  }
  const prev = fedAll.length >= 2 ? fedAll[fedAll.length - 2]! : null
  // 美联储利率是港股联系汇率下的外部环境，不是香港本地经济景气。
  const state = !prev ? '仅报读数' : fed[1] < prev[1] - 0.05
    ? '外部利率回落'
    : fed[1] > prev[1] + 0.05
      ? '外部利率抬升'
      : '外部利率平稳'
  const metrics: Metric[] = []
  const fedM = metric({
    label: useTarget ? '美联储利率上限（外部）' : '联邦基金利率（外部）',
    unit: typeof fedSeries?.unit === 'string' && fedSeries.unit ? fedSeries.unit : '%',
    points: fedAll,
    source: 'FRED',
    url: 'https://fred.stlouisfed.org/series/' + (useTarget ? 'DFEDTARU' : 'FEDFUNDS'),
    frequency: '月',
    maxAge: useTarget ? 14 : RATE_MAX_AGE,
    note: (useTarget ? '美联储目标区间上限，每月取最后一天。' : '美国联邦基金利率。') + '港元联系汇率下的外部利率环境，非香港本地经济读数。',
  })
  if (fedM) metrics.push(fedM)

  const hkdAll = historyAll(seriesBlock(macro, 'hkd'))
  const hkdM = metric({
    label: '美元兑港元',
    unit: '港元',
    points: hkdAll,
    source: 'FRED',
    url: 'https://fred.stlouisfed.org/series/DEXHKUS',
    frequency: '日',
    maxAge: WEEKLY_FX_MAX_AGE,
    note: '联系汇率区间约7.75–7.85。本地汇价锚。',
  })
  if (hkdM && metrics.length < 3) metrics.push(hkdM)

  const ddAll = historyAll(seriesBlock(macro, 'hsiDd'))
  const ddM = metric({
    label: '恒指十年高点回撤',
    unit: '%',
    points: ddAll,
    source: '雅虎财经',
    frequency: '周',
    note: '距近十年周收盘最高点回撤，辅助市场位置，非宏观景气。',
  })
  if (ddM && metrics.length < 3) metrics.push(ddM)

  return reading(
    'macro',
    state,
    `${useTarget ? '美联储利率上限' : '外部联邦基金利率'} ${fed[1].toFixed(2)}%（${fed[0]}）${prev ? `，前值 ${prev[1].toFixed(2)}%` : ''}。这项指标只反映港股面对的外部利率环境。`,
    '若FOMC再次降息或加息，按新的外部利率水平改判。本地景气需另看香港数据。',
    metrics,
  )
}

/** 南向完整自然月净买入（亿港元）。源定义只含已走完月份。 */
function hkSouthMonthlyAll(data: Datasets): Point[] {
  const file = dataset(data, 'cycle-hk-south')
  if (!file || !Array.isArray(file.months)) return []
  const byDate = new Map<string, number>()
  for (const row of file.months) {
    if (!isRecord(row)) continue
    const day = calendarDay(row.lastDate)
    if (!day) continue
    const net = finiteNumber(row.net)
    if (net === null) continue
    byDate.set(day, net)
  }
  return [...byDate.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
}

function hkLiquidity(data: Datasets): Reading {
  const southAll = hkSouthMonthlyAll(data)
  const last = latest(southAll)
  if (!last) {
    return insufficient(
      'liquidity',
      '南向资金完整月净买入暂缺，无法判断资金流向。',
      '待港股通完整自然月汇总后再核流入或流出。',
    )
  }
  const state = last[1] > 0 ? '南向净流入' : last[1] < 0 ? '南向净流出' : '南向持平'
  const metrics: Metric[] = []
  const southM = metric({
    label: '南向完整月净买入',
    unit: '亿港元',
    points: southAll,
    source: '东方财富',
    url: 'https://data.eastmoney.com/hsgt/hsgtNetFlow.html',
    frequency: '月',
    note: '港股通沪深合计。只含已走完自然月。金额为亿港元。',
  })
  if (southM) metrics.push(southM)

  const macro = dataset(data, 'macro-hk')
  const rolling = historyAll(seriesBlock(macro, 'south'))
  const rollingM = metric({
    label: '南向近20日净买入',
    unit: '亿元人民币',
    points: rolling,
    source: '东方财富',
    frequency: '日',
    note: '近20个交易日净买入合计，单位为亿元人民币（非港元），短窗辅助，与完整月港元口径不同。',
  })
  if (rollingM && metrics.length < 3) metrics.push(rollingM)

  const mc = dataset(data, 'market-cycle')
  const markets = mc && isRecord(mc.markets) ? mc.markets : null
  const hsi = markets && isRecord(markets.hsi) ? markets.hsi : null
  const weekVol: Point[] = []
  if (hsi && Array.isArray(hsi.week)) {
    for (const bar of hsi.week) {
      if (!isRecord(bar)) continue
      const day = calendarDay(bar.date)
      if (!day) continue
      const vol = finiteNumber(bar.volume)
      if (vol === null) continue
      weekVol.push([day, vol])
    }
  }
  const volM = metric({
    label: '恒指周成交量',
    unit: '股',
    points: weekVol,
    source: '腾讯证券',
    frequency: '周',
    note: '恒指周线成交量，衡量交投，不作资金流向主判。',
  })
  if (volM && metrics.length < 3) metrics.push(volM)

  return reading(
    'liquidity',
    state,
    `南向完整自然月净买入 ${last[1].toFixed(1)} 亿港元（截至 ${last[0]}）。只统计已走完月份。`,
    '下一完整自然月若净买入由正转负或反向，按新月度港元汇总改判。',
    metrics,
  )
}

function hkEarnings(): Reading {
  return insufficient(
    'earnings',
    '港股恒指缺少与A股可比的指数盈利同比，本维留空。',
    '若后续有口径可核的恒指官方盈利增速，再填主指标。',
  )
}

/**
 * A股（沪深300）/ 港股（恒指）四维读数。纯函数，不抛错。缺源或坏格式 → 资料不足。
 */
export function asiaReadings(market: 'cn' | 'hk', data: Datasets): Reading[] {
  try {
    if (market === 'cn') {
      return [cnValuation(data), cnMacro(data), cnLiquidity(data), cnEarnings(data)]
    }
    return [hkValuation(data), hkMacro(data), hkLiquidity(data), hkEarnings()]
  } catch {
    return [
      insufficient('valuation', '估值维解析失败，暂不可用。', '请重新载入原始数据后再试。'),
      insufficient('macro', '宏观维解析失败，暂不可用。', '请重新载入原始数据后再试。'),
      insufficient('liquidity', '流动性维解析失败，暂不可用。', '请重新载入原始数据后再试。'),
      insufficient('earnings', '盈利维解析失败，暂不可用。', '请重新载入原始数据后再试。'),
    ]
  }
}
