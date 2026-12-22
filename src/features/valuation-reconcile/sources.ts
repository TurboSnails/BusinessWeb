// 把各处已有的估值整理成对账输入（纯函数）：公司页与候选池共用，服务端只用其中的研究估值 + 自动 DCF 两项。
import { scenarioPoint, type ScenarioPrice } from '../../data/scenarioPrice'
import { type ValuationSourceInput } from './reconcile'

const isPos = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0
const day = (v: string | null | undefined): string | null => v?.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? null

export interface ResearchValuationLike {
  currency: string
  asOf: string
  status: string
  value: null | { low: number; base: number; high: number; kind?: string; date?: string | null; primaryMethod?: string }
}
export interface AutoDcfLike { status: string; fair: number | null; currency: string; credibility: 'high' | 'medium' | 'low' | null; priceDate?: string | null }
export interface DcfRecordLike { price: number | null; currency: string; savedAt: string }
export interface WorkbenchLike { low: number; high: number; currency: string; createdAt: string }
export interface DraftLike { company: string; currency: string; inputs: { scenarios: { price: string }[] } }

export interface CompanySourceInputs {
  company?: { name?: string; code: string }
  /** 研究估值（company-valuations 覆盖层：研究情景倍数 × 当前盈利） */
  valuation?: ResearchValuationLike
  /** 研究估值校验不过的原因（valuationReliability）；有值时列出但不计权 */
  valuationUnreliable?: string | null
  /** 原研究三情景（公司页情景表） */
  scenarios?: { name: string; price: ScenarioPrice }[]
  scenariosAsOf?: string | null
  /** scenarios 的来源：专题笔记覆盖时为 note-scenarios（公司页 resolvePageScenarios），缺省为原研究三情景 */
  scenariosKind?: 'research-scenarios' | 'note-scenarios'
  /** 情景行的补充说明（如 2:1 研究门槛） */
  scenariosDetail?: string
  /** 研究估值与 scenarios 是同一套数：只列一行，写明研究日期 */
  scenariosSameAsValuation?: boolean
  autoDcf?: AutoDcfLike
  dcfRecord?: DcfRecordLike
  workbench?: WorkbenchLike
  draft?: DraftLike | null
}

const NAME = { bear: /悲观|熊|Bear/i, base: /基准|中性|Base/i, bull: /乐观|牛|Bull/i }

/** 综合估值草稿只有一份、按公司名记：名称或代码对得上才算这家公司的 */
export function draftMatches(draft: DraftLike | null | undefined, company: { name?: string; code: string } | undefined): boolean {
  const who = draft?.company.trim().toUpperCase()
  if (!who || !company) return false
  return who === company.code.trim().toUpperCase() || (!!company.name && who === company.name.trim().toUpperCase())
}

export function companyValuationSources(input: CompanySourceInputs): ValuationSourceInput[] {
  const out: ValuationSourceInput[] = []
  const v = input.valuation
  if (v?.value && v.status !== 'insufficient' && isPos(v.value.base)) {
    out.push({
      kind: 'research-valuation', base: v.value.base, low: v.value.low, high: v.value.high, currency: v.currency, asOf: day(v.asOf),
      unreliable: input.valuationUnreliable ? `待核（${input.valuationUnreliable}），不计权` : null,
      detail: [v.value.primaryMethod && `方法 ${v.value.primaryMethod}`, input.scenariosSameAsValuation && `即页面三情景，研究日期 ${day(input.scenariosAsOf) ?? '缺失'}`].filter(Boolean).join('；') || undefined,
      ...(v.value.kind === 'future' ? { timing: 'future' as const, horizon: v.value.date ?? null } : v.value.kind === 'undated' ? { timing: 'undated' as const } : {}),
    })
  }
  const scen = input.scenarios ?? []
  const pick = (re: RegExp) => scen.find(s => re.test(s.name))
  const base = pick(NAME.base)
  const baseValue = base ? scenarioPoint(base.price) : null
  const listed = !!input.scenariosSameAsValuation && out.length > 0
  if (!listed && base && isPos(baseValue) && base.price.currency) {
    const bear = pick(NAME.bear), bull = pick(NAME.bull)
    out.push({ kind: input.scenariosKind ?? 'research-scenarios', base: baseValue, low: bear ? scenarioPoint(bear.price) : null, high: bull ? scenarioPoint(bull.price) : null, currency: base.price.currency, asOf: day(input.scenariosAsOf), ...(input.scenariosDetail ? { detail: input.scenariosDetail } : {}) })
  }
  const a = input.autoDcf
  if (a && a.status === 'ok' && isPos(a.fair)) out.push({ kind: 'dcf-auto', base: a.fair, currency: a.currency, asOf: day(a.priceDate), credibility: a.credibility })
  const d = input.dcfRecord
  if (d && isPos(d.price)) out.push({ kind: 'dcf-record', base: d.price, currency: d.currency, asOf: day(d.savedAt), detail: `保存于 ${day(d.savedAt) ?? '日期缺失'}` })
  const w = input.workbench
  if (w && isPos(w.low) && isPos(w.high)) out.push({ kind: 'valuation-workbench', base: (w.low + w.high) / 2, low: w.low, high: w.high, currency: w.currency, asOf: day(w.createdAt), detail: '各方法区间的中点' })
  const draft = input.draft
  if (draft && draftMatches(draft, input.company)) {
    const prices = draft.inputs.scenarios.map(s => Number(s.price))
    if (prices.length === 3 && prices.every(isPos)) out.push({ kind: 'comprehensive-draft', base: prices[1], low: prices[0], high: prices[2], currency: draft.currency, asOf: null, detail: '本机草稿，没有保存日期' })
  }
  return out
}
