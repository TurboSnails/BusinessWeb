// 组合视图：按定价币种 / 市场 / 行业看投资资产（配置类别 + 研究持仓；应急备用金不算）。
// 人民币市值以 mark 为准（可经原币×汇率表折算后写入）；敞口只是把同一批人民币金额换个维度分组。
// 来源优先级：本人标注 → 研究持仓的交易地 / 公司索引行业 → 按类别名推断 → 未标注。推断与未标注都在页面上写明。
import { matchRiskAsset, type RiskAssetId } from '../plan/riskContribution'
import { alignOwnSeries, runAllStressScenarios, runStressScenario, type OwnSeries, type StressResult } from '../plan/stressTest'
import { STRESS_SCENARIOS } from '../../data/stressScenarios'
import { classifyAllocation } from './equityShare'
import { BETA_CONSERVATIVE_HSTECH, estimateBeta, scaleByBeta, type StockBeta } from './exposureBeta'
import { pnlCnyFen, selectHoldingPnl, type HoldingPnlView } from './holdingMath'
import { yuanToFen } from './money'
import type {
  Allocation,
  CandidateRefMarket,
  Day,
  ExposureCurrency,
  ExposureMarket,
  Holding,
  Mark,
  PlanDocument,
  ResearchPosition,
  Venue,
} from './types'

export const CURRENCY_LABEL: Record<ExposureCurrency, string> = {
  CNY: '人民币',
  USD: '美元',
  HKD: '港币',
  XAU: '黄金（美元定价）',
  OTHER: '其他外币',
}

export const MARKET_LABEL: Record<ExposureMarket, string> = {
  cn: '中国内地',
  hk: '中国香港',
  us: '美国',
  other: '其他 / 全球',
}

export type ExposureSource = 'manual' | 'instrument' | 'name' | 'unknown' | 'company'
export const SOURCE_LABEL: Record<ExposureSource, string> = {
  manual: '本人标注',
  instrument: '按证券交易地',
  name: '按名称推断',
  company: '按公司库行业',
  unknown: '未标注',
}

/** 公司索引行业查找：键为 `market:code`（与候选池一致，含 ndx/adr） */
export type SectorLookup = ReadonlyMap<string, string>

export const SECTOR_BROAD = '宽基 / 未分行业'
export const SECTOR_NON_EQUITY = '非股票'

export const candidateVenue = (market: CandidateRefMarket): Venue => (market === 'cn' ? 'cn' : market === 'hk' ? 'hk' : 'us')

const refKey = (ref: { market: string; code: string } | null | undefined): string | null =>
  ref ? `${ref.market}:${ref.code}` : null

const VENUE_EXPOSURE: Record<Venue, { currency: ExposureCurrency; market: ExposureMarket }> = {
  cn: { currency: 'CNY', market: 'cn' },
  hk: { currency: 'HKD', market: 'hk' },
  us: { currency: 'USD', market: 'us' },
}

// 先查这几条（matchRiskAsset 会把「美债」当境内债券、认不出纳指），再退回风险透视的资产表
const NAME_RULES: { re: RegExp; currency: ExposureCurrency; market: ExposureMarket }[] = [
  { re: /黄金|金ETF|Gold/i, currency: 'XAU', market: 'other' },
  { re: /美债|美国国债|美元债|美元货币/, currency: 'USD', market: 'us' },
  { re: /纳指|纳斯达克|标普|道琼斯|美股|S&P|SPX|NDX|QQQ/i, currency: 'USD', market: 'us' },
  { re: /恒生|恒科|港股|H股|港币/, currency: 'HKD', market: 'hk' },
  { re: /日经|日本|德国|欧洲|印度|越南|全球|MSCI/i, currency: 'OTHER', market: 'other' },
]

const ASSET_EXPOSURE: Record<RiskAssetId, { currency: ExposureCurrency; market: ExposureMarket }> = {
  dividend: { currency: 'CNY', market: 'cn' },
  bond: { currency: 'CNY', market: 'cn' },
  csi300: { currency: 'CNY', market: 'cn' },
  sp500: { currency: 'USD', market: 'us' },
  hstech: { currency: 'HKD', market: 'hk' },
  gold: { currency: 'XAU', market: 'other' },
}

const CNY_CASH = /现金|存款|货币基金|余额宝|理财|国债|国开|沪深|中证|上证|深证|创业板|科创|A股/

export function inferExposureFromName(label: string): { currency: ExposureCurrency; market: ExposureMarket } | null {
  const text = label.trim()
  if (!text) return null
  for (const r of NAME_RULES) if (r.re.test(text)) return { currency: r.currency, market: r.market }
  const asset = matchRiskAsset(text)
  if (asset) return ASSET_EXPOSURE[asset]
  if (CNY_CASH.test(text)) return { currency: 'CNY', market: 'cn' }
  return null
}

type Row = Pick<Allocation, 'label' | 'exposure'> &
  Partial<Pick<ResearchPosition, 'instrument' | 'candidateRef'>> & { riskTags?: string[]; holding?: Holding | null }

export type ResolvedExposure = {
  currency: ExposureCurrency | null
  market: ExposureMarket | null
  sector: string | null
  currencySource: ExposureSource
  marketSource: ExposureSource
  sectorSource: ExposureSource
}

function inferSectorFromRow(row: Row, lookup?: SectorLookup): { sector: string; source: ExposureSource } | null {
  const key = refKey(row.candidateRef) ?? refKey(row.instrument ? { market: row.instrument.market, code: row.instrument.code } : null)
  if (key && lookup?.has(key)) {
    const sector = lookup.get(key)!.trim()
    if (sector) return { sector: sector.slice(0, 32), source: 'company' }
  }
  // 研究持仓没关联到公司库时，不瞎猜行业
  if (row.instrument || row.candidateRef) return null
  const kind = classifyAllocation(row.label, row.riskTags ?? [])
  if (kind === 'equity') return { sector: SECTOR_BROAD, source: 'name' }
  if (kind === 'defensive') return { sector: SECTOR_NON_EQUITY, source: 'name' }
  return null
}

/** 单行的有效敞口：每个维度各自按「本人标注 → 交易地 / 公司库 → 名称」取第一个有的 */
export function resolveExposure(row: Row, lookup?: SectorLookup): ResolvedExposure {
  const venue = row.instrument?.market ?? (row.candidateRef ? candidateVenue(row.candidateRef.market) : null)
  const byVenue = venue ? VENUE_EXPOSURE[venue] : null
  const byName = inferExposureFromName(row.label)
  const bySector = inferSectorFromRow(row, lookup)
  const pick = <T>(manual: T | null, venueValue: T | undefined, nameValue: T | undefined): [T | null, ExposureSource] => {
    if (manual !== null) return [manual, 'manual']
    if (venueValue !== undefined) return [venueValue, 'instrument']
    if (nameValue !== undefined) return [nameValue, 'name']
    return [null, 'unknown']
  }
  const [currency, currencySource] = pick(row.exposure.currency, byVenue?.currency, byName?.currency)
  const [market, marketSource] = pick(row.exposure.market, byVenue?.market, byName?.market)
  let sector: string | null = null
  let sectorSource: ExposureSource = 'unknown'
  if (row.exposure.sector !== null) {
    sector = row.exposure.sector
    sectorSource = 'manual'
  } else if (bySector) {
    sector = bySector.sector
    sectorSource = bySector.source
  }
  return { currency, market, sector, currencySource, marketSource, sectorSource }
}

export type Bucket<K extends string> = { key: K | 'unknown'; fen: bigint; bps: number; labels: string[] }

export type HoldingRowView = {
  id: string
  label: string
  kind: 'core' | 'research'
  fen: bigint
  mark: Mark
  holding: Holding | null
  pnl: HoldingPnlView
  pnlCnyFen: bigint | null
}

export type ExposureView =
  | { state: 'empty'; reason: string }
  | {
      state: 'ok'
      totalFen: bigint
      byCurrency: Bucket<ExposureCurrency>[]
      byMarket: Bucket<ExposureMarket>[]
      bySector: Bucket<string>[]
      /** 非人民币定价（美元、港币、黄金、其他外币）占全部已记金额的比例；未标注的不算外币 */
      foreignBps: number
      /** 用了推断（交易地、公司库或名称）的行 */
      inferred: string[]
      /** 还没填金额、没计入的行 */
      missingAmount: string[]
      /** 只记了合计、拆不出币种和市场的部分 */
      totalOnly: string[]
      holdings: HoldingRowView[]
      asOf: Day | null
      undated: boolean
    }

type Item = {
  id: string
  label: string
  kind: 'core' | 'research'
  fen: bigint
  mark: Mark
  holding: Holding | null
  exposure: ResolvedExposure | null
}

function fenOf(mark: Mark): bigint | null {
  return mark.value ? yuanToFen(mark.value.amount) : null
}

function bucketize<K extends string>(items: Item[], keyOf: (e: ResolvedExposure) => K | null, order: readonly K[], total: bigint): Bucket<K>[] {
  const map = new Map<K | 'unknown', Bucket<K>>()
  for (const it of items) {
    const key = (it.exposure ? keyOf(it.exposure) : null) ?? 'unknown'
    const b = map.get(key) ?? { key, fen: 0n, bps: 0, labels: [] }
    b.fen += it.fen
    b.labels.push(it.label)
    map.set(key, b)
  }
  const keys: (K | 'unknown')[] = [...order, 'unknown']
  return keys
    .map(k => map.get(k))
    .filter((b): b is Bucket<K> => !!b && b.fen > 0n)
    .map(b => ({ ...b, bps: Number((b.fen * 10000n) / total) }))
}

const CURRENCY_ORDER: readonly ExposureCurrency[] = ['CNY', 'USD', 'HKD', 'XAU', 'OTHER']
const MARKET_ORDER: readonly ExposureMarket[] = ['cn', 'hk', 'us', 'other']

export function selectExposure(doc: PlanDocument, lookup?: SectorLookup): ExposureView {
  const items: Item[] = []
  const missingAmount: string[] = []
  const inferred: string[] = []
  const totalOnly: string[] = []
  const add = (row: Row & { id: string; mark: Mark; holding?: Holding | null }, kind: 'core' | 'research'): void => {
    const fen = fenOf(row.mark)
    if (fen === null) {
      missingAmount.push(row.label)
      return
    }
    if (fen === 0n) return
    const exposure = resolveExposure(row, lookup)
    if (
      exposure.currencySource === 'instrument' ||
      exposure.currencySource === 'name' ||
      exposure.marketSource === 'instrument' ||
      exposure.marketSource === 'name' ||
      exposure.sectorSource === 'company' ||
      exposure.sectorSource === 'name'
    ) {
      inferred.push(row.label)
    }
    items.push({
      id: row.id,
      label: row.label,
      kind,
      fen,
      mark: row.mark,
      holding: row.holding ?? null,
      exposure,
    })
  }
  if (doc.core.length) doc.core.forEach(r => add(r, 'core'))
  else if (doc.coreTotalOnly?.value) {
    const fen = fenOf(doc.coreTotalOnly)
    if (fen && fen > 0n) {
      totalOnly.push('配置底仓合计')
      items.push({
        id: 'core-total',
        label: '配置底仓合计',
        kind: 'core',
        fen,
        mark: doc.coreTotalOnly,
        holding: null,
        exposure: null,
      })
    }
  }
  if (doc.research.length) doc.research.forEach(r => add(r, 'research'))
  else if (doc.researchTotalOnly?.value) {
    const fen = fenOf(doc.researchTotalOnly)
    if (fen && fen > 0n) {
      totalOnly.push('研究持仓合计')
      items.push({
        id: 'research-total',
        label: '研究持仓合计',
        kind: 'research',
        fen,
        mark: doc.researchTotalOnly,
        holding: null,
        exposure: null,
      })
    }
  }
  const totalFen = items.reduce((s, i) => s + i.fen, 0n)
  if (totalFen <= 0n) {
    return {
      state: 'empty',
      reason: missingAmount.length ? `还没有填金额：${missingAmount.join('、')}` : '还没有记录配置类别或研究持仓的金额',
    }
  }
  const byCurrency = bucketize(items, e => e.currency, CURRENCY_ORDER, totalFen)
  const byMarket = bucketize(items, e => e.market, MARKET_ORDER, totalFen)
  const sectorKeys = [
    ...new Set(items.map(i => i.exposure?.sector).filter((s): s is string => !!s)),
  ].sort((a, b) => a.localeCompare(b, 'zh-CN'))
  const bySector = bucketize(items, e => e.sector, sectorKeys, totalFen)
  const foreignFen = byCurrency.filter(b => b.key !== 'CNY' && b.key !== 'unknown').reduce((s, b) => s + b.fen, 0n)
  const days = items.map(i => i.mark.asOf).filter((d): d is Day => !!d).sort()
  const holdings: HoldingRowView[] = items
    .filter(i => i.holding !== null || i.kind === 'research')
    .map(i => ({
      id: i.id,
      label: i.label,
      kind: i.kind,
      fen: i.fen,
      mark: i.mark,
      holding: i.holding,
      pnl: selectHoldingPnl(i.mark, i.holding),
      pnlCnyFen: pnlCnyFen(i.mark, i.holding),
    }))
  return {
    state: 'ok',
    totalFen,
    byCurrency,
    byMarket,
    bySector,
    foreignBps: Number((foreignFen * 10000n) / totalFen),
    inferred,
    missingAmount,
    totalOnly,
    holdings,
    asOf: days[0] ?? null,
    undated: days.length < items.length || items.some(i => i.mark.source === 'legacy'),
  }
}

// ── 历史情景压力测试（复用投资计划页的 stressTest）：按类别名对到资产；
// 研究持仓有自己的价格文件（portfolio-prices）就用自己的复权收盘价，窗口起点前还没上市或没有价格文件时，
// 按「市场宽基 × 这只股票的 beta」近似（口径见 exposureBeta.ts）；直接按宽基 1 倍的旧算法保留作对照 ──

const PROXY_NAME: Partial<Record<ExposureMarket, string>> = { cn: 'A股宽基', us: '标普500', hk: '恒生科技' }

export type StressInputRow = {
  name: string
  weight: number
  /** 近似用的资产名（没有自己的价格时用）；名称本身对得上资产时为 null */
  proxy: string | null
  own: OwnSeries | null
  /** 现金行：窗口内不涨不跌 */
  cash?: boolean
  /** 研究持仓里的个股：近似时按 beta 放大；配置类别、黄金不放大 */
  stock?: boolean
}

/** 研究持仓 → 它自己的价格序列（由调用方按价格文件提供）；现金行返回 'cash'；没有就 null */
export type OwnSeriesOf = (row: ResearchPosition) => OwnSeries | 'cash' | null

/** 压力测试的输入行：名称能对上就用原名；股票类 / 研究持仓对不上时带上「市场宽基」作近似 */
export function stressInputs(doc: PlanDocument, ownOf?: OwnSeriesOf): StressInputRow[] {
  const rows: StressInputRow[] = []
  const push = (row: Row & { mark: Mark; riskTags?: string[] }, research: ResearchPosition | null): void => {
    const fen = fenOf(row.mark)
    if (fen === null || fen <= 0n) return
    const weight = Number(fen)
    const got = research && ownOf ? ownOf(research) : null
    if (got === 'cash') {
      rows.push({ name: row.label, weight, proxy: null, own: null, cash: true })
      return
    }
    const own = got
    if (!own && matchRiskAsset(row.label)) {
      rows.push({ name: row.label, weight, proxy: null, own: null })
      return
    }
    const e = resolveExposure(row)
    if (e.currency === 'XAU') {
      rows.push({ name: row.label, weight, proxy: '黄金', own })
      return
    }
    const equity = !!research || classifyAllocation(row.label, row.riskTags ?? []) === 'equity'
    const proxy = equity && e.market ? PROXY_NAME[e.market] ?? null : null
    rows.push({ name: row.label, weight, proxy, own, ...(research && proxy ? { stock: true } : {}) })
  }
  doc.core.forEach(r => push(r, null))
  doc.research.forEach(r => push(r, r))
  return rows
}

/** 近似个股用的倍数 */
export type BetaRow = StockBeta & { name: string; proxy: string }

export type StressView = {
  /** 主口径：没有当时价格的个股按「宽基 × beta」 */
  results: StressResult[]
  /** 对照：同样的持仓，近似的个股直接按宽基 1 倍 */
  baseline: StressResult[]
  /** 完全没有自己价格、每个窗口都靠近似的行 */
  proxied: StressInputRow[]
  /** 至少在一个窗口里被放大近似的个股 */
  betas: BetaRow[]
}

/** bench：估 beta 的基准价格；没有时所有要近似的个股都用保守取值 */
export function selectStress(doc: PlanDocument, ownOf?: OwnSeriesOf, bench: OwnSeries | null = null): StressView | null {
  const inputs = stressInputs(doc, ownOf)
  if (!inputs.length) return null
  const rows = inputs.map(r => ({ name: r.name, weight: r.weight, own: r.own, fallback: r.proxy, cash: r.cash }))
  const baseline = runAllStressScenarios(rows)
  if (baseline.every(r => r.portfolioReturn == null)) return null
  const betas = inputs.map(r => (r.stock ? estimateBeta(r.own, bench, r.proxy === PROXY_NAME.hk ? BETA_CONSERVATIVE_HSTECH : undefined) : null))
  const scaled = new Set<number>()
  const results = STRESS_SCENARIOS.map((scenario, k) => {
    const live = rows.map((row, i) => {
      const beta = betas[i]
      if (!beta || (row.own && alignOwnSeries(row.own, scenario.dates))) return row
      const id = matchRiskAsset(row.fallback ?? '')
      const series = id && scenario.series[id]
      if (!series) return row
      scaled.add(i)
      return { ...row, own: { dates: scenario.dates, adjClose: scaleByBeta(series, beta.beta) } }
    })
    // 哪些用自身价格、哪些是近似，与倍数无关，沿用对照口径的名单
    const { own, proxied } = baseline[k]
    return { ...runStressScenario(live, scenario), own, proxied }
  })
  return {
    results,
    baseline,
    proxied: inputs.filter(r => r.proxy && !r.own),
    betas: [...scaled].sort((a, b) => a - b).map(i => ({ name: inputs[i].name, proxy: inputs[i].proxy!, ...betas[i]! })),
  }
}
