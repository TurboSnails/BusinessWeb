// 公司页「决策信号汇总」：把研究评级、三情景、DCF、林奇分类与本人决策记录放在一起，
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
    return { id: 'rating', label: '研究评级', verdict: parsed.label, detail: `${ratingNote}；归入${bucket}档${caution}`, direction }
  }
  return { id: 'rating', label: '研究评级', verdict: bucket, detail: ratingNote ? `${rating}（${ratingNote}）` : rating, direction }
}

function scenarioSignal(input: SignalInput): Signal {
  const find = (re: RegExp) => input.scenarios?.find(s => re.test(s.name))?.price
  const base = scenarioPrice(find(/^(基准|中性|Base)/i), input.price)
  const bear = scenarioPrice(find(/^(悲观|Bear)/i), input.price)
  const empty: Signal = { id: 'scenario', label: '三情景', verdict: input.scenarios?.length ? '情景价未认证' : '没有情景', detail: '没有可用的基准情景价', direction: null }
  if (base == null) return empty
  if (!input.price) return { ...empty, verdict: `基准 ${base}`, detail: '缺少可交易的最新价，无法比较' }
  const up = base / input.price - 1
  const down = bear != null ? bear / input.price - 1 : null
  // 没有悲观价，或现价已不高于悲观价：没有往下的空间可比，只看往上
  const odds = up > 0 && down != null && down < 0 ? up / -down : null
  const thin = up >= SIGNAL_RULES.scenarioUp && odds != null && odds < SIGNAL_RULES.scenarioOdds
  return {
    id: 'scenario', label: '三情景',
    verdict: `基准 ${pct(up)}`,
    detail: `基准情景价 ${base}${down != null ? `；悲观 ${bear}（${pct(down)}）` : ''}；按现价 ${input.price}${thin ? `；往上的空间只有往下的 ${odds.toFixed(1)} 倍，不到 ${SIGNAL_RULES.scenarioOdds} 倍，算中性` : ''}`,
    direction: thin ? 0 : up >= SIGNAL_RULES.scenarioUp ? 1 : up < SIGNAL_RULES.scenarioDown ? -1 : 0,
  }
}

function dcfSignal(dcf: DcfSummary | undefined): Signal {
  const source = dcf?.source === 'mine' ? '本人 DCF' : '自动 DCF'
  if (!dcf || dcf.price == null || dcf.mos == null || !Number.isFinite(dcf.mos)) {
    const why = dcf?.status === 'financial' ? '金融企业不适用' : dcf?.status === 'negativeFcf' ? '自由现金流为负，不适用' : dcf?.status === 'outlier' ? '合理价异常，需人工核对' : '暂无可用估值'
    const model = dcf?.status === 'financial' && dcf.model ? `改用 PB-ROE：合理价 ${dcf.currency ?? ''} ${dcf.model.fair.toFixed(2)}（不计入 DCF 判断）`.replace(/\s+/g, ' ') : null
    return { id: 'dcf', label: 'DCF', verdict: why, detail: model ?? '可在快速 DCF 或完整 DCF 页自行测算', direction: null }
  }
  const excluded = autoDcfExclusion(dcf)
  if (excluded) return {
    id: 'dcf', label: 'DCF', verdict: excluded.short,
    detail: `${source}合理价 ${dcf.currency ?? ''} ${dcf.price.toFixed(2)}，不参与判断：${excluded.reason}。可在 DCF 页查看和调整假设`.replace(/\s+/g, ' '),
    direction: null,
  }
  const mineComparable = dcf.source !== 'mine' || (dcf.currentFresh === true && dcf.current != null)
  const below = dcf.buyBelow != null && dcf.current != null && dcf.current <= dcf.buyBelow
  return {
    id: 'dcf', label: 'DCF',
    verdict: `安全边际 ${pct(dcf.mos)}`,
    detail: [`${source}合理价 ${dcf.currency ?? ''} ${dcf.price.toFixed(2)}`.trim(), !mineComparable && '保存时安全边际；缺少同币种新鲜现价，不参与当前判断', below && `现价已低于买入参考价 ${dcf.buyBelow?.toFixed(2)}`, dcf.savedAt && `保存于 ${dcf.savedAt.slice(0, 10)}`].filter(Boolean).join('；'),
    direction: !mineComparable ? null : dcf.mos >= SIGNAL_RULES.dcfMos ? 1 : dcf.mos < SIGNAL_RULES.dcfDown ? -1 : 0,
  }
}

function lynchSignal(lynch: SignalInput['lynch'], status: SignalInput['lynchStatus'] = 'ready'): Signal {
  if (!lynch) {
    const detail = status === 'loading' ? '分类数据加载中'
      : status === 'failed' ? '分类数据加载失败'
      : '该公司未覆盖林奇分类'
    return { id: 'lynch', label: '林奇分类', verdict: '暂无', detail, direction: null }
  }
  return {
    id: 'lynch', label: '林奇分类', verdict: `${lynch.type} · 关注度${lynch.attention}`, detail: lynch.moat ?? '同类内关注度按统一规则计算',
    // 「待定」= 估值输入缺失，不参与分歧判断
    direction: lynch.attention === '高' ? 1 : lynch.attention === '低' ? -1 : lynch.attention === '中' ? 0 : null,
  }
}

const withOutdated = (s: Signal, reason: string | undefined): Signal =>
  reason ? { ...s, direction: null, detail: `${s.detail}；不参与方向：${reason}` } : s

const NAMES: Record<Signal['id'], string> = { rating: '研究评级', scenario: '三情景', dcf: 'DCF', lynch: '林奇分类', decision: '我的决策' }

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
  if (d) signals.push({ id: 'decision', label: '我的决策', verdict: DECISION_ACTIONS[d.action], detail: `${d.count} 个版本；下次检查 ${d.nextCheck}`, direction: null })

  const positive = signals.filter(s => s.direction === 1).map(s => NAMES[s.id])
  const negative = signals.filter(s => s.direction === -1).map(s => NAMES[s.id])
  const conflicts: string[] = []
  if (positive.length && negative.length) conflicts.push(`${positive.join('、')}偏积极，而${negative.join('、')}偏谨慎：先弄清是模型假设、数据时点还是研究结论不同，再决定是否行动。`)
  const bucket = ratingBucket(input.rating)
  if (d && (d.action === 'buy' || d.action === 'plan-buy' || d.action === 'adjust') && bucket === '回避') conflicts.push(`你最近的决策是「${DECISION_ACTIONS[d.action]}」，但${input.outdated?.rating ? '财报前的' : '最新'}研究评级为回避：按决策记录复查证伪条件。`)

  const notes: string[] = []
  if (input.priceStale) notes.push(`价格锚点${input.priceDate ? ` ${input.priceDate}` : ''}已过期，情景比较仍按旧价；本人 DCF 不据此产生当前方向。`)
  if (d && d.nextCheck <= input.today) notes.push(`决策记录的检查日 ${d.nextCheck} 已到，请到候选池复查。`)
  // 至少两项参与才谈得上一致或分歧
  const usable = signals.filter(s => s.direction !== null).map(s => NAMES[s.id])
  const leaning = [...positive, ...negative]
  if (usable.length < 2) notes.push(`可用信号不足：${usable.length ? `只有${usable[0]}可参与` : '没有信号可参与'}，得不出一致或分歧的结论。`)
  else if (conflicts.length) return { signals, conflicts, notes }
  else if (!leaning.length) notes.push('可比较的信号都为中性，没有明显方向。')
  else if (leaning.length === 1) notes.push(`只有${leaning[0]}${positive.length ? '偏积极' : '偏谨慎'}，其余为中性，没有发现分歧。`)
  else notes.push(positive.length ? '有方向的信号都偏积极，没有发现分歧；仍需核对数据时点与假设。' : '有方向的信号都偏谨慎，没有发现分歧。')
  return { signals, conflicts, notes }
}
