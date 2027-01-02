// 按新目标（2026-12-06 用户确认）复算已有研究的候选：只是描述，不改任何研究的原结论（研究登记簿 L-142）。
// 2026-12-22 从头重测后有更正，覆盖数字在 rebacktest.ts。
// 数据由 docs/research/objective-rescore-2026-12-06/scripts/build_site.py 生成，页面只读这个文件，不手抄数字。
// 新目标：和基准（一直满仓持有：美股标普 500、A / 港股本地指数，单项研究用它替代的指数）比，
// 年化多出的百分点 > 最大回撤加深的百分点（回撤取正值，变浅记负），且年化不低于基准 − 1 个百分点；不设回撤上限，但报告 2008 级别危机的最深回撤。
import controls from './published-controls.json'
import raw from './objective-rescore.json'
import { LOWVOL_CANDIDATE } from './lowvol-broad'
import { recheckOf } from './rebacktest'

export type ObjStatus = 'pass' | 'guard' | 'fail'

export interface Comparison {
  label: string
  cagr: number
  mdd: number
  dR: number
  dD: number
  pass: boolean
  /** 未标注用途的旧记录只作原研究对照，不能据此推断可替换现行规则。 */
  kind?: 'rule' | 'exposure' | 'equalWeight' | 'market'
}

export interface ObjCandidate {
  study: string
  key: string
  label: string
  market: string
  window: string[]
  cagr: number
  mdd: number
  hold: { label: string; cagr: number; mdd: number }
  dR: number
  dD: number
  status: ObjStatus
  comparison?: Comparison
  /** L-157 指定保留原标签时，另列重测对持有的算术结果。 */
  retestStatus?: ObjStatus
  controlNote?: string
  verdict: string
  /** 2008 级别危机里的最深回撤（%）：crisis = 研究单列的 2008 段；window = 含 2008 的整段最深（不浅于 2008 那次）；replay = 按指数回放 */
  worstDd2008?: number
  worstDd2008Basis?: 'crisis' | 'window' | 'replay'
  /** 2026-12-22 更正前的读数；没更正的不填 */
  before?: { cagr: number; mdd: number; dR: number; dD: number; status: ObjStatus }
}

interface CagrMdd { cagr: number; mdd: number }
interface OwnerVerdict { window: string[]; portfolio: CagrMdd; spy: CagrMdd; qqq: CagrMdd; dR: number; dD: number; status: ObjStatus }

export interface ObjectiveData {
  asOf: string
  ledger: string
  guardrailPp: number
  counts: {
    rows: number
    scorable: number
    pass: number
    guard: number
    fail: number
    unscorable: number
    passMoreAndShallower: number
    passSlightlyLessButShallower: number
    passDeeperButMore: number
  }
  candidates: ObjCandidate[]
  owner: {
    pricesAsOf: string
    riskyShare: number
    cashWeight: number
    weights: Record<string, number>
    real: OwnerVerdict
    pureBeta: OwnerVerdict
    crises: { id: string; label: string; start: string; end: string; mdd: number; spy: number; qqq: number }[]
    simultaneousWorst: number
    sizing: { share: number; dd2008: number; dd2000: number }[]
  }
}

/** L-142 当时的原始记录，只用来核对，不直接上页面 */
export const OBJECTIVE_RAW = raw as unknown as ObjectiveData

/** 两位小数的百分点，带正负号（负号用 −） */
export const pp = (n: number): string => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(2)}`

const rounded = (n: number) => Number(n.toFixed(2))

// 只比较同一窗口的已发布汇总值。先按原精度判定，再舍入供界面显示。
function compare(s: CagrMdd, b: CagrMdd, label: string, kind: Comparison['kind']): Comparison {
  const dR = s.cagr - b.cagr
  const dD = Math.abs(s.mdd) - Math.abs(b.mdd)
  return {
    label, kind, cagr: rounded(b.cagr), mdd: rounded(b.mdd),
    dR: rounded(dR), dD: rounded(dD), pass: dR > dD && dR >= -OBJECTIVE_RAW.guardrailPp,
  }
}

function alignControls(c: ObjCandidate): ObjCandidate {
  // 这两份原报告中 H 和 EW 同池同币种。l092H 是原池的沪深 300 基准，不能重复使用。
  if (c.study === 'L-099' && (c.key === 'C1' || c.key === 'C2')) {
    const us = c.key === 'C1'
    const x = us ? controls['L-099/C1'] : controls['L-099/C2']
    const { label, cagr, mdd, dR, dD } = compare(x.strategy, x.hold, us ? '持有 SPY' : '持有沪深 300 全收益', 'market')
    return {
      ...c, hold: { label, cagr, mdd }, dR, dD,
      comparison: compare(x.strategy, x.equalWeight, us ? '美元池五只等权' : '人民币池四只等权', 'equalWeight'),
      controlNote: 'L-099 用各自池内的月度等权作对照。两组均未通过原进攻型门槛，不能据此推广原池规则。',
    }
  }
  if (c.study === 'L-058' && c.key === 'C1') {
    const x = controls['L-058/C1']
    const { label, cagr, mdd, dR, dD } = compare(x.strategy, x.hold, '满仓持有盈富 B100', 'market')
    const h = controls['L-058/holdout']
    const full = compare(h.strategy, h.hold, label, 'market')
    const avg = compare(h.strategy, h.sameExposure, '同平均仓位', 'exposure')
    return {
      ...c, hold: { label, cagr, mdd }, dR, dD,
      comparison: compare(x.strategy, x.sameExposure, '同平均仓位 Bavg', 'exposure'),
      controlNote: `L-058 留出段按新目标对满仓盈富 ${pp(full.dR)} / ${pp(full.dD)}，对同平均仓位 ${pp(avg.dR)} / ${pp(avg.dD)}。原检验触发留出否决，结论仍为不通过。`,
    }
  }
  // L-157 审计 V5 只列这三个候选。主基准仍是同权重持有，人民币标普单独列示。
  if ((c.study === 'L-102' && c.key === 'C1') || (c.study === 'L-106' && (c.key === 'C1' || c.key === 'C2'))) {
    const source = controls[c.study]
    const strategy = c.key === 'C2' ? controls['L-106'].C2 : source.C1
    return { ...c, comparison: compare(strategy, source.market, '标普 500（人民币）', 'market') }
  }
  return c
}

/** 用 2026-12-22 重测的数字覆盖（rebacktest.ts） */
function corrected(c: ObjCandidate): ObjCandidate {
  const r = recheckOf(c.study, c.key)
  if (!r) return alignControls(c)
  const preserve = c.study === 'L-117' && c.key === 'C2'
  return {
    ...c, window: r.window, cagr: r.cagr, mdd: r.mdd, hold: r.hold, dR: r.dR, dD: r.dD,
    status: preserve ? c.status : r.status,
    retestStatus: preserve ? r.status : undefined,
    controlNote: preserve ? r.why : undefined,
    comparison: r.comparison,
    worstDd2008: r.crisis2008 ?? (c.worstDd2008Basis === 'window' ? r.mdd : c.worstDd2008),
    worstDd2008Basis: r.crisis2008 == null ? c.worstDd2008Basis : 'crisis',
    before: { cagr: c.cagr, mdd: c.mdd, dR: c.dR, dD: c.dD, status: c.status },
  }
}

/** 过线、被护栏挡、不过线各多少（从候选重数，更正后仍对得上） */
export function tally(list: readonly ObjCandidate[]): Pick<ObjectiveData['counts'], 'pass' | 'guard' | 'fail' | 'passMoreAndShallower' | 'passSlightlyLessButShallower' | 'passDeeperButMore'> {
  const pass = list.filter(c => c.status === 'pass')
  return {
    pass: pass.length,
    guard: list.filter(c => c.status === 'guard').length,
    fail: list.filter(c => c.status === 'fail').length,
    passMoreAndShallower: pass.filter(c => c.dR >= 0 && c.dD <= 0).length,
    passSlightlyLessButShallower: pass.filter(c => c.dR < 0).length,
    passDeeperButMore: pass.filter(c => c.dR >= 0 && c.dD > 0).length,
  }
}

const candidates = OBJECTIVE_RAW.candidates.map(corrected)
export const OBJECTIVE: ObjectiveData = { ...OBJECTIVE_RAW, candidates, counts: { ...OBJECTIVE_RAW.counts, ...tally(candidates) } }

export const OBJ_STATUS_ORDER: ObjStatus[] = ['pass', 'guard', 'fail']
export const OBJ_STATUS_LABEL: Record<ObjStatus, string> = { pass: '过线', guard: '被护栏挡', fail: '不过线' }
export const OBJ_STATUS_HINT: Record<ObjStatus, string> = {
  pass: '年化多出的大于回撤加深的，且年化最多少 1 个百分点',
  guard: '回撤浅得多，但年化比基准少 1 个百分点以上',
  fail: '回撤加深的比年化多出的还多',
}

/** 回撤百分比（输入为负数，如 −22.26） */
export const ddPct = (n: number): string => `−${Math.abs(n).toFixed(1)}%`

export function candidatesFor(entryId: string): ObjCandidate[] {
  return OBJECTIVE.candidates.filter(c => c.study === entryId)
}

/** L-142 之后按同一标准补算的研究（不计入上面的计数和候选列表） */
export const LATER_CANDIDATES: ObjCandidate[] = [LOWVOL_CANDIDATE]

export function findCandidate(study: string, key: string): ObjCandidate {
  const c = [...OBJECTIVE.candidates, ...LATER_CANDIDATES].find(x => x.study === study && x.key === key)
  if (!c) throw new Error(`objective-rescore: 找不到 ${study} ${key}`)
  return c
}

/** 一项研究里最好的写法：先看状态（过线 > 被护栏挡 > 不过线），同状态比「年化多出 − 回撤加深」 */
export function bestOf(list: readonly ObjCandidate[]): ObjCandidate | null {
  if (!list.length) return null
  return [...list].sort((a, b) => OBJ_STATUS_ORDER.indexOf(a.status) - OBJ_STATUS_ORDER.indexOf(b.status) || (b.dR - b.dD) - (a.dR - a.dD))[0]
}

export interface EntryObjective { best: ObjCandidate; total: number; passCount: number }

export function entryObjective(entryId: string): EntryObjective | null {
  const list = candidatesFor(entryId)
  const best = bestOf(list)
  return best ? { best, total: list.length, passCount: list.filter(c => c.status === 'pass').length } : null
}

/** 2008 级别危机最深回撤的一句话；窗口不含 2008 时说明 */
export function worst2008Text(c: ObjCandidate): string {
  if (c.worstDd2008 == null) return '窗口不含 2008'
  if (c.worstDd2008Basis === 'crisis') return `2008 段最深 ${ddPct(c.worstDd2008)}`
  if (c.worstDd2008Basis === 'replay') return `2008 回放 ${ddPct(c.worstDd2008)}`
  return `含 2008 的整段最深 ${ddPct(c.worstDd2008)}`
}

/** 值得看的过线项（数字从数据文件读） */
export const NOTABLE_PASSES: { study: string; key: string; note: string }[] = [
  { study: 'L-077', key: 'K2', note: '板块轮动 + 管理期货；原研究判不通过，现按新目标另建前推 L-141（2027-01 起，2029-12 第一次判）。' },
  { study: 'L-078', key: 'R2', note: '谷底回补 + 管理期货；前推 L-086 进行中；对一直持有的超额 DSR 只有 0.01，2010 年以后跑输持有。' },
  { study: 'L-098', key: 'C2', note: '港股高股息 ETF 实盘代替盈富；窗口不含 2008，2008 年高股息指数跌 −49.7%，境内 ETF 每年比指数少约 3 个百分点。' },
  { study: 'L-093', key: 'C1', note: '可转债双低；回撤比转债指数深 0.8 个百分点，但年化多 7.4；只有 2018 年起的数据，前推进行中。' },
  { study: 'L-096', key: 'C1', note: 'A 股五月卖出半仓；好处主要来自 2008、2015 两次夏季大跌，近几年在付保费。' },
  { study: 'L-137', key: 'C2', note: '沪深 300 + 商品 carry（期货）；超预算探索，只能当线索。' },
]

/** 字面过线、但不要当真的 */
export const NOT_SERIOUS: { study: string; key: string; note: string }[] = [
  { study: 'L-092', key: 'C1', note: '换池检验里原池在 5,985 种组合排第 1，成绩来自挑中了这个池子。' },
  { study: 'L-135', key: 'C1', note: '公开发表后的超额明显衰减，原研究只判部分成立。' },
  { study: 'L-037', key: 'S2', note: '2015 年后已失效（近期体检 2023 年起年化落后约 10 个百分点）。' },
  { study: 'L-055', key: 'C1', note: '要把美股放到 1.3 倍，需要借钱；默认不借。' },
]
