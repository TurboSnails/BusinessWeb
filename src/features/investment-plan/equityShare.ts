// 三地股票合计占比读数（说明书 v1.3.4 第二、十五章，L-113）。
// 2026-12-06 起不再设 35% 检查线（那条线来自已经取消的 25% 回撤上限），改为报告：
// 当前占比，以及按含 2008 的历史估算、这个占比在 2008 级别三地同时暴跌里的最大回撤。
// 估算来自 L-113（2005-01 至 2026-11，股票按美股 43 / A 股 36 / 港股 21，其余放上证国债，月末调回，按日回撤），
// 股票占比 30%–100% 每 5% 一档，档间线性插值；低于 30% 没有测过，只说「比 30% 时浅」。
// 投资资产 = 配置类别 + 研究持仓；应急备用金不算（它不该承担市场回撤）。未知不是 0：缺金额就不下结论。
import sizing from '../../../docs/research/portfolio-sizing-2026-11-30/results.json'
import { yuanToFen } from './money'
import type { Day, Mark, PlanDocument } from './types'

/** L-113 国债防守版：股票占比（基点）→ 2005 年起按日最大回撤（负数），按占比升序 */
export const CRISIS_DRAWDOWN_GRID: readonly { shareBps: number; mdd: number }[] = Object.entries(sizing.grid.bond)
  .map(([share, row]) => ({ shareBps: Math.round(Number(share) * 10000), mdd: row.full.mdd }))
  .sort((a, b) => a.shareBps - b.shareBps)

export type CrisisEstimate =
  /** 落在测过的范围里：正好一档（exact）或两档之间插值 */
  | { kind: 'exact' | 'interpolated'; mdd: number; lowerBps: number; upperBps: number }
  /** 低于最低一档：只知道比最低一档浅 */
  | { kind: 'below'; mdd: number; lowerBps: number; upperBps: number }

/** 按 L-113 估算某个股票占比在 2008 级别危机里的最大回撤 */
export function estimateCrisisDrawdown(shareBps: number): CrisisEstimate {
  const grid = CRISIS_DRAWDOWN_GRID
  const first = grid[0]
  if (shareBps < first.shareBps) return { kind: 'below', mdd: first.mdd, lowerBps: first.shareBps, upperBps: first.shareBps }
  for (let i = 0; i < grid.length; i++) {
    const p = grid[i]
    if (shareBps === p.shareBps) return { kind: 'exact', mdd: p.mdd, lowerBps: p.shareBps, upperBps: p.shareBps }
    const q = grid[i + 1]
    if (q && shareBps < q.shareBps) {
      const t = (shareBps - p.shareBps) / (q.shareBps - p.shareBps)
      return { kind: 'interpolated', mdd: p.mdd + t * (q.mdd - p.mdd), lowerBps: p.shareBps, upperBps: q.shareBps }
    }
  }
  const last = grid[grid.length - 1]
  return { kind: 'exact', mdd: last.mdd, lowerBps: last.shareBps, upperBps: last.shareBps }
}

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
      state: 'known'
      shareBps: number
      /** 这个占比在 2008 级别危机里的最大回撤估算 */
      crisis: CrisisEstimate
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
    state: 'known',
    shareBps,
    crisis: estimateCrisisDrawdown(shareBps),
    unclassified,
    asOf: days[0] ?? null,
    undated: days.length < marks.length || marks.some(m => m.source === 'legacy'),
  }
}

const pctText = (bps: number): string => `${Math.round(bps / 100)}%`
const ddText = (mdd: number): string => `−${Math.abs(mdd * 100).toFixed(0)}%`

/** 估算回撤的一句话：「约 −26%」或「比 −19% 浅」 */
export function crisisDrawdownText(crisis: CrisisEstimate): string {
  return crisis.kind === 'below' ? `比 ${ddText(crisis.mdd)} 浅（最低只测到股票 ${pctText(crisis.lowerBps)}）` : `约 ${ddText(crisis.mdd)}`
}

/** 一句话读数，页面与观察盘共用。只报告，不判对错 */
export function equityShareLine(view: EquityShareView): string {
  if (view.state === 'unknown') return `三地股票合计占比暂时算不出：${view.reason}。`
  const head = `三地股票合计约占投资资产的 ${pctText(view.shareBps)}`
  const crisis = `；按含 2008 的 2005 年以来历史估算，这个比例遇到 2008 级别的三地同时暴跌，最大回撤${crisisDrawdownText(view.crisis)}（估算，不是保证）。`
  const notes = [
    view.unclassified.length ? `「${view.unclassified.join('、')}」认不出是不是股票，按非股票算` : '',
    view.undated ? '部分金额没有核对日期' : view.asOf ? `金额最早核对于 ${view.asOf}` : '',
  ].filter(Boolean)
  return head + crisis + (notes.length ? `${notes.join('；')}。` : '')
}
