import { isCalendarDate } from '../../utils/datasetEnvelope'
import { confirmedOfficialMonth } from '../combined-strategy/freshness'
import { nyClock, price, type QqqRiskState } from '../combined-strategy/qqqRisk'
import { HEAT_LABEL, TIER_EQUITY_SHARE, TIER_LABEL } from '../combined-strategy/labels'
import type { CombinedStrategyFile } from '../combined-strategy/types'
import type { Board } from './model'
import { number, stale, statusOf } from './marketMetrics'
import type { PostureSnapshot } from './posture'
import { plainStatus } from './plainStatus'
import type { Reading } from './types'

export type Tone = 'risk' | 'watch' | 'support' | 'neutral' | 'unknown'
export const toneNames: Record<Tone, string> = {
  risk: '风险预警', watch: '需关注', support: '好消息', neutral: '一般', unknown: '数据不足',
}

// 按指标的实际含义着色。融资增长、资金净多和行业相对领先都不等于买入信号。
const tones: Record<string, Tone> = {
  萨姆规则触发: 'risk', 盈利下行: 'risk', 同比为负: 'risk',
  估值偏高: 'watch', 宽度未过半: 'watch', 景气收缩: 'watch', 杠杆偏高: 'watch',
  外部利率抬升: 'watch', 南向净流出: 'watch', 超预期偏少: 'watch', 接近分界: 'watch',
  估值偏低: 'support', 宽度过半: 'support', 盈利扩张: 'support', 同比为正: 'support',
  多数超预期: 'support', 景气扩张: 'support', 萨姆规则未触发: 'support',
  资料不足: 'unknown', 待更新: 'unknown', 宽度待补: 'unknown',
}

export function signalOf(r: Reading, board: Board) {
  let status = statusOf(r, board.day)
  let metric = r.metrics[0]
  // 纳指估值定档依据远期 PE 分位，不能用较新的滚动 PE 替它背书。
  if (board.market === 'qqq' && r.id === 'valuation' && status.startsWith('估值')) {
    const forward = r.metrics.find(m => m.label === '纳指100远期PE')
    if (!forward) status = '仅报读数'
    else {
      metric = forward
      if (stale(metric, board.day)) status = '待更新'
    }
  }
  const last = metric?.points.at(-1)
  const tone = tones[status] ?? 'neutral'
  return { status, word: plainStatus(status), tone, metric, last }
}

/** QQQ 回撤提醒读不到或过期时的说明；正常与加载中为 null */
export function qqqRiskNote(risk?: QqqRiskState | null): string | null {
  if (!risk || risk.status === 'loading' || risk.status === 'ready') return null
  return risk.status === 'stale' ? `200 日线提醒的数据停在 ${risk.date}，暂不判断` : '200 日线提醒暂缺，暂不判断'
}

export function marketFocus(board: Board) {
  const signals = board.readings.map(r => {
    const signal = signalOf(r, board)
    return { id: r.id, index: r.metrics.indexOf(signal.metric), ...signal }
  })
  const alert = signals.find(s => s.tone === 'risk') ?? signals.find(s => s.tone === 'watch')
  const breadth = signals.find(s => s.id === 'trend' && s.status === '宽度过半')
  const focus = alert ?? breadth
  if (!focus?.last) return { tone: 'unknown' as const, fact: '有几项数据还没到', action: '等数据到齐再看，先不用做什么。' }
  const { status, tone, metric, last } = focus
  const fact = focus.id === 'trend' ? number(last[1]) + metric.unit + ' 的股票，价格高过自己近 200 天的平均价' : metric.label.replace('（外部）', '') + ' ' + number(last[1]) + metric.unit
  const actions = {
    trend: status === '宽度未过半' ? '走势好的只是少数公司，先别追高。过了 50% 再看。' : '不是只靠几家大公司在涨。不用做什么。',
    macro: status === '外部利率抬升' ? '美国加息时，港股会有压力。先别急着加。' : '先看看手里的现金够不够用。',
    earnings: '看看自己买得最多的几家公司，赚的钱有没有变少。',
    liquidity: '不要借钱买股票。',
    valuation: '别因为最近涨得多就去追。',
    themes: '看看自己的股票是不是都挤在一个行业。',
  }
  return { tone, fact, action: actions[focus.id], date: last[0], dimension: focus.id, index: focus.index }
}

/** 每日页的一行：QQQ 回撤提醒触发时排在六维读数之前，其余沿用 marketFocus */
export function dailyFocus(board: Board, qqq?: QqqRiskState | null) {
  const found = marketFocus(board)
  // 负号与全站一致
  const focus = { ...found, fact: found.fact.replace(' -', ' −') }
  const reading = board.readings.find(r => r.id === focus.dimension)
  const state = reading ? signalOf(reading, board).word : toneNames[focus.tone]
  if (board.market !== 'qqq') return { ...focus, state, note: null }
  if (qqq?.status !== 'ready' || !qqq.reading.triggered) return { ...focus, state, note: qqqRiskNote(qqq) }
  const { close, dev200, drawdown, date } = qqq.reading
  const other = focus.tone === 'risk' || focus.tone === 'watch' ? `还有一条：${state}。` : ''
  return {
    tone: 'risk' as const, state: '跌得有点多', note: null, date,
    fact: `收盘 ${price(close)}，比近 200 天的平均价低 ${(Math.abs(dev200) * 100).toFixed(1)}%`,
    action: `比一年里最高时低 ${(Math.abs(drawdown) * 100).toFixed(1)}%。只是提醒，不用改股票比例。${other}`,
  }
}

// 只用综合策略的正式档定目标，日线用于交叉核对。月中诊断与全球压力均不改仓位。
export function officialPlan(file: CombinedStrategyFile, posture: PostureSnapshot, now: string | Date, cap: number) {
  const { official, nextReview, heat, macroTier, steps } = file.current
  const today = typeof now === 'string' ? now : nyClock(now).date
  const generated = new Date(file.generatedAt)
  const prior = posture.lastOfficial
  const month = confirmedOfficialMonth(official, now, file.generatedAt)
  if (!month || !official?.tier || !Object.hasOwn(TIER_EQUITY_SHARE, official.tier) ||
      posture.stale || posture.partial || posture.date > today || !prior || prior.date > posture.date ||
      prior.date.slice(0,7) !== month || prior.final !== official.tier ||
      !Number.isFinite(generated.getTime()) || nyClock(generated).date > today ||
      nyClock(generated).date < prior.date || !Number.isFinite(cap) || cap < 0 || cap > 100) return null
  const share = TIER_EQUITY_SHARE[official.tier]
  // 只有策略快照与最近日线同步、预估档和正式档相同时，才引用该格的操作提示。
  const aligned = macroTier === official.tier && posture.final === macroTier && nyClock(generated).date >= posture.date
  const action = aligned && heat && Object.hasOwn(HEAT_LABEL, heat) && Array.isArray(steps)
    ? steps.find(step => step?.title === '做法')?.text : null
  return {
    guidance: heat && typeof action === 'string' && action ? { label: HEAT_LABEL[heat], action } : null,
    tier: TIER_LABEL[official.tier], share: Math.round(100 * share), target: Math.round(cap * share),
    date: prior.date, unchanged: official.previousTier === official.tier,
    previous: official.previousTier && Object.hasOwn(TIER_EQUITY_SHARE, official.previousTier)
      ? Math.round(cap * TIER_EQUITY_SHARE[official.previousTier]) : null,
    review: isCalendarDate(nextReview) && nextReview >= today ? nextReview : null,
  }
}
