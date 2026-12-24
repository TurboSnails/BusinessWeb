// 公司页首屏「几套估值怎么看」：把页面上已有的几套数摆在一起，说明哪套在用、哪套过期或仅参考、为什么不同。
// 只整理已有结果：不新增估值，不取平均，不改任何数值。
import type { CompanyValuation } from '../../features/company-valuation/model'
import type { DcfSummary } from '../../features/dcf/filter'
import { autoDcfExclusion } from '../../features/dcf/participation'
import { outdatedReason, type ReportFreshness } from '../../features/signals/reportFreshness'
import { formatMoneyAmount, pickScenarioTriple, type HeaderScenarioBundle, type PageScenarioSet, type ParsedScenario } from './scenarioPrices'

export type ValuationRoleKind = 'adopted' | 'check' | 'pending' | 'expired' | 'reference' | 'excluded' | 'own'
export const ROLE_LABEL: Record<ValuationRoleKind, string> = {
  adopted: '当前采用', check: '在用，待核对', pending: '待核，未采用', expired: '已过期', reference: '仅参考', excluded: '不参与', own: '本人估算',
}
export interface ValuationRole {
  key: 'note' | 'valuation' | 'research' | 'dcf'
  role: ValuationRoleKind
  label: string
  /** 基准价；没有给价时缺 */
  base?: string
  /** 基准价相对现价，如「高于现价 28%」 */
  gap?: string
  /** 基准的数值，只在和现价同币种时给出，用来比较几套差多少 */
  value?: number
  note: string
  /** 综合估值与研究情景同一套 */
  oneSet?: boolean
}

const pointOf = (p: ParsedScenario | undefined): number | undefined => (p?.kind === 'point' ? p.value : undefined)

function gapText(value: number | undefined, price: number | null | undefined): string | undefined {
  if (value === undefined || !price || !(price > 0)) return undefined
  const pct = Math.round((value / price - 1) * 100)
  return pct === 0 ? '接近现价' : `${pct > 0 ? '高于' : '低于'}现价 ${Math.abs(pct)}%`
}

function valuationNote(v: CompanyValuation | undefined, outdated: boolean): string {
  const value = v?.value
  const parts = [
    value?.kind === 'future' ? `推算到 ${value.date ?? '未来'} 的情景价，未折现`
      : value?.kind === 'undated' ? '没有兑现日期，不能当作今天的合理价' : '',
    outdated ? '倍数或盈利假设来自财报前的研究，用前先核对；估值对账不计权' : '',
  ].filter(Boolean)
  return parts.join('；') || '页首情景卡用这套'
}

export function valuationRoles(input: {
  bundle: HeaderScenarioBundle
  valuation?: CompanyValuation
  page: PageScenarioSet
  price?: number
  currency?: string
  dcf?: DcfSummary
  freshness: ReportFreshness
}): ValuationRole[] {
  const { bundle, valuation, page, price, currency, dcf, freshness } = input
  const out: ValuationRole[] = []
  // 专题笔记晚于财报时，笔记本身是新的，但原研究仍早于财报
  const researchOutdated = !!outdatedReason(freshness)
  const bundleBase = bundle.triple.base?.parsed
  const research = pickScenarioTriple(page.source === 'research' ? page.scenarios : null, null, currency).base
  // 综合估值没有兑现日或待核时，页首改放研究三档（CompanyDetailHeader 的 heroBundleOf 同一条件）
  const heroIsResearch = !bundle.oneSet && !!research && research.parsed.kind !== 'none'
    && (bundle.source === 'valuation-unreliable' || (bundle.source === 'valuation' && valuation?.value?.kind === 'undated'))
  const head = { label: bundle.sourceLabel, base: bundleBase && bundle.triple.base?.display, gap: gapText(pointOf(bundleBase), bundle.price), value: pointOf(bundleBase) }
  if (bundle.source === 'note') {
    out.push({ key: 'note', role: freshness.kind === 'stale' ? 'expired' : 'adopted', ...head,
      note: !bundleBase ? '只给评级，不给情景价' : freshness.kind === 'stale' ? '笔记早于最近财报，只作参考，不计入信号方向' : '页首、决策信号和 K 线都用这套' })
  } else if (bundle.source === 'valuation') {
    out.push({ key: 'valuation', role: heroIsResearch ? 'reference' : researchOutdated ? 'check' : 'adopted', ...head,
      ...(bundle.oneSet ? { oneSet: true, note: `页首、决策信号和 K 线都用这套；${valuationNote(valuation, researchOutdated)}`.replace('；页首情景卡用这套', '') } : { note: valuationNote(valuation, researchOutdated) }) })
  } else if (bundle.source === 'valuation-unreliable') {
    out.push({ key: 'valuation', role: 'pending', ...head, note: (bundle.unreliableReasons ?? []).map(r => r.short).join('；') || '估值输入待核' })
  }

  const researchValue = pointOf(research?.parsed)
  const same = pointOf(bundleBase) !== undefined && researchValue !== undefined && Math.abs(pointOf(bundleBase)! - researchValue) < 0.005
  if (research && research.parsed.kind !== 'none' && (bundle.source === 'research' || !same)) {
    const only = bundle.source === 'research' || heroIsResearch
    out[heroIsResearch ? 'unshift' : 'push']({
      key: 'research', role: researchOutdated ? 'expired' : only ? 'adopted' : 'reference',
      label: page.label, base: research.display, gap: gapText(researchValue, price), value: researchValue,
      note: researchOutdated ? '没有纳入最近财报；只作参考，不计入信号方向' : `${only ? '页首、' : ''}决策信号和 K 线按它计算`,
    })
  }

  if (dcf?.price != null) {
    const excluded = autoDcfExclusion(dcf)
    const mine = dcf.source === 'mine'
    out.push({
      key: 'dcf', role: mine ? 'own' : excluded ? 'excluded' : 'reference', label: mine ? '本人 DCF' : '自动 DCF',
      base: formatMoneyAmount(dcf.price, dcf.currency), gap: gapText(dcf.price, dcf.current), value: !currency || dcf.currency === currency ? dcf.price : undefined,
      note: mine ? `你保存的结果${dcf.savedAt ? `（${dcf.savedAt.slice(0, 10)}）` : ''}` : excluded ? `${excluded.short}，不计入决策信号` : '只按过去的现金流外推，计入决策信号',
    })
  }
  return out
}

const WHY: Record<ValuationRole['key'], string> = {
  note: '专题笔记按笔记当日的假设',
  valuation: '综合估值用盈利预期乘研究倍数',
  research: '原研究用研究当时的盈利和倍数',
  dcf: 'DCF 只看现金流和折现率',
}
/** 为什么几套数不同；不足两套给了价时返回 undefined */
export function rolesWhy(roles: readonly ValuationRole[]): string | undefined {
  const priced = roles.filter(r => r.base)
  if (priced.length < 2) return undefined
  const usable = roles.filter(r => r.role !== 'expired' && r.role !== 'excluded' && r.role !== 'pending').flatMap(r => (r.value && r.value > 0 ? [r.value] : []))
  const times = usable.length > 1 ? Math.max(...usable) / Math.min(...usable) : 1
  const far = times >= 2 ? `最高和最低差 ${times.toFixed(1)} 倍，先当作不知道，别只拿其中一套决定买卖。` : ''
  return `数值不同，是因为算法和日期不同：${priced.map(r => (r.oneSet ? '研究情景用未来盈利预测乘研究倍数' : WHY[r.key])).join('，')}。本站不取平均。${far}`
}
