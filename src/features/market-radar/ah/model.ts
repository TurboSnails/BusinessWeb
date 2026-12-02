// A股 / 港股雷达：把牛熊周期面板（src/features/market-cycle）的六维结果整理成雷达页的展示行。
// 只展示、未经检验，不改变仓位。判定全部沿用 market-cycle 的 evaluate / automaticRows，这里不改任何规则。
import { evaluate, DIMENSION_RULES, MARKETS, SIGNAL_LABEL, STATE_RULES, type CycleSnapshot, type Evidence, type MacroContext, type ManualDimension, type Market, type Observation, type Signal } from '../../market-cycle/engine'
import { automaticRows, humanizeDetail, type AutomaticSnapshot, type BreadthSnapshot } from '../../market-cycle/automation'

export type AhRadarMarket = 'cn' | 'hk'
export type AhIndex = 'csi300' | 'hsi' | 'hstech'

/** 每个雷达市场下的指数；第一个是默认显示的。 */
export const AH_INDEXES: Record<AhRadarMarket, AhIndex[]> = { cn: ['csi300'], hk: ['hsi', 'hstech'] }

export const DIMENSION_ORDER = ['valuation', 'funding', 'breadth', 'macro', 'technical', 'overseas'] as const
export type AhDimensionId = typeof DIMENSION_ORDER[number]
export const DIMENSION_SHORT: Record<AhDimensionId, string> = {
  valuation: '估值', funding: '资金', breadth: '宽度', macro: '宏观', technical: '技术', overseas: '海外',
}

/** 牛熊周期面板读的数据文件，载入失败的记在 failed 里；缺哪份，对应维度就显示数据不足。 */
export interface CycleInputs {
  snapshot: CycleSnapshot | null
  cn: MacroContext | null
  us: MacroContext | null
  automatic: AutomaticSnapshot | null
  breadth: BreadthSnapshot | null
  /** 恒生官方月末 PE 原始月报留档的第一个月末（market-cycle-hk-pe-history.json） */
  hkPeStart: string | null
  failed: string[]
}

export const EMPTY_INPUTS: CycleInputs = { snapshot: null, cn: null, us: null, automatic: null, breadth: null, hkPeStart: null, failed: [] }

/** 早于这一天就算「历史够长」；从这天以后才开始的序列在页面上标「历史很短」。 */
export const RECENT_FROM = '2025-01-01'

export interface CoverageItem {
  label: string
  /** 这条序列在本站最早的日期；null = 没读到 */
  since: string | null
  /** since 在 2025 年以后 */
  recent: boolean
  note: string
}

export interface AhDimensionRow {
  id: AhDimensionId
  short: string
  name: string
  signal: Signal
  vote: string
  headline: string
  detail: string
  rule: string
  observed: string | null
  source: string | null
  coverage: CoverageItem[]
}

export interface AhIndexView {
  market: AhIndex
  label: string
  state: string
  stateRule: string
  counts: { valid: number; bottom: number; positive: number; risk: number; missing: number }
  latest: string | null
  rows: AhDimensionRow[]
  recentCount: number
  missingCoverage: number
}

const INDEX_NAME: Record<AhIndex, string> = { csi300: '沪深300', hsi: '恒生指数', hstech: '恒生科技指数' }

export function indexLabel(market: AhIndex): string {
  return MARKETS.find(m => m.id === market)?.label ?? INDEX_NAME[market]
}

export const beijingToday = (): string => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' })

const DATE = /^\d{4}-\d{2}-\d{2}$/

function item(label: string, since: string | null | undefined, note: string): CoverageItem {
  const s = since && DATE.test(since) ? since : null
  return { label, since: s, recent: !!s && s >= RECENT_FROM, note }
}

function factSince(auto: AutomaticSnapshot | null, market: Market | 'all', metricId: string): string | null {
  const dates = (auto?.facts ?? []).filter(f => f.metricId === metricId && f.market === market).map(f => f.observationDate).sort()
  return dates[0] ?? null
}

function seriesSince(ctx: MacroContext | null, key: string): string | null {
  const s = ctx?.series[key]
  const firsts = [s?.long?.[0]?.[0], s?.history?.[0]?.[0]].filter((d): d is string => !!d && DATE.test(d)).sort()
  return firsts[0] ?? null
}

const ARCHIVE_NOTE = '本站从这天起才开始存档，更早的读数没有存下来。'

/** 各维度用到的序列从哪天开始有。 */
export function coverageFor(id: AhDimensionId, market: AhIndex, inputs: CycleInputs): CoverageItem[] {
  const { automatic, snapshot, cn, us, breadth } = inputs
  const name = INDEX_NAME[market]
  switch (id) {
    case 'valuation':
      return market === 'csi300'
        ? [item('沪深300 股债利差标准分（ERP）', factSince(automatic, market, 'erp_z'), `${ARCHIVE_NOTE}每天的标准分用近 5 年的 PE 与国债利率算（中证官方 PE 自 2011 年起有）。`)]
        : [
          item(`${name}官方月末 PE`, inputs.hkPeStart, '恒生公司月报原值，按月一个数；分位只用最近 60 个月。'),
          item('PE 五年分位', factSince(automatic, market, 'pe_official_5y_percentile'), ARCHIVE_NOTE),
        ]
    case 'funding':
      return market === 'csi300'
        ? [
          item('融资买入占成交额', factSince(automatic, market, 'financing_buy_ratio_pct'), ARCHIVE_NOTE),
          item('成交额 ÷ 前 52 周日均', factSince(automatic, market, 'turnover_ratio_52w'), ARCHIVE_NOTE),
        ]
        : [
          item(`${name}成交额 ÷ 前 52 周日均`, factSince(automatic, market, 'turnover_ratio_52w'), ARCHIVE_NOTE),
          item('南向资金近 20 日净买入', factSince(automatic, 'all', 'hk_south_20d'), `${ARCHIVE_NOTE}南向是全港股的数，不代表这个指数。`),
        ]
    case 'breadth':
      return [item('站上 200 日线的成分股占比', breadth?.markets?.[market]?.observationDate, '只有最新一期和 4 周前的对照，没有更早的历史。')]
    case 'macro': {
      const first = (cn?.series.m1m2?.history ?? []).map(([d]) => d).filter(d => DATE.test(d) && d >= '2025-01-01').sort()[0]
      return [item('M1−M2（2025 年新口径）', first, '2025 年起 M1 统计口径改了，不跟旧数据拼接，所以只从 2025 年算起。')]
    }
    case 'technical': {
      const price = snapshot?.markets[market]
      const note = market === 'hstech' ? '恒生科技指数 2020 年 7 月才发布。' : '用已经走完的周 / 月 K 线算均线、RSI 和 MACD。'
      return [item(`${name}周线`, price?.week[0]?.date, note), item(`${name}月线`, price?.month[0]?.date, note)]
    }
    case 'overseas':
      return [
        item('VIX 恐慌指数', seriesSince(us, 'vix'), '美国数据，三个市场共用。'),
        item('美债 10 年利率', seriesSince(us, 'tenYear'), '美国数据，三个市场共用。'),
      ]
  }
}

/** 与牛熊周期面板同样的两步：先算技术（是否创新高），再带上自动采集的估值 / 资金 / 宽度。 */
export function assessIndex(market: AhIndex, inputs: CycleInputs, asOf: string, manual: Partial<Record<ManualDimension, Observation>> = {}): ReturnType<typeof evaluate> {
  const price = inputs.snapshot?.markets[market]
  const base = evaluate(market, price, manual, inputs.cn, inputs.us, asOf)
  const collected = automaticRows(market, inputs.automatic, inputs.breadth, asOf, base.newHigh)
  return evaluate(market, price, manual, inputs.cn, inputs.us, asOf, collected)
}

function splitDetail(text: string): [string, string] {
  const i = text.indexOf('。')
  return i < 0 ? [text, ''] : [text.slice(0, i), text.slice(i + 1).trim()]
}

const clean = (text: string): string => humanizeDetail(text.replace(/^自动 · /, '')).trim()

export function voteLabel(row: Pick<Evidence, 'available' | 'signal' | 'pendingReason'>): string {
  const signal: Signal = row.available ? row.signal : 'missing'
  if (signal !== 'missing') return SIGNAL_LABEL[signal]
  return row.pendingReason ? `${SIGNAL_LABEL.missing} · ${row.pendingReason}` : SIGNAL_LABEL.missing
}

export function toDimensionRow(row: Evidence, market: AhIndex, inputs: CycleInputs): AhDimensionRow | null {
  if (!(DIMENSION_ORDER as readonly string[]).includes(row.id)) return null
  const id = row.id as AhDimensionId
  const [first, rest] = splitDetail(row.detail)
  return {
    id,
    short: DIMENSION_SHORT[id],
    name: row.name,
    signal: row.available ? row.signal : 'missing',
    vote: voteLabel(row),
    headline: clean(row.headline ?? first),
    detail: clean(row.headline ? row.detail : rest),
    rule: DIMENSION_RULES[id]?.(market) ?? '',
    observed: row.date && row.date.trim() ? row.date : null,
    source: row.source && /^https?:\/\//.test(row.source) ? row.source : null,
    coverage: coverageFor(id, market, inputs),
  }
}

export function buildIndexView(market: AhIndex, inputs: CycleInputs, asOf: string, manual: Partial<Record<ManualDimension, Observation>> = {}): AhIndexView {
  const result = assessIndex(market, inputs, asOf, manual)
  const rows = DIMENSION_ORDER
    .map(id => result.rows.find(r => r.id === id))
    .map(r => r ? toDimensionRow(r, market, inputs) : null)
    .filter((r): r is AhDimensionRow => r !== null)
  const { state, valid, bottom, positive, risk } = result.summary
  const latest = result.rows
    .flatMap(r => r.available && r.date ? r.date.split(' / ') : [])
    .filter(d => DATE.test(d) && d <= asOf)
    .sort()
    .at(-1) ?? null
  const coverage = rows.flatMap(r => r.coverage)
  return {
    market,
    label: indexLabel(market),
    state,
    stateRule: STATE_RULES.find(r => r.state === state)?.rule ?? '',
    counts: { valid, bottom, positive, risk, missing: DIMENSION_ORDER.length - valid },
    latest,
    rows,
    recentCount: coverage.filter(c => c.recent).length,
    missingCoverage: coverage.filter(c => c.since === null).length,
  }
}
