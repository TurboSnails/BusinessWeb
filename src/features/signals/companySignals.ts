// 公司页「几种算法比一比」：把研究评级、三情景、DCF、林奇分类与本人决策记录放在一起，
// 标出方向不一致之处。规则固定、可复核，只帮助发现分歧，不是买卖建议。
import type { DcfSummary } from '../dcf/filter'
import { autoDcfExclusion } from '../dcf/participation'
import type { ScenarioPrice } from '../../data/scenarioPrice'
import { DECISION_ACTIONS, type DecisionAction } from '../candidates/validation'
import { ratingBucket, type RatingBucket } from './ratingBucket'
import { parseRating } from '../research/rating'
export { ratingBucket, type RatingBucket }

/** 偏积极 / 中性 / 偏谨慎；null 表示数据不足，不参与分歧判断 */
export type Direction = 1 | 0 | -1 | null
export interface Signal {
  id: 'rating' | 'scenario' | 'dcf' | 'lynch' | 'decision'
  label: string
  verdict: string
  detail: string
  direction: Direction
}
export interface SignalInput {
  rating: string
  /** 评级来自专题笔记时的来源标签（如「专题笔记 2026-12-06」）：结论显示笔记原话 */
  ratingNote?: string
  /** 已核验可交易的最新价；未知时情景与 DCF 只给数据，不判断方向 */
  price?: number
  priceDate?: string
  priceStale?: boolean
  scenarios?: { name: string; price: ScenarioPrice }[]
  dcf?: DcfSummary
  lynch?: { type: string; attention: string; moat?: string }
  /** 林奇数据加载态：与 lynch 缺失配合，区分加载中 / 失败 / 未覆盖 */
  lynchStatus?: 'loading' | 'failed' | 'ready'
  decision?: { action: DecisionAction; nextCheck: string; count: number }
  /** 研究早于最近财报的原因（reportFreshness 的 outdatedReason）：结论与数字照常显示，但不计入方向 */
  outdated?: { rating?: string; scenario?: string }
  today: string
}
export interface SignalSummary { signals: Signal[]; conflicts: string[]; notes: string[] }

/** 公司页给外行看的名字：评级、三情景、DCF、林奇分类、本人决策 */
export const SIGNAL_NAMES: Record<Signal['id'], string> = { rating: '本站的看法', scenario: '按正常情况估', dcf: '按现金流算', lynch: '公司类型', decision: '我的决定' }

// 估值本身有误差：小幅低于现价算中性，明显低于才记为偏谨慎。
// 三情景要算偏积极，除了基准高出 15%，往上的空间还得至少是往下（到悲观价）的两倍，与公司页「2:1 研究门槛」同一条线
export const SIGNAL_RULES = { scenarioUp: 0.15, scenarioOdds: 2, scenarioDown: -0.05, dcfMos: 0.2, dcfDown: -0.1 } as const
const pct = (v: number): string => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(0)}%`

/** 情景价数值（区间取下限）；缺失、非每股价写法或偏离现价 10 倍以上（口径不同）时返回 null */
function scenarioPrice(p: ScenarioPrice | undefined, price: number | undefined): number | null {
  const v = p?.status === 'ok' ? p.value : null
  if (v == null || !Number.isFinite(v) || v <= 0) return null
  return price && (v < price * 0.1 || v > price * 10) ? null : v
}

const CAUTION_WORD: [RegExp, string][] = [[/不追/, '不追价'], [/高风险/, '高风险'], [/高位/, '高位'], [/透支/, '透支']]

function ratingSignal(rating: string, ratingNote?: string): Signal {
  const bucket = ratingBucket(rating)
  const direction = bucket === '优先关注' ? 1 : bucket === '回避' ? -1 : bucket === '未估值' ? null : 0
  const parsed = parseRating(rating)
  // 专题笔记评级用笔记原话作结论（「高质量不追价」不再显示成「观察」），档位与谨慎修饰写进依据；方向仍按档位
  if (ratingNote && parsed.label && parsed.label !== bucket) {
    const caution = parsed.caution ? `，谨慎：${CAUTION_WORD.find(([re]) => re.test(parsed.label))?.[1] ?? '谨慎'}` : ''
    return { id: 'rating', label: SIGNAL_NAMES.rating, verdict: parsed.label, detail: `${ratingNote}；归入${bucket}档${caution}`, direction }
  }
  return { id: 'rating', label: SIGNAL_NAMES.rating, verdict: bucket, detail: ratingNote ? `${rating}（${ratingNote}）` : rating, direction }
}

function scenarioSignal(input: SignalInput): Signal {
  const find = (re: RegExp) => input.scenarios?.find(s => re.test(s.name))?.price
  const base = scenarioPrice(find(/^(基准|中性|Base)/i), input.price)
  const bear = scenarioPrice(find(/^(悲观|Bear)/i), input.price)
  const empty: Signal = { id: 'scenario', label: SIGNAL_NAMES.scenario, verdict: input.scenarios?.length ? '情景价未认证' : '没有情景', detail: '没有能用的估价', direction: null }
  if (base == null) return empty
  if (!input.price) return { ...empty, verdict: `基准 ${base}`, detail: '缺少可交易的最新价，无法比较' }
  const up = base / input.price - 1
  const down = bear != null ? bear / input.price - 1 : null
  // 没有悲观价，或现价已不高于悲观价：没有往下的空间可比，只看往上
  const odds = up > 0 && down != null && down < 0 ? up / -down : null
  const thin = up >= SIGNAL_RULES.scenarioUp && odds != null && odds < SIGNAL_RULES.scenarioOdds
  return {
    id: 'scenario', label: SIGNAL_NAMES.scenario,
    verdict: `基准 ${pct(up)}`,
    detail: `正常情况值 ${base}${down != null ? `；坏的情况 ${bear}（${pct(down)}）` : ''}；现价 ${input.price}${thin ? `；往上的空间只有往下的 ${odds.toFixed(1)} 倍，不到 ${SIGNAL_RULES.scenarioOdds} 倍，只算一般` : ''}`,
    direction: thin ? 0 : up >= SIGNAL_RULES.scenarioUp ? 1 : up < SIGNAL_RULES.scenarioDown ? -1 : 0,
  }
}

function dcfSignal(dcf: DcfSummary | undefined): Signal {
  const source = dcf?.source === 'mine' ? '本人 DCF' : '自动 DCF'
  if (!dcf || dcf.price == null || dcf.mos == null || !Number.isFinite(dcf.mos)) {
    const why = dcf?.status === 'financial' ? '这种算法不适合它' : dcf?.status === 'negativeFcf' ? '还在往外花钱，算不了' : dcf?.status === 'outlier' ? '算出来离谱，不用' : '没有数'
    const model = dcf?.status === 'financial' && dcf.model ? `改用 PB-ROE：合理价 ${dcf.currency ?? ''} ${dcf.model.fair.toFixed(2)}（不计入 DCF 判断）`.replace(/\s+/g, ' ') : null
    return { id: 'dcf', label: SIGNAL_NAMES.dcf, verdict: why, detail: model ?? '想自己算，点页首「DCF 估值」', direction: null }
  }
  const excluded = autoDcfExclusion(dcf)
  if (excluded) return {
    id: 'dcf', label: SIGNAL_NAMES.dcf, verdict: excluded.short,
    detail: `${source}合理价 ${dcf.currency ?? ''} ${dcf.price.toFixed(2)}，不参与判断：${excluded.reason}。可在 DCF 页查看和调整假设`.replace(/\s+/g, ' '),
    direction: null,
  }
  const mineComparable = dcf.source !== 'mine' || (dcf.currentFresh === true && dcf.current != null)
  const below = dcf.buyBelow != null && dcf.current != null && dcf.current <= dcf.buyBelow
  return {
    id: 'dcf', label: SIGNAL_NAMES.dcf,
    verdict: `安全边际 ${pct(dcf.mos)}`,
    detail: [`${source}合理价 ${dcf.currency ?? ''} ${dcf.price.toFixed(2)}`.trim(), !mineComparable && '保存时安全边际；缺少同币种新鲜现价，不参与当前判断', below && `现价已低于买入参考价 ${dcf.buyBelow?.toFixed(2)}`, dcf.savedAt && `保存于 ${dcf.savedAt.slice(0, 10)}`].filter(Boolean).join('；'),
    direction: !mineComparable ? null : dcf.mos >= SIGNAL_RULES.dcfMos ? 1 : dcf.mos < SIGNAL_RULES.dcfDown ? -1 : 0,
  }
}

function lynchSignal(lynch: SignalInput['lynch'], status: SignalInput['lynchStatus'] = 'ready'): Signal {
  if (!lynch) {
    const detail = status === 'loading' ? '分类数据加载中'
      : status === 'failed' ? '分类数据加载失败'
      : '这家还没有分类'
    return { id: 'lynch', label: SIGNAL_NAMES.lynch, verdict: '暂无', detail, direction: null }
  }
  return {
    id: 'lynch', label: SIGNAL_NAMES.lynch, verdict: `${lynch.type} · 关注度${lynch.attention}`, detail: lynch.moat ?? '同类内关注度按统一规则计算',
    // 「待定」= 估值输入缺失，不参与分歧判断
    direction: lynch.attention === '高' ? 1 : lynch.attention === '低' ? -1 : lynch.attention === '中' ? 0 : null,
  }
}

const withOutdated = (s: Signal, reason: string | undefined): Signal =>
  reason ? { ...s, direction: null, detail: `${s.detail}；这项不算数：${reason}` } : s

export function companySignals(input: SignalInput): SignalSummary {
  const scenario = scenarioSignal(input)
  const signals = [
    withOutdated(ratingSignal(input.rating, input.ratingNote), input.outdated?.rating),
    // 本来就没有可用情景价时保留原说明
    scenario.direction === null ? scenario : withOutdated(scenario, input.outdated?.scenario),
    dcfSignal(input.dcf),
    lynchSignal(input.lynch, input.lynchStatus),
  ]
  const d = input.decision
  if (d) signals.push({ id: 'decision', label: SIGNAL_NAMES.decision, verdict: DECISION_ACTIONS[d.action], detail: `${d.count} 个版本；下次检查 ${d.nextCheck}`, direction: null })

  const positive = signals.filter(s => s.direction === 1).map(s => SIGNAL_NAMES[s.id])
  const negative = signals.filter(s => s.direction === -1).map(s => SIGNAL_NAMES[s.id])
  const conflicts: string[] = []
  if (positive.length && negative.length) conflicts.push(`「${positive.join('」「')}」看着不错，「${negative.join('」「')}」说要小心。先弄清为什么不一样，再决定要不要动。`)
  const bucket = ratingBucket(input.rating)
  if (d && (d.action === 'buy' || d.action === 'plan-buy' || d.action === 'adjust') && bucket === '回避') conflicts.push(`你最近的决定是「${DECISION_ACTIONS[d.action]}」，但${input.outdated?.rating ? '财报前的' : '最新'}看法是回避：回去看看当时写的卖出条件有没有出现。`)

  const notes: string[] = []
  if (input.priceStale) notes.push(`报价${input.priceDate ? `（${input.priceDate}）` : ''}太旧了，这里仍按旧价比；自己算的那份不和旧价比。`)
  if (d && d.nextCheck <= input.today) notes.push(`你定的检查日 ${d.nextCheck} 到了，去候选池再看一眼。`)
  // 至少两项参与才谈得上一致或分歧
  const usable = signals.filter(s => s.direction !== null).map(s => SIGNAL_NAMES[s.id])
  const leaning = [...positive, ...negative]
  if (usable.length < 2) notes.push(`能用的太少：${usable.length ? `只有「${usable[0]}」这一项算数` : '没有一项算数'}，比不出什么。`)
  else if (conflicts.length) return { signals, conflicts, notes }
  else if (!leaning.length) notes.push('几种算法都说一般，不算便宜也不算贵。')
  else if (leaning.length === 1) notes.push(`只有「${leaning[0]}」${positive.length ? '看着不错' : '说要小心'}，其余${usable.length < signals.length ? '算数的' : ''}都说一般，没有互相打架。`)
  else notes.push(positive.length ? '说得上好坏的几项都看着不错，没有互相打架；买之前还是要看数据新不新。' : '说得上好坏的几项都说要小心，没有互相打架。')
  return { signals, conflicts, notes }
}
