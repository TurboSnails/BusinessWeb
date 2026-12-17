// 公司页「财务历史」：从 dcf-prefill.json 取真实 years / ttm，不逐股下载。
// 金额在发布条目里按报价币种折算（publishItem × fx）；报表原币看 fx.from / cfc，不能把报价币种说成报表币种。
// 金融企业不硬算 FCF；缺失一律 null，不当 0。

import { cashFlowCurrency, itemTaxRate, rowFcf, type PrefillItem, type PrefillLibrary } from '../dcf/autofill.ts'
import { fcff } from '../../../scripts/lib/fcf.mjs'
import { normalizeHkCode, normalizeUsTicker, legacyUsCode } from '../../../scripts/lib/security-id.mjs'
import { datasetErrorText, loadDataset } from '../../utils/dataJson.ts'
import type { DatasetFreshness } from '../../utils/datasetEnvelope.ts'
import type { Market } from '../../data/companies.ts'

export type PrefillVenue = 'cn' | 'hk' | 'us'
export type N = number | null

export type HistoryPeriodKind = 'annual' | 'ttm'

export interface HistoryPeriod {
  kind: HistoryPeriodKind
  /** 年报列「2025」；TTM 列「TTM」 */
  label: string
  /** TTM 报告期末；年报仅在与 item.fy 同年时带精确财年末，历史年缺精确日则为 null（只列年份） */
  end: string | null
  revenue: N
  netIncome: N
  ocf: N
  capex: N
  /** 可比口径 FCFF；金融或缺 OCF/Capex 时为 null */
  fcf: N
  /** 净利润 / 营收；任一项缺失或营收为 0 时 null */
  netMargin: N
  /** 本列缺口（不含「未算 FCF」以外的金融说明） */
  gaps: string[]
}

export interface FinancialHistoryView {
  status: 'ok' | 'empty' | 'error'
  errorText?: string
  name: string | null
  /** 表中金额所在币种（发布后 = 报价币种 item.ccy） */
  amountCurrency: string | null
  /** 报表披露原币：有 fx 时用 fx.from，否则与金额币种相同 */
  filingCurrency: string | null
  /** 经营/现金流经济币种（cfc；选利率用），可能与金额币种不同 */
  cashFlowCurrency: string | null
  quoteCurrency: string | null
  financial: boolean
  org: string | null
  fiscalYearEnd: string | null
  sourceUrl: string | null
  fetchedAt: string | null
  asOf: string | null
  fx: PrefillItem['fx'] | null
  ah: PrefillItem['ah'] | null
  fxGap: string | null
  /** 币种与折算说明（给人看的短句） */
  currencyNotes: string[]
  /** 金融不硬算 FCF 等条目级说明 */
  methodNotes: string[]
  gaps: string[]
  /** 年报由旧到新，TTM（若有）放最后一列 */
  periods: HistoryPeriod[]
  freshness: DatasetFreshness | null
}

type IndexBundle = {
  byKey: Map<string, PrefillItem>
  asOf: string | null
  generatedAt: string | null
  freshness: DatasetFreshness | null
}

type LoadOpts = {
  signal?: AbortSignal
  fetcher?: typeof fetch
}

let pending: Promise<IndexBundle> | null = null
let cached: IndexBundle | null = null

/** 研究页市场 → 预填库交易地（adr / ndx 都是美股） */
export function prefillVenueOf(market: Market): PrefillVenue {
  if (market === 'cn') return 'cn'
  if (market === 'hk') return 'hk'
  return 'us'
}

/** 代码规范化：港股 5 位、A 股 6 位、美股大写（类别股统一成预填库的点号写法） */
export function normalizePrefillCode(venue: PrefillVenue, code: string): string {
  const raw = String(code ?? '').trim()
  if (venue === 'hk') return normalizeHkCode(raw) ?? raw.replace(/^0+/, '').padStart(5, '0')
  if (venue === 'cn') {
    const digits = raw.replace(/\D/g, '')
    return digits ? digits.padStart(6, '0') : raw
  }
  const ticker = normalizeUsTicker(raw)
  if (ticker) return legacyUsCode(ticker)
  return raw.toUpperCase()
}

export function prefillKey(venue: PrefillVenue, code: string): string {
  return `${venue}:${normalizePrefillCode(venue, code)}`
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

export function netMarginOf(revenue: N, netIncome: N): N {
  if (!finite(revenue) || !finite(netIncome) || revenue === 0) return null
  return netIncome / revenue
}

/** 报表原币：有折算记录时用 fx.from；否则金额本身就是报表币种 */
export function filingCurrencyOf(item: PrefillItem): string {
  if (item.fx?.from) return item.fx.from
  return item.ccy
}

function periodGaps(fields: { revenue: N; netIncome: N; ocf: N; capex: N }): string[] {
  const gaps: string[] = []
  if (!finite(fields.revenue)) gaps.push('营收缺失')
  if (!finite(fields.netIncome)) gaps.push('净利润缺失')
  if (!finite(fields.ocf)) gaps.push('经营现金流缺失')
  if (!finite(fields.capex)) gaps.push('资本开支缺失')
  return gaps
}

/**
 * 年报列的精确期末：只有预填库给出的最近财年末（item.fy）与该年标签同年才用完整日。
 * 历史年只有四位年份、没有逐期财年末——不得假定 12-31（NVDA 等非自然年度会错）。
 */
export function annualEnd(item: PrefillItem, yearLabel: string): string | null {
  if (item.fy && yearLabel && item.fy.startsWith(yearLabel)) return item.fy
  return null
}

/** 从预填条目抽出可展示的逐年 + TTM；金融不填 FCF */
export function buildFinancialHistory(item: PrefillItem | null, meta?: { asOf?: string | null; freshness?: DatasetFreshness | null }): FinancialHistoryView {
  if (!item || !Array.isArray(item.years) || item.years.length === 0) {
    return {
      status: 'empty',
      name: item?.n ?? null,
      amountCurrency: null,
      filingCurrency: null,
      cashFlowCurrency: null,
      quoteCurrency: item?.ccy ?? null,
      financial: Boolean(item?.fin),
      org: item?.org ?? null,
      fiscalYearEnd: item?.fy ?? null,
      sourceUrl: item?.src ?? null,
      fetchedAt: item?.at ?? null,
      asOf: meta?.asOf ?? null,
      fx: item?.fx ?? null,
      ah: item?.ah ?? null,
      fxGap: item?.fxGap ?? null,
      currencyNotes: [],
      methodNotes: [],
      gaps: item ? ['预填库无可用年报序列'] : ['预填库无此证券'],
      periods: [],
      freshness: meta?.freshness ?? null,
    }
  }

  const tax = itemTaxRate(item)
  const financial = Boolean(item.fin)
  const amountCurrency = item.ccy
  const filingCurrency = filingCurrencyOf(item)
  const cfc = cashFlowCurrency(item)
  const currencyNotes: string[] = []
  const methodNotes: string[] = []
  const gaps: string[] = []

  currencyNotes.push(`表中金额为 ${amountCurrency}`)
  if (filingCurrency !== amountCurrency) {
    currencyNotes.push(`报表原币 ${filingCurrency}，已折算为报价币种 ${amountCurrency}`)
  } else {
    currencyNotes.push(`报表币种 ${filingCurrency}`)
  }
  if (cfc !== amountCurrency) {
    currencyNotes.push(`现金流折现采用 ${cfc} 利率`)
  }
  if (item.fx?.rate) {
    const src = item.fx.src ? `，来源 ${item.fx.src}` : ''
    currencyNotes.push(`折算：1 ${item.fx.from} = ${item.fx.rate} ${amountCurrency}（${item.fx.date}${src}）`)
  }
  if (item.ah) {
    currencyNotes.push(`A+H：财务取 A 股 ${item.ah.code} 后按汇率折港元，与 H 股报价同币种对照`)
  }
  if (item.fxGap) {
    gaps.push(`汇率缺口 ${item.fxGap}：条目可能沿用上次折算，请核对`)
  }

  if (financial) {
    methodNotes.push('金融企业（银行/保险等）经营现金流含存贷款变动，一般企业的自由现金流公式不适用')
  } else {
    methodNotes.push('自由现金流 FCFF = 经营现金流 − 资本开支 − 股权激励 + 计入经营活动的已付利息 ×（1 − 税率）；OCF 或资本开支缺失则不填')
  }

  // 年报：预填库新→旧，展示旧→新
  const annualRows = [...item.years].reverse()
  const periods: HistoryPeriod[] = annualRows.map((row) => {
    const year = String(row[0] ?? '')
    const revenue = finite(row[1]) ? row[1]! : null
    const ocf = finite(row[2]) ? row[2]! : null
    const capex = finite(row[3]) ? row[3]! : null
    const netIncome = finite(row[7]) ? row[7]! : null
    const fcf = financial ? null : rowFcf(row, tax)
    const pg = periodGaps({ revenue, netIncome, ocf, capex })
    return {
      kind: 'annual' as const,
      label: year,
      end: annualEnd(item, year),
      revenue,
      netIncome,
      ocf,
      capex,
      fcf,
      netMargin: netMarginOf(revenue, netIncome),
      gaps: pg,
    }
  })

  const t = item.ttm
  if (t && t.end && (!item.fy || t.end > item.fy)) {
    const revenue = finite(t.rev) ? t.rev : null
    const ocf = finite(t.ocf) ? t.ocf : null
    const capex = finite(t.capex) ? t.capex : null
    const netIncome = finite(t.ni) ? t.ni : null
    const fcf = financial
      ? null
      : fcff({ ocf, capex, sbc: t.sbc ?? null, interestInOcf: t.int ?? null, taxRate: tax })
    periods.push({
      kind: 'ttm',
      label: 'TTM',
      end: t.end,
      revenue,
      netIncome,
      ocf,
      capex,
      fcf,
      netMargin: netMarginOf(revenue, netIncome),
      gaps: periodGaps({ revenue, netIncome, ocf, capex }),
    })
  } else {
    gaps.push('无可用 TTM（没有比最近财年更新且齐备的滚动 12 个月）')
  }

  const missingAny = periods.some((p) => p.gaps.length > 0)
  if (missingAny) gaps.push('部分期间指标缺失，表中「—」表示未取得，不是 0')

  return {
    status: 'ok',
    name: item.n,
    amountCurrency,
    filingCurrency,
    cashFlowCurrency: cfc,
    quoteCurrency: item.ccy,
    financial,
    org: item.org ?? null,
    fiscalYearEnd: item.fy ?? null,
    sourceUrl: item.src ?? null,
    fetchedAt: item.at ?? null,
    asOf: meta?.asOf ?? null,
    fx: item.fx ?? null,
    ah: item.ah ?? null,
    fxGap: item.fxGap ?? null,
    currencyNotes,
    methodNotes,
    gaps,
    periods,
    freshness: meta?.freshness ?? null,
  }
}

function buildIndex(lib: PrefillLibrary, freshness: DatasetFreshness | null): IndexBundle {
  const byKey = new Map<string, PrefillItem>()
  for (const item of lib.items ?? []) {
    if (!item?.m || !item?.c) continue
    byKey.set(`${item.m}:${normalizePrefillCode(item.m, item.c)}`, item)
  }
  return {
    byKey,
    asOf: (lib as { asOf?: string | null }).asOf ?? null,
    generatedAt: lib.generatedAt ?? null,
    freshness,
  }
}

/**
 * 全站共用一次加载 + 会话缓存（底层走 loadDataset 去重）。
 * 故意不把调用方 signal 传给共享请求：卸载只应放弃等待，不能拆掉别人的进行中加载。
 */
export function loadPrefillHistoryIndex(opts: { fetcher?: typeof fetch } = {}): Promise<IndexBundle> {
  if (cached) return Promise.resolve(cached)
  if (!pending) {
    pending = loadDataset<PrefillLibrary>('dcf-prefill.json', null, { fetcher: opts.fetcher })
      .then(({ data, freshness, meta }) => {
        if (!data || data.schemaVersion !== 1 || !Array.isArray(data.items)) {
          throw new Error('bad prefill library')
        }
        const bundle = buildIndex(data, freshness)
        if (meta?.asOf) bundle.asOf = meta.asOf
        cached = bundle
        return bundle
      })
      .catch((error) => {
        pending = null
        throw error
      })
  }
  return pending
}

function aborted(signal?: AbortSignal): boolean {
  return Boolean(signal?.aborted)
}

export async function lookupFinancialHistory(
  market: Market,
  code: string,
  opts: LoadOpts = {},
): Promise<FinancialHistoryView> {
  if (aborted(opts.signal)) throw opts.signal!.reason ?? new DOMException('The operation was aborted.', 'AbortError')
  const venue = prefillVenueOf(market)
  const key = prefillKey(venue, code)
  try {
    const bundle = await loadPrefillHistoryIndex({ fetcher: opts.fetcher })
    if (aborted(opts.signal)) throw opts.signal!.reason ?? new DOMException('The operation was aborted.', 'AbortError')
    const item = bundle.byKey.get(key) ?? null
    return buildFinancialHistory(item, { asOf: bundle.asOf, freshness: bundle.freshness })
  } catch (error) {
    if ((error as { name?: string } | null)?.name === 'AbortError') throw error
    return {
      status: 'error',
      errorText: datasetErrorText(error),
      name: null,
      amountCurrency: null,
      filingCurrency: null,
      cashFlowCurrency: null,
      quoteCurrency: null,
      financial: false,
      org: null,
      fiscalYearEnd: null,
      sourceUrl: null,
      fetchedAt: null,
      asOf: null,
      fx: null,
      ah: null,
      fxGap: null,
      currencyNotes: [],
      methodNotes: [],
      gaps: [],
      periods: [],
      freshness: null,
    }
  }
}

/** 仅测试用 */
export function resetFinancialHistoryCache(): void {
  pending = null
  cached = null
}
