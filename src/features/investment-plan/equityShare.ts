// 全组合股票占比检查线（说明书 v1.3.2 第二章，L-113）。
// 三地股票合计占投资资产的比例：要在 2008 那种三地同时暴跌里守住 −25%，约不超过 35%。
// 投资资产 = 配置类别 + 研究持仓；应急备用金不算（它不该承担市场回撤）。未知不是 0：缺金额就不下结论。
import { yuanToFen } from './money'
import type { Day, Mark, PlanDocument } from './types'

/** 检查线：35%（L-113：35% 时最大回撤 −22.6%，40% 时 −26.3%） */
export const EQUITY_LINE_BPS = 3500

export type AllocationKind = 'equity' | 'defensive' | 'other'

const DEFENSIVE = /债|现金|货币|存款|理财|固收|短融|国库/
const EQUITY = /股|权益|指数|ETF|标普|纳指|纳斯达克|恒生|沪深|中证|创业板|科创|红利/i

/** 按类别名（和人工 riskTags「股票」）判断是否股票类；判断不了的算「其他」，并在页面上列出来 */
export function classifyAllocation(label: string, riskTags: string[] = []): AllocationKind {
  if (riskTags.includes('股票')) return 'equity'
  if (DEFENSIVE.test(label)) return 'defensive'
  if (EQUITY.test(label)) return 'equity'
  return 'other'
}

export type EquityShareView =
  | { state: 'unknown'; reason: string }
  | {
      state: 'within' | 'breached'
      shareBps: number
      /** 判断不了类别、按非股票计的配置类别名 */
      unclassified: string[]
      /** 用到的金额里最早的日期；没有日期为 null */
      asOf: Day | null
      undated: boolean
    }

function fenOf(mark: Mark): bigint | null {
  return mark.value ? yuanToFen(mark.value.amount) : null
}

export function selectEquityShare(doc: PlanDocument): EquityShareView {
  if (doc.coreTotalOnly && doc.core.length === 0)
    return { state: 'unknown', reason: '配置类别只记了合计，分不出股票和债券' }
  const marks: Mark[] = []
  let equity = 0n
  let total = 0n
  const unclassified: string[] = []
  for (const a of doc.core) {
    const fen = fenOf(a.mark)
    if (fen === null) return { state: 'unknown', reason: `「${a.label}」还没填金额` }
    marks.push(a.mark)
    total += fen
    const kind = classifyAllocation(a.label, a.riskTags)
    if (kind === 'equity') equity += fen
    else if (kind === 'other' && fen > 0n) unclassified.push(a.label)
  }
  // 研究持仓按个股计入股票
  const researchMarks = doc.researchTotalOnly ? [doc.researchTotalOnly] : doc.research.map(r => r.mark)
  for (const m of researchMarks) {
    const fen = fenOf(m)
    if (fen === null) return { state: 'unknown', reason: '研究持仓还有没填金额的' }
    marks.push(m)
    total += fen
    equity += fen
  }
  if (total <= 0n) return { state: 'unknown', reason: '还没有记录持仓金额' }
  const shareBps = Number((equity * 10000n) / total)
  const days = marks.map(m => m.asOf).filter((d): d is Day => !!d).sort()
  return {
    state: shareBps > EQUITY_LINE_BPS ? 'breached' : 'within',
    shareBps,
    unclassified,
    asOf: days[0] ?? null,
    undated: days.length < marks.length || marks.some(m => m.source === 'legacy'),
  }
}

const pctText = (bps: number): string => `${Math.round(bps / 100)}%`

/** 一句话读数，页面与观察盘共用 */
export function equityShareLine(view: EquityShareView): string {
  if (view.state === 'unknown') return `三地股票合计占比暂时算不出：${view.reason}。检查线是投资资产的 ${pctText(EQUITY_LINE_BPS)}。`
  const head = `三地股票合计约占投资资产的 ${pctText(view.shareBps)}`
  const verdict =
    view.state === 'breached'
      ? `，超过 ${pctText(EQUITY_LINE_BPS)} 检查线：按含 2008 的历史，40% 时最大回撤约 −26%、50% 时约 −33%，会越过 25% 的回撤线。`
      : `，在 ${pctText(EQUITY_LINE_BPS)} 检查线以内（含 2008 的历史里 35% 时最大回撤约 −23%）。`
  const notes = [
    view.unclassified.length ? `「${view.unclassified.join('、')}」认不出是不是股票，按非股票算` : '',
    view.undated ? '部分金额没有核对日期' : view.asOf ? `金额最早核对于 ${view.asOf}` : '',
  ].filter(Boolean)
  return head + verdict + (notes.length ? `${notes.join('；')}。` : '')
}
