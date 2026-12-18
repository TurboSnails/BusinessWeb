import type { Datasets, Metric, Point, Reading } from './types'
import { normalizeDate, parsePoints, usReadings } from './us'

const MAX_POINTS = 120
const METHOD = '纳指100成分股市值加权调和平均（总市值÷对应盈利，多类股只计一次，亏损按负盈利计入）'

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

function asFile(data: Datasets, key: string): Record<string, unknown> | null {
  const v = data[key]
  return isRecord(v) ? v : null
}

function finiteNumber(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined
}

function ndxIndex(data: Datasets): Record<string, unknown> | null {
  const file = asFile(data, 'index-history')
  if (!file || !isRecord(file.indexes)) return null
  const ndx = file.indexes.ndx
  return isRecord(ndx) ? ndx : null
}

function ndxAgg(ndx: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!ndx || !isRecord(ndx.agg)) return null
  return ndx.agg
}

function joinObs(parts: string[]): string {
  return `${parts.filter(Boolean).join('。')}。`.replace(/。。+/g, '。')
}

function takeMetrics(...items: Array<Metric | null>): Metric[] {
  return items.filter((m): m is Metric => m !== null).slice(0, 3)
}

function emptyReading(id: Reading['id'], to: string, observation: string, counter: string): Reading {
  return { id, state: '资料不足', observation, counter, to, metrics: [] }
}

function pctCovered(v: unknown): string | null {
  const n = finiteNumber(v)
  if (n === null || n < 0) return null
  return `${(n <= 1 ? n * 100 : n).toFixed(0)}%`
}

/** 滚动PE：仅用 agg.ttm + agg.date（与远期分开的读数）。 */
function rollingMetric(agg: Record<string, unknown>): Metric | null {
  const date = normalizeDate(agg.date)
  const ttm = finiteNumber(agg.ttm)
  if (!date || ttm === null || ttm <= 0) return null
  const covered = pctCovered(agg.ttmCovered)
  const got = finiteNumber(agg.got)
  const total = finiteNumber(agg.total)
  const coverBit = covered ? `有效市值覆盖${covered}` : '覆盖率未披露'
  const countBit = got !== null && total !== null ? `${got}/${total}只成分` : ''
  return {
    label: '纳指 100 滚动PE',
    unit: '倍',
    points: [[date, ttm]],
    source: '指数估值 · 纳指 100 成分汇总',
    frequency: '日',
    note: `${METHOD}。滚动TTM。${coverBit}${countBit ? `，${countBit}` : ''}`,
  }
}

/**
 * 远期PE：优先 ndx.fpe 月点（与滚动独立时标），并并入 agg.fwd@agg.date。
 * fpeSource=members 时与 agg 同口径。
 */
function forwardMetric(ndx: Record<string, unknown>, agg: Record<string, unknown>): Metric | null {
  const aggDate = normalizeDate(agg.date)
  const byDate = new Map<string, number>()
  if (ndx.fpeSource === 'members') {
    for (const [d, v] of parsePoints(ndx.fpe, MAX_POINTS)) if (v > 0 && (!aggDate || d.slice(0,7) < aggDate.slice(0,7))) byDate.set(d, v)
  }
  const fwd = finiteNumber(agg.fwd)
  if (aggDate && fwd !== null && fwd > 0) byDate.set(aggDate, fwd)
  const points = [...byDate.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(-MAX_POINTS)
    .map(([d, v]) => [d, v] as Point)
  if (!points.length) return null
  const covered = pctCovered(agg.fwdCovered)
  const count = finiteNumber(agg.fwdCount)
  const losers = finiteNumber(agg.fwdLosers)
  const bits = [
    METHOD,
    '远期一致预期',
    covered ? `有效市值覆盖${covered}` : '',
    count !== null ? `${count}只计入` : '',
    losers !== null ? `预期亏损${losers}只` : '',
  ].filter(Boolean)
  return {
    label: '纳指100远期PE',
    unit: '倍',
    points,
    source: '指数估值 · 纳指 100 成分汇总',
    frequency: points.length > 1 ? '月' : '日',
    note: bits.join('，'),
  }
}

const HOM_URL = 'https://historyofmarket.com/'
const HOM_SOURCE = 'History of Market（CC BY 4.0）'
const YEAR_END_MIN = 15
const HIGH = 0.8
const LOW = 0.2

function homPoints(ref: unknown): Point[] {
  return isRecord(ref) ? parsePoints(ref.points, MAX_POINTS).filter(p => p[1] > 0) : []
}

/** HoM 按成分股每日计算的滚动 PE，周末值，自 2026-05 起。 */
function homTrailingMetric(ndx: Record<string, unknown>): Metric | null {
  const points = homPoints(ndx.refTrailing)
  if (!points.length) return null
  const covered = isRecord(ndx.refTrailing) ? pctCovered(ndx.refTrailing.coverage) : null
  return {
    label: '纳指100滚动PE', unit: '倍', points, frequency: '周', url: HOM_URL,
    source: HOM_SOURCE + ' · 纳指 100 成分汇总',
    note: '100 只成分股按市值加权，总价格除以过去 12 个月盈利，每周取最后一个交易日。' +
      (covered ? '最新盈利覆盖 ' + covered + ' 权重。' : '') + '站方自 2026-05-11 起计算，没有更早历史。',
  }
}

/** HoM 自算 FY1/FY2 混合远期 PE（refOwn），周末值，自 2026-08 起。 */
function homForwardMetric(ndx: Record<string, unknown>): Metric | null {
  const points = homPoints(ndx.refOwn)
  if (!points.length) return null
  return {
    label: '纳指100远期PE', unit: '倍', points, frequency: '周', url: HOM_URL,
    source: HOM_SOURCE + ' · 自算远期 PE',
    note: '未来 12 个月一致预期盈利，按今明两个财年混合，并按 ETF 公布持仓加权。每周取最后一个交易日，自 2026-08-05 起。',
  }
}

/** 2002 年起每年年末的远期 PE，终端一致预期口径。 */
function yearEndMetric(ndx: Record<string, unknown>): Metric | null {
  const points = homPoints(ndx.fpeYearEnd)
  if (!points.length) return null
  return {
    label: '纳指100年末远期PE', unit: '倍', points, frequency: '年', url: HOM_URL,
    source: HOM_SOURCE + ' · 估值驱动拆解',
    note: '每年最后一个交易日的 12 个月远期 PE，采用终端一致预期口径。它与周度远期 PE 来源不同，站方称两者相差在 3% 以内，因此不拼接成一条线。2005、2006 年缺数。',
  }
}

/** 纳指与标普同一来源、同一口径、同一周的远期 PE 之比。 */
function relativeMetric(data: Datasets, ndx: Record<string, unknown>): Metric | null {
  const file = asFile(data, 'index-history')
  const spx = file && isRecord(file.indexes) && isRecord(file.indexes.spx) ? file.indexes.spx : null
  const base = new Map(spx ? homPoints(spx.refOwn) : [])
  const points = homPoints(ndx.refOwn).flatMap(([d, v]): Point[] => {
    const b = base.get(d)
    return b ? [[d, Math.round(v / b * 1000) / 1000]] : []
  })
  if (!points.length) return null
  return {
    label: '纳指相对标普远期PE', unit: '倍', points, frequency: '周', url: HOM_URL,
    source: HOM_SOURCE + ' · 自算远期 PE',
    note: '同一周纳指 100 与标普 500 远期 PE 之比，两者都用站方自算的同一口径。大于 1 表示纳指更贵。',
  }
}

const band = (p: number) => p >= HIGH ? '偏高' : p <= LOW ? '偏低' : '中性'
const share = (xs: Point[], v: number) => xs.filter(p => p[1] <= v).length / xs.length

/** 当前远期 PE 在年末样本里的分位；口径差 ±3% 改变档位时不下结论。 */
function yearEndRank(current: number, years: Point[]) {
  if (years.length < YEAR_END_MIN) return null
  const pct = share(years, current)
  const robust = band(share(years, current * 0.97)) === band(pct) && band(share(years, current * 1.03)) === band(pct)
  return { pct, robust }
}

function ownCheck(agg: Record<string, unknown> | null): string {
  const date = agg && normalizeDate(agg.date)
  if (!agg || !date) return ''
  const bits = [['滚动', agg.ttm], ['远期', agg.fwd], ['远期中位', agg.medianFwd]]
    .flatMap(([name, v]) => { const n = finiteNumber(v); return n !== null && n > 0 ? [name + ' ' + n.toFixed(1) + '倍'] : [] })
  return bits.length ? '本站按成分股另算（' + date + '）：' + bits.join('、') + '，与上面口径不同，仅作核对' : ''
}

function valuationReading(data: Datasets): Reading {
  const to = '/invest/index-valuation'
  const ndx = ndxIndex(data)
  const agg = ndxAgg(ndx)
  if (!ndx || (!agg && !ndx.refTrailing)) {
    return emptyReading('valuation', to, '缺纳指100成分估值汇总，不作估值判断。', '待指数成分滚动与远期PE汇总恢复后再读。')
  }
  const rolling = homTrailingMetric(ndx) ?? (agg && rollingMetric(agg))
  if (!rolling) {
    return {
      id: 'valuation',
      state: '资料不足',
      observation: '缺纳指100滚动PE主读数，不以远期PE顶替。',
      counter: '待成分滚动PE恢复有效观测后再读。',
      to,
      metrics: [],
    }
  }
  const forward = homForwardMetric(ndx) ?? (agg && forwardMetric(ndx, agg))
  const years = yearEndMetric(ndx)
  const relative = relativeMetric(data, ndx)
  const rLast = rolling.points.at(-1)!
  const fLast = forward?.points.at(-1)
  const relLast = relative?.points.at(-1)
  const rank = fLast && years ? yearEndRank(fLast[1], years.points) : null
  const state = !rank ? '仅报读数' : !rank.robust ? '接近分界' : '估值' + band(rank.pct)
  const yearsText = years && rank
    ? `远期PE不高于 ${years.points[0]![0].slice(0, 4)}–${years.points.at(-1)![0].slice(0, 4)} 年 ${years.points.length} 个年末读数中的 ${Math.round(rank.pct * years.points.length)} 个，分位约 ${Math.round(rank.pct * 100)}%` +
      (rank.robust ? '' : '。年末读数与周度远期PE口径相差约 3%，按此误差上下浮动会跨过 20% 或 80% 分界，暂不定档')
    : ''

  return {
    id: 'valuation',
    state,
    observation: joinObs([
      `纳指100滚动PE ${rLast[1].toFixed(1)}倍（${rLast[0]}）`,
      fLast ? `远期PE ${fLast[1].toFixed(1)}倍（${fLast[0]}）` : '',
      yearsText,
      relLast ? `同口径下纳指远期PE是标普500的 ${relLast[1].toFixed(2)} 倍（${relLast[0]}）` : '',
      ownCheck(agg),
    ]),
    counter: rank
      ? '分位≥80%记偏高、≤20%记偏低。年末样本只有一年一个点，且与周度读数口径不同。滚动PE自 2026-05 才有记录，样本变长后再用它复核。'
      : '滚动与远期PE的历史样本都不足，暂不判断贵贱。先核对两项读数的日期和覆盖率。',
    to,
    metrics: [rolling, forward, years, relative].filter((m): m is Metric => !!m),
  }
}

function seriesOfUs(data: Datasets, key: string): Record<string, unknown> | null {
  const file = asFile(data, 'us-market-data')
  if (!file || !isRecord(file.series)) return null
  const s = file.series[key]
  return isRecord(s) ? s : null
}

function cftcMetric(series: Record<string, unknown> | null, label: string, note: string): Metric | null {
  if (!series) return null
  const points = parsePoints(series.history, MAX_POINTS)
  if (!points.length) return null
  const raw = str(series.source)
  const m: Metric = {
    label,
    unit: str(series.unit) || '%',
    points,
    source: 'CFTC',
    frequency: '周',
    note,
  }
  if (raw && /^https?:\/\//i.test(raw)) m.url = raw
  return m
}

function liquidityReading(data: Datasets): Reading {
  const to = '/monitor?tab=us-market&view=liquidity'
  const lev = cftcMetric(
    seriesOfUs(data, 'cftcNdxLev'),
    'CFTC纳指杠杆净仓',
    '杠杆基金纳指100期货净仓占未平仓比重',
  )
  const asset = cftcMetric(
    seriesOfUs(data, 'cftcNdxAsset'),
    'CFTC纳指资管净仓',
    '资管机构纳指100期货净仓占未平仓比重',
  )
  if (!lev) {
    return {
      id: 'liquidity',
      state: '资料不足',
      observation: '缺纳指杠杆基金净仓主序列，不作仓位方向判断。',
      counter: '待纳指期货持仓恢复有效观测后再读。',
      to,
      metrics: [],
    }
  }
  const last = lev.points[lev.points.length - 1]!
  const v = last[1]
  const state = v > 0 ? '杠杆净多' : v < 0 ? '杠杆净空' : '杠杆为零'
  const aLast = asset?.points[asset.points.length - 1]
  return {
    id: 'liquidity',
    state,
    observation: joinObs([
      `CFTC纳指杠杆基金净仓 ${v.toFixed(2)}%（${last[0]}）`,
      aLast ? `资管净仓 ${aLast[1].toFixed(2)}%（${aLast[0]}）` : '',
    ]),
    counter: v > 0
      ? '若杠杆净仓转负或为零，则杠杆净多需复核。'
      : v < 0
        ? '若杠杆净仓转正或为零，则杠杆净空需复核。'
        : '若杠杆净仓离开零，则杠杆为零需复核。',
    to,
    metrics: takeMetrics(lev, asset),
  }
}

function macroReading(data: Datasets): Reading {
  try {
    const row = usReadings(data).find(r => r.id === 'macro')
    if (row) return row
  } catch {
    /* fall through */
  }
  return emptyReading('macro', '/invest/macro-posture', '宏观读数不可用。', '待宏观数据恢复后再读。')
}

function earningsReading(_data: Datasets): Reading {
  // 项目内无纳指100指数级盈利同比/EPS序列（us-market-data 仅有标普 FactSet；
  // index-history.ndx 有估值无盈利增速；us-market-slices.ndx 无 earnings 字段）。
  // 严禁用标普盈利冒充。
  return {
    id: 'earnings',
    state: '资料不足',
    observation: '站内尚无纳指100指数级盈利同比或EPS序列，不作盈利方向判断，不用标普口径顶替。',
    counter: '可在财报日历逐家查看披露情况。近 90 天内至少有 5 家可比公司时展示盈利超预期样本。',
    to: '/invest/index-valuation',
    metrics: [],
  }
}

/** 纳指100 / QQQ 四维读数。纯函数，不 throw。 */
export function qqqReadings(data: Datasets): Reading[] {
  try {
    return [
      valuationReading(data),
      macroReading(data),
      liquidityReading(data),
      earningsReading(data),
    ]
  } catch {
    return [
      emptyReading('valuation', '/invest/index-valuation', '纳指估值解析失败。', '修复数据后再读。'),
      emptyReading('macro', '/invest/macro-posture', '宏观解析失败。', '修复数据后再读。'),
      emptyReading('liquidity', '/monitor?tab=us-market&view=liquidity', '纳指流动性解析失败。', '修复数据后再读。'),
      emptyReading('earnings', '/invest/index-valuation', '纳指盈利解析失败。', '修复数据后再读。'),
    ]
  }
}
