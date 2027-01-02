import { latestReadySession } from '../../../scripts/lib/trading-calendar.mjs'
import type { ForwardEvidence } from '../strategy-guide/forwardEvidence'
import { datasetFreshness, parseDatasetMeta } from '../../utils/datasetEnvelope'
import { beijingTime, GUIDE_CLOSE, nextDomesticWindow } from './model'

/** 排名日收盘后才提示核对，本月最后一个换仓日收盘后不再催办。 */
export function currentBondWindow(now: Date) {
  const window = nextDomesticWindow(now)
  return window && now.getTime() >= beijingTime(window.rankDate, GUIDE_CLOSE) ? window : null
}

/** 只判断新开仓的风险提示。已有持仓的公告、换仓核对不以估值是否可用为前提。 */
export function bondEntry(raw: unknown, now: Date) {
  const latest = (raw as { latest?: { date: string; medPremium: number; pctPremium: number } } | null)?.latest
  const meta = parseDatasetMeta(raw)
  const waiting = { state: '待更新', action: '估值数据待更新，先不开新仓。', latest: null } as const
  if (!latest || !meta.success || meta.data.status !== 'complete' || Date.parse(meta.data.generatedAt) > now.getTime()
    || !Number.isFinite(latest.medPremium) || !Number.isFinite(latest.pctPremium)
    || latest.pctPremium < 0 || latest.pctPremium > 100 || latest.date !== meta.data.asOf
    || latest.date !== latestReadySession('cn', now, GUIDE_CLOSE)) return waiting
  const risk = datasetFreshness(meta.data, now)
  if (risk.partial || risk.stale) return waiting
  if (latest.pctPremium >= 90) return { state: '暂缓', action: '估值偏高，新开仓先等。', latest } as const
  const window = nextDomesticWindow(now)
  if (!window) return { state: '待更新', action: '换仓日期待确认，先不开新仓。', latest } as const
  if (now.getTime() < beijingTime(window.rankDate, GUIDE_CLOSE))
    return { state: '按计划', action: '等月底新名单公布后再核对。', latest } as const
  return { state: '核对', action: '先核对新名单、强赎与信用风险，核实前推前不新增。', latest } as const
}

/** 估值只负责风险提示。首页与行动清单对未持有者同时检查前推证据。 */
export function bondAdvice(raw: unknown, now: Date, review?: ForwardEvidence) {
  const entry = bondEntry(raw, now)
  if (review?.state === 'failed' || review?.state === 'limited') {
    return { ...entry, state:'暂缓', action: review.state === 'failed'
      ? '前推不成立，暂停新增。' : '前推未能确认，仅作历史比较。' } as const
  }
  if (entry.state === '暂缓' || entry.state === '待更新') return entry
  if (review?.state !== 'confirmed' && review?.state !== 'pending') {
    return { ...entry, state:'待更新', action:'前推记录待核对，暂停新增。' } as const
  }
  return { ...entry, state:'模拟', action: entry.state === '核对'
    ? '仅模拟核对新名单、强赎与信用风险。' : '只观察，等月底新名单公布后再核对。' } as const
}
