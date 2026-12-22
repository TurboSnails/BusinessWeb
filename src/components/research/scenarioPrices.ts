/** 情景价严格解析：不编中点、不吞无关数字。 */

import type { Company } from '../../data/companies'
import { isPausedScenarioChange, scenarioPriceForCalc, scenarioPriceText, type ScenarioPrice } from '../../data/scenarioPrice'
import type { NoteOverride } from '../../data/noteOverrides'
import {
  compareValuation,
  STATUS_LABEL,
  valuationReliability,
  type CompanyValuation,
  type ValuationReliabilityReason,
} from '../../features/company-valuation/model'

export type ParsedScenario =
  | { kind: 'point'; value: number; display: string }
  | { kind: 'range'; low: number; high: number; display: string }
  | { kind: 'none'; display: string }

const RANGE_SEP = /(?:–|—|−|-|〜|~|至)/

function num(s: string): number {
  return Number(s.replace(/,/g, ''))
}

/**
 * 只接受：
 * - 单值：整段文本里恰好一个数字（可带币种/「元」等前后缀）
 * - 区间：恰好两个数字，且由 –/-/~/至 连接
 * 其余（含日期括号、两地报价等）→ none，原文照显，不画刻度。
 */
export function parseScenarioPrice(text: string | null | undefined): ParsedScenario {
  if (!text || !String(text).trim()) return { kind: 'none', display: '未取得' }
  const display = String(text).trim()
  if (/MISSING|待补|未取得|不适用/i.test(display)) return { kind: 'none', display }

  const allNums = display.match(/[\d,]+(?:\.\d+)?/g) || []
  if (allNums.length === 1) {
    const value = num(allNums[0])
    if (Number.isFinite(value) && value > 0) return { kind: 'point', value, display }
    return { kind: 'none', display }
  }

  if (allNums.length === 2) {
    const rangeMatch = display.match(
      new RegExp(`([\\d,]+(?:\\.\\d+)?)\\s*${RANGE_SEP.source}\\s*([\\d,]+(?:\\.\\d+)?)`),
    )
    if (rangeMatch) {
      const a = num(rangeMatch[1])
      const b = num(rangeMatch[2])
      if (Number.isFinite(a) && Number.isFinite(b) && a > 0 && b > 0) {
        return { kind: 'range', low: Math.min(a, b), high: Math.max(a, b), display }
      }
    }
  }

  return { kind: 'none', display }
}

/** @deprecated 兼容旧调用：仅单值时返回数字，区间/无法识别返回 undefined */
export function parseScenarioPoint(text: string | null | undefined): number | undefined {
  const p = parseScenarioPrice(text)
  return p.kind === 'point' ? p.value : undefined
}

export type ScenarioEntry = {
  label: string
  display: string
  parsed: ParsedScenario
}

export type ScenarioTriple = {
  bear?: ScenarioEntry
  base?: ScenarioEntry
  bull?: ScenarioEntry
}

/** 行情刷新给程序化／撤回模型打的暂停标记（见 companyMarketRefresh）；数值可留作存档，不进信号/K线/头部刻度。 */
export { isPausedScenarioChange }

type ResearchScenario = { name: string; price: ScenarioPrice; change?: string | null }

/** 计算入口用：暂停情景改成 missing，保留说明；三情景表仍应读原始 company.scenarios。 */
export function scenariosForCalc(
  scenarios?: ResearchScenario[] | null,
): ResearchScenario[] | undefined {
  if (!scenarios?.length) return scenarios ?? undefined
  if (!scenarios.some(s => isPausedScenarioChange(s.change) && s.price.status === 'ok')) return scenarios
  return scenarios.map(s => (isPausedScenarioChange(s.change) && s.price.status === 'ok' ? { ...s, price: scenarioPriceForCalc(s) } : s))
}

const NAME_BEAR = /悲观|Bear|熊|低/i
const NAME_BASE = /基准|Base|基本/i
const NAME_BULL = /乐观|Bull|牛|高/i

function cleanPointDisplay(raw: string, value: number, currency?: string): string {
  if (/HK\$|港元|HKD/i.test(raw)) return formatMoneyAmount(value, 'HKD')
  if (/CN¥|￥|人民币|CNY|\d\s*元/.test(raw) || /元/.test(raw)) return formatMoneyAmount(value, 'CNY')
  if (/US\$|USD|\$/.test(raw)) return formatMoneyAmount(value, currency === 'HKD' ? 'USD' : (currency || 'USD'))
  return formatMoneyAmount(value, currency)
}

/** 结构化情景价 → 刻度用的解析结果：单值只显示币种+数字（口径后缀留给标题），区间与缺失照原文显示 */
export function scenarioParsed(p: ScenarioPrice, currency?: string): ParsedScenario {
  const display = scenarioPriceText(p)
  if (!display.trim()) return { kind: 'none', display: '未取得' }
  if (p.status !== 'ok' || p.value == null || !(p.value > 0)) return { kind: 'none', display }
  if (p.high != null) return p.high > 0 ? { kind: 'range', low: Math.min(p.value, p.high), high: Math.max(p.value, p.high), display } : { kind: 'none', display }
  const shown = p.fmt?.sym === 'none' || !p.currency ? formatMoneyAmount(p.value, currency)
    : p.currency === 'USD' ? formatMoneyAmount(p.value, currency === 'HKD' ? 'USD' : (currency || 'USD'))
    : formatMoneyAmount(p.value, p.currency)
  return { kind: 'point', value: p.value, display: shown }
}

export function pickScenarioTriple(
  scenarios?: ResearchScenario[] | null,
  rows?: [string, string, string, string][] | null,
  currency?: string,
): ScenarioTriple {
  const out: ScenarioTriple = {}
  const put = (name: string, parsed: ParsedScenario) => {
    const entry: ScenarioEntry = { label: name, display: parsed.display, parsed }
    if (NAME_BEAR.test(name) && !NAME_BASE.test(name)) out.bear = entry
    else if (NAME_BASE.test(name)) out.base = entry
    else if (NAME_BULL.test(name)) out.bull = entry
  }
  if (scenarios?.length) {
    for (const s of scenariosForCalc(scenarios) ?? []) put(s.name, scenarioParsed(s.price, currency))
  } else if (rows?.length) {
    rows.forEach(([name, price]) => {
      const parsed0 = parseScenarioPrice(price)
      // 指标「Bear / Base / Bull」拆出的文本：单值只显示币种+数字
      put(name, parsed0.kind === 'point' ? { kind: 'point', value: parsed0.value, display: cleanPointDisplay(price, parsed0.value, currency) } : parsed0)
    })
  }
  return out
}

/** 刻度用的数值范围：单值取自身，区间取 [low, high]。 */
export function scenarioExtent(parsed: ParsedScenario): { low: number; high: number } | undefined {
  if (parsed.kind === 'point') return { low: parsed.value, high: parsed.value }
  if (parsed.kind === 'range') return { low: parsed.low, high: parsed.high }
  return undefined
}

/** 现价相对基准的折溢价（%）；基准仅在单值时可比。 */
export function premiumToBase(price: number | undefined, base: number | undefined): number | undefined {
  if (price === undefined || base === undefined || !(base > 0)) return undefined
  return ((price / base) - 1) * 100
}

/** 文案：写清谁比谁，不用涨跌色。 */
export function formatPremiumVsBase(pct: number | undefined): string {
  if (pct === undefined || !Number.isFinite(pct)) return '相对基准情景价暂不可比'
  if (Math.abs(pct) < 0.05) return '现价接近基准情景价'
  const abs = Math.abs(pct).toFixed(1)
  return pct > 0 ? `现价高于基准情景价 ${abs}%` : `现价低于基准情景价 ${abs}%`
}

export function isUsStyleMarket(market: string): boolean {
  return market === 'us' || market === 'adr' || market === 'ndx'
}

/** 现价标签相对圆点的对齐：靠左端左齐、靠右端右齐，避免裁切。 */
export type PriceLabelAlign = 'start' | 'center' | 'end'

export function priceLabelAlign(pctAlongRail: number): PriceLabelAlign {
  if (pctAlongRail < 15) return 'start'
  if (pctAlongRail > 85) return 'end'
  return 'center'
}

/** 币种 + 数字，不含状态后缀。 */
export function formatMoneyAmount(n: number, currency?: string): string {
  const body = n.toLocaleString('en-US', { maximumFractionDigits: 2 })
  if (!currency) return body
  if (currency === 'USD') return `$${body}`
  if (currency === 'HKD') return `HK$${body}`
  if (currency === 'CNY') return `${body} 元`
  return `${body} ${currency}`
}

function pointEntry(label: string, value: number, currency?: string): ScenarioEntry {
  const display = formatMoneyAmount(value, currency)
  return { label, display, parsed: { kind: 'point', value, display } }
}

export type HeaderScenarioSource = 'note' | 'valuation' | 'valuation-unreliable' | 'research' | 'none'

/** 头部折溢价与刻度条的同一套数（禁止混用综合估值与原研究）。 */
export type HeaderScenarioBundle = {
  source: HeaderScenarioSource
  /** 主标题，含来源说明 */
  title: string
  triple: ScenarioTriple
  /** 用于折溢价的现价（估值路径可能来自 compareValuation.current） */
  price: number | undefined
  /** 基准数值（与刻度中列同源）；无可比时 undefined */
  baseValue: number | undefined
  premiumLabel: string
  currency?: string
  /** 综合估值不可信时的原因（不画刻度、不显示折溢价） */
  unreliableReasons?: ValuationReliabilityReason[]
  /** 比较来源短标签（模型 · 日期），每处「现价 vs 基准/悲观」紧邻展示；缺日期写「日期缺失」 */
  sourceLabel: string
  /** 综合估值与研究情景三档相同：全页只有一套，名称统一 */
  oneSet?: boolean
  /** 专题笔记覆盖时的小字：本页不套用的原因、公司库原评级、被覆盖的原结果（披露，不参与计算） */
  noteLines?: string[]
}

export const DATE_MISSING = '日期缺失'

function dateOnlyOf(v?: string | null): string | undefined {
  return v?.match(/\d{4}-\d{2}-\d{2}/)?.[0]
}

/** 综合估值来源标签：「综合估值 · 2026-11-20」 */
export function valuationSourceLabel(asOf?: string | null): string {
  return `综合估值 · ${dateOnlyOf(asOf) ?? DATE_MISSING}`
}

/** 原研究情景来源标签：「原研究情景 · 2026-09-30」，缺日期不编日期 */
export function researchSourceLabel(asOf?: string | null): string {
  return `原研究情景 · ${dateOnlyOf(asOf) ?? DATE_MISSING}`
}

/** 综合估值与研究情景是同一套时的统一标签：「研究情景 · 2026-12-22」 */
export function oneSetLabel(asOf?: string | null): string {
  return `研究情景 · ${dateOnlyOf(asOf) ?? DATE_MISSING}`
}

/** 综合估值的低 / 基准 / 高与研究情景的悲观 / 基准 / 乐观是否同一套数（币种不同不算） */
export function sameModelSet(input: Pick<HeaderScenarioInput, 'valuation' | 'scenarios' | 'scenRows' | 'currency'>): boolean {
  const { valuation, scenarios, scenRows, currency } = input
  const v = valuation?.value
  if (!valuation || !v || valuation.status === 'insufficient') return false
  if (scenarios?.some(s => s.price.currency && s.price.currency !== valuation.currency)) return false
  const t = pickScenarioTriple(scenarios, scenRows, currency)
  return ([['bear', v.low], ['base', v.base], ['bull', v.high]] as const).every(([key, value]) => {
    const own = pointOf(t[key])
    return own !== undefined && Math.abs(own - value) < 0.005
  })
}

function researchTitle(researchAsOf?: string): string {
  const d = researchAsOf?.match(/\d{4}-\d{2}-\d{2}/)?.[0]
  return d ? `情景价位 · 原研究情景（原研究日期 ${d}）` : '情景价位 · 原研究情景'
}

function valuationTitle(record: CompanyValuation, researchAsOf?: string): string {
  const status = STATUS_LABEL[record.status]
  const method = record.value?.primaryMethod
  const date = record.asOf
  if (researchAsOf !== undefined) {
    const parts = [status, method ? `方法 ${method}` : null, `研究日期 ${dateOnlyOf(researchAsOf) ?? DATE_MISSING}`, `估值计算日 ${date}`]
    return `情景价位 · 研究情景（${parts.filter(Boolean).join('，')}）`
  }
  const bits = [status, method ? `方法 ${method}` : null, date].filter(Boolean)
  return `情景价位 · 综合估值（${bits.join('，')}）`
}

type HeaderScenarioInput = {
  valuation?: CompanyValuation
  marketRefresh?: Company['marketRefresh']
  price?: number
  currency?: string
  scenarios?: ResearchScenario[] | null
  scenRows?: [string, string, string, string][] | null
  researchAsOf?: string
  /** 专题笔记覆盖（src/data/noteOverrides.json）；有评级时整卡改用笔记 */
  note?: NoteOverride
  /** 公司库评级原文：与笔记评级不同时在卡内披露 */
  companyRating?: string
}

/** 「专题笔记 · 2026-12-06」 */
export function noteSourceLabel(note: Pick<NoteOverride, 'noteDate'>): string {
  return `专题笔记 · ${note.noteDate}`
}

const tripleValues = (t: ScenarioTriple): (number | undefined)[] => [pointOf(t.bear), pointOf(t.base), pointOf(t.bull)]

/** 被笔记覆盖的原结果，一行披露（与港股 / ADR 覆盖层「规则结果为…」同一原则） */
function overriddenDisclosure(original: HeaderScenarioBundle, note: NoteOverride): string | undefined {
  if (original.source === 'none' || original.source === 'note') return undefined
  // 专题笔记覆盖原研究时，原三档已在情景表和信号披露中留档，页首不重复列价。
  if (original.source === 'research' && note.scenarios) return undefined
  const vals = tripleValues(original.triple)
  if (note.scenarios && vals.every((v, i) => v !== undefined && Math.abs(v - note.scenarios![i]) < 0.005)) return undefined
  const names = original.source === 'research' ? '悲观 / 基准 / 乐观' : '低 / 基准 / 高'
  const shown = [original.triple.bear, original.triple.base, original.triple.bull].map(e => e?.display ?? '未取得').join(' / ')
  const label = original.source === 'valuation-unreliable'
    ? `综合估值（待核：${(original.unreliableReasons ?? []).map(r => r.short).join('、') || '估值输入待核'}）`
    : original.title.replace(/^情景价位 · /, '')
  return `${label.startsWith('原') ? label : '原' + label}：${names} ${shown}，已由专题笔记覆盖，不用于本卡`
}

/**
 * 专题笔记覆盖优先；否则有可用综合估值（含 low/base/high）→ 整套用估值；
 * 再否则整套退回原研究情景。折溢价与刻度共用 baseValue。
 */
export function resolveHeaderScenarioBundle(input: HeaderScenarioInput): HeaderScenarioBundle {
  const original = resolveModelBundle(input)
  const { note } = input
  if (!note) return original
  const label = `专题笔记 ${note.noteDate}`
  if (!note.rating) {
    // 笔记评级只指另一地上市（多为 A 股溢价大、只看 H 股 / ADS）：本页维持原卡，写明笔记口径
    return { ...original, noteLines: [`${label}：${note.scope ?? '笔记评级不适用于本页'}`] }
  }
  const lines: string[] = []
  if (note.scope) lines.push(note.scope)
  if (input.companyRating?.trim() && input.companyRating.trim() !== note.rating) {
    lines.push(`公司库评级「${input.companyRating.trim()}」，本页按专题笔记评级`)
  }
  const disclosure = overriddenDisclosure(original, note)
  if (disclosure) lines.push(disclosure)
  const ccy = note.currency || input.currency
  const px = input.price ?? original.price
  const sourceLabel = noteSourceLabel(note)
  if (!note.scenarios) {
    return {
      source: 'note',
      title: `情景价位 · ${label}（评级 ${note.rating}，不给情景价）`,
      triple: {},
      price: px,
      baseValue: undefined,
      premiumLabel: formatPremiumVsBase(undefined),
      currency: ccy,
      sourceLabel,
      noteLines: lines,
    }
  }
  const [bear, base, bull] = note.scenarios
  return {
    source: 'note',
    title: `情景价位 · ${label}（评级 ${note.rating}${note.bar ? `，2:1 研究门槛 ${note.bar}` : ''}）`,
    triple: { bear: pointEntry('悲观', bear, ccy), base: pointEntry('基准', base, ccy), bull: pointEntry('乐观', bull, ccy) },
    price: px,
    baseValue: base,
    premiumLabel: formatPremiumVsBase(premiumToBase(px, base)),
    currency: ccy,
    sourceLabel,
    noteLines: lines,
  }
}

function resolveModelBundle(input: HeaderScenarioInput): HeaderScenarioBundle {
  const { valuation, marketRefresh, price, currency, scenarios, scenRows, researchAsOf } = input
  const v = valuation?.value
  const usableValuation = !!(
    valuation
    && v
    && valuation.status !== 'insufficient'
    && v.base > 0
    && v.low >= 0
    && v.high >= v.base
  )

  if (usableValuation && valuation && v) {
    const refreshed = marketRefresh?.tradability === 'unverified' ? undefined : marketRefresh
    const c = compareValuation(valuation, refreshed)
    const ccy = valuation.currency || currency
    const triple: ScenarioTriple = {
      bear: pointEntry('低', v.low, ccy),
      base: pointEntry('基准', v.base, ccy),
      bull: pointEntry('高', v.high, ccy),
    }
    const px = c.current !== null ? c.current : price
    const reliability = valuationReliability(valuation, refreshed)
    const oneSet = sameModelSet(input)
    const sourceLabel = oneSet ? oneSetLabel(researchAsOf) : valuationSourceLabel(valuation.asOf)
    if (!reliability.ok) {
      // 不可信时仍用综合估值三档，不退回原研究情景（避免两套数混用）。
      return {
        source: 'valuation-unreliable',
        title: oneSet ? '情景价位 · 研究情景待核' : '情景价位 · 综合估值待核',
        oneSet,
        triple,
        price: px,
        baseValue: undefined,
        premiumLabel: '',
        currency: ccy,
        unreliableReasons: reliability.reasons,
        sourceLabel,
      }
    }
    return {
      source: 'valuation',
      title: valuationTitle(valuation, oneSet ? researchAsOf ?? '' : undefined),
      oneSet,
      triple,
      price: px,
      baseValue: v.base,
      premiumLabel: formatPremiumVsBase(premiumToBase(px, v.base)),
      currency: ccy,
      sourceLabel,
    }
  }

  // 暂停程序化／撤回情景只留存档，不进头部刻度与折溢价（pickScenarioTriple 内已剥离）
  const triple = pickScenarioTriple(scenarios, scenRows, currency)
  const baseValue = triple.base?.parsed.kind === 'point' ? triple.base.parsed.value : undefined
  const hasAny = [triple.bear, triple.base, triple.bull].some(e => e != null && e.parsed.kind !== 'none')
  return {
    source: hasAny ? 'research' : 'none',
    title: researchTitle(researchAsOf),
    triple: hasAny ? triple : {},
    price,
    baseValue,
    premiumLabel: formatPremiumVsBase(premiumToBase(price, baseValue)),
    currency,
    sourceLabel: researchSourceLabel(researchAsOf),
  }
}

function pointOf(e?: ScenarioEntry): number | undefined {
  return e?.parsed.kind === 'point' ? e.parsed.value : undefined
}

/** 相对现价方向：1 = 情景价高于现价，-1 = 低于，0 = 接近（与折溢价文案同一阈值） */
function sideOf(value: number | undefined, price: number | undefined): { side: 1 | 0 | -1; pct: number } | undefined {
  if (value === undefined || price === undefined || !(price > 0)) return undefined
  const pct = (value / price - 1) * 100
  return { side: Math.abs(pct) < 0.05 ? 0 : pct > 0 ? 1 : -1, pct }
}

/**
 * 综合估值（头部）与原研究情景（信号表、K 线、研究价位刻度）相对现价方向相反时的分歧说明。
 * 只比较基准与悲观/低档；任何一侧不可比（不可信估值、区间、缺价）都不判断。不改两套数值。
 */
export function scenarioModelConflict(input: {
  bundle: HeaderScenarioBundle
  research: ScenarioTriple
  researchPrice?: number
  researchLabel: string
}): string | undefined {
  const { bundle, research, researchPrice, researchLabel } = input
  if (bundle.oneSet || (bundle.source !== 'valuation' && bundle.source !== 'note')) return undefined
  const parts: string[] = []
  const pairs: [keyof ScenarioTriple, string, string][] = [['base', '基准', '基准'], ['bear', bundle.source === 'note' ? '悲观' : '低档', '悲观']]
  for (const [key, vName, rName] of pairs) {
    const v = sideOf(pointOf(bundle.triple[key]), bundle.price)
    const r = sideOf(pointOf(research[key]), researchPrice)
    if (!v || !r || v.side === 0 || r.side === 0 || v.side === r.side) continue
    // 百分比口径与各自展示处一致：头部写「现价高/低于基准 x%」（现价÷估值），刻度与信号表写「距现价 ±x%」（情景价÷现价）
    const vPct = (bundle.price! / pointOf(bundle.triple[key])! - 1) * 100
    const rPct = r.pct
    const vText = `${bundle.sourceLabel}：现价${vPct < 0 ? '低于' : '高于'}${vName} ${bundle.triple[key]!.display} ${Math.abs(vPct).toFixed(1)}%`
    const rText = `${researchLabel}：${rName} ${research[key]!.display} 距现价 ${rPct > 0 ? '+' : '−'}${Math.abs(rPct).toFixed(1)}%（现价${rPct > 0 ? '低于' : '高于'}${rName}）`
    parts.push(`${vText}；${rText}`)
  }
  if (!parts.length) return undefined
  return `两套情景相对现价方向不同——${parts.join('。')}。两套模型日期与方法不同，数值不合并；先核对假设与数据时点，再决定是否行动。`
}

/** 公司页下方（决策信号汇总「三情景」、K 线图例与研究价位刻度、估值对账、三情景估值表）共用的一套情景价 */
export type PageScenarioSet = {
  /** note = 专题笔记情景（与头部情景卡同一套）；research = 原研究情景 */
  source: 'note' | 'research'
  /** 原研究情景表的三档与笔记相同（估值层已写入笔记情景）：三情景估值表照原表显示 */
  researchMatches?: boolean
  scenarios?: { name: string; price: ScenarioPrice }[]
  /** 来源短标签：信号表、K 线图例、研究价位刻度共用 */
  label: string
  /** 情景日期 YYYY-MM-DD（估值对账按日期降权） */
  asOf?: string
  /** 2:1 研究门槛读者写法，如「≤HK$41.3」 */
  bar?: string
  /** 被专题笔记覆盖的原研究情景，一行披露（不参与计算）；原研究没有情景或与笔记相同时缺 */
  originalLine?: string
}

const SCENARIO_NAMES = ['悲观', '基准', '乐观'] as const

/**
 * 专题笔记有评级且给了情景价（与 resolveHeaderScenarioBundle 走笔记三档的条件相同）时，页面下方也用笔记三档，
 * 原研究情景只留一行披露；笔记评级只指另一地上市（rating 为 null）或笔记不估值时，仍用原研究情景。
 */
export function resolvePageScenarios(input: {
  note?: NoteOverride
  research?: ResearchScenario[]
  researchAsOf?: string
  currency?: string
  /** 综合估值与研究情景同一套（sameModelSet）：不再称「原研究情景」 */
  oneSet?: boolean
}): PageScenarioSet {
  const { note, research, researchAsOf, currency, oneSet } = input
  const researchDate = dateOnlyOf(researchAsOf)
  // 信号表 / K 线 / 估值对账用剥离后的情景；三情景表仍读 company.scenarios 原文（含「待重估」存档）
  const researchForCalc = scenariosForCalc(research)
  if (!note?.rating || !note.scenarios) {
    return { source: 'research', scenarios: researchForCalc, label: oneSet ? oneSetLabel(researchAsOf) : researchSourceLabel(researchAsOf), asOf: researchDate }
  }
  const values = note.scenarios
  const ccy = (note.currency || currency || null) as ScenarioPrice['currency']
  // 存档即使与新笔记同价，也不能代替有效的笔记情景。
  const t = pickScenarioTriple(researchForCalc, null, currency)
  const orig = [t.bear, t.base, t.bull]
  // 港股 / ADR 估值层已把笔记情景写进研究情景表（带假设与倍数）：数值相同即同一套，沿用原表条目（保留口径备注）
  const researchMatches = orig.every((e, i) => e?.parsed.kind === 'point' && Math.abs(e.parsed.value - values[i]) < 0.005)
  const scenarios = researchMatches && research?.every(s => s.price.currency)
    ? research
    : SCENARIO_NAMES.map((name, i): { name: string; price: ScenarioPrice } => ({ name, price: { status: 'ok', value: values[i], currency: ccy } }))
  // 原研究情景已撤回（[MISSING]）或读不出数时没有第二套数，不必披露
  const originalLine = orig.some(e => e && e.parsed.kind !== 'none') && !researchMatches
    ? `原研究情景 ${researchDate ?? DATE_MISSING}：悲观 / 基准 / 乐观 ${orig.map(e => e?.display ?? '未取得').join(' / ')}，已由专题笔记覆盖，本页不再使用`
    : undefined
  return {
    source: 'note',
    researchMatches,
    scenarios,
    label: `${noteSourceLabel(note)}${note.bar ? ` · 2:1 研究门槛 ${note.bar}` : ''}`,
    asOf: dateOnlyOf(note.noteDate),
    bar: note.bar ?? undefined,
    originalLine,
  }
}
