import { pendingBondIssue } from '../strategy-health/cbondDecision'
import { FIRST_DECISION } from '../../../scripts/lib/erp-rsrs-forward.mjs'
import { DECISION_EVENTS, FINAL } from '../../../scripts/lib/limitdown-forward.mjs'
import { latestReadySession } from '../../../scripts/lib/trading-calendar.mjs'
import { datasetFreshness, isCalendarDate, parseDatasetMeta } from '../../utils/datasetEnvelope'
import { MONITOR_RECORDS, SOURCES, type SourceKey } from '../strategy-lab/monitor/records'
import { evaluateMonitorRecord } from '../strategy-lab/monitorReading'
import { arr, obj } from '../strategy-lab/monitor/shadowChecks'
import { managedDecisions } from '../strategy-health/managedDecisions'
import { readPath } from '../strategy-health/paths'
import type { RegistryRow } from '../research-registry/model'
import { decisionSources, reviewedIssue } from './evidence'
import { postureSources } from './ownerEvidence'

// 明确指向具体登记行。L-093 的历史 C1 不能替代第二条同号登记。
export const forwardKeys = {
  refill: 'L-086', limitdown: 'L-087', cbond: 'L-093#2', turbMf: 'L-138',
  cbondBsdl: 'L-139', erpRsrs: 'L-140', l077k2: 'L-141',
} as const satisfies Partial<Record<SourceKey, string>>
export type ForwardKey = keyof typeof forwardKeys
export const bookKeys = Object.keys(forwardKeys) as ForwardKey[]
export const forwardFile = (key: ForwardKey) => SOURCES[key].path.slice('data/'.length, -'.json'.length)
export type ForwardEvidence = {
  key: ForwardKey
  state: 'checking' | 'invalid' | 'pending' | 'failed' | 'limited' | 'confirmed'
  detail: string
  tracking: boolean
  asOf: string
}
export type ForwardMap = Partial<Record<ForwardKey, ForwardEvidence>>

function missingDecision(key: ForwardKey, data: Record<string, unknown>, asOf: string) {
  if (data.decision != null) return false
  if (key === 'erpRsrs') return asOf >= FIRST_DECISION
  return key === 'limitdown' && (asOf >= FINAL || arr(data.events).filter(e => obj(e)?.status === 'closed').length >= DECISION_EVENTS)
}

/** 所有采用与否的结论都沿用登记。新证据只能收紧当前建议，不能将模拟升级为实盘。 */
export function forwardEvidence(key: ForwardKey, raw: unknown, now: Date): ForwardEvidence {
  const data = obj(raw)
  const asOf = isCalendarDate(data?.asOf) ? data.asOf : ''
  const status = (state: ForwardEvidence['state'], detail: string, tracking = false): ForwardEvidence =>
    ({key, state, detail, tracking, asOf})
  const invalid = (why: string) => status('invalid', why)
  if (raw === undefined) return status('checking', '正在核对前推记录')
  const record = MONITOR_RECORDS.find(r => r.sources[0] === key)
  if (!data || !record) return invalid('未取得前推账本')
  try {
    const meta = parseDatasetMeta(data)
    const ledger = forwardKeys[key].split('#')[0]
    if ((key === 'erpRsrs' ? data.study : data.ledger) !== ledger) return invalid('前推登记编号不符')
    if (!asOf || !meta.success || data.status !== 'complete' || Date.parse(meta.data.generatedAt) > now.getTime()) {
      return invalid('前推账本不完整或生成时间异常')
    }
    const monthly = key === 'refill' || key === 'turbMf' || key === 'l077k2'
    if (!monthly && asOf > latestReadySession('cn', now, '15:00')) return invalid('前推账本晚于最近收盘')
    const evaluation = evaluateMonitorRecord(record, {[key]: {data}}, now)
    const review = evaluation.decisions
    if (review?.issue) return invalid(review.issue)
    if (monthly) {
      if (!review) {
        const problem = managedDecisions(key, data, now.toISOString().slice(0, 10)).issue
        if (problem) return invalid(problem)
      }
    } else {
      if ((key === 'cbond' || key === 'cbondBsdl') && data.decision == null) {
        const problem = pendingBondIssue(key, data, asOf)
        if (problem) return invalid(problem)
      }
      const path = readPath(key, data, asOf)
      // 首份名单在排序日冻结，次日才有第一笔成交。不能豁免后续缺行。
      const first = obj(arr(data.rankings)[0])
      const beforeTrade = (key === 'cbond' || key === 'cbondBsdl') && path.waiting &&
        Array.isArray(data.daily) && !data.daily.length && !data.decision && first?.rankDate === asOf &&
        arr(first.picks).length > 0 && arr(data.rankings).length === 1
      if (path.error && !beforeTrade) return invalid(path.error)
      if (missingDecision(key, data, asOf)) return invalid('已达到前推判定时点，缺少正式判词')
    }
    const findings = review?.results ?? []
    const text = findings.map(f => f.date + ' ' + f.label).join('，')
    const open = !!review?.remaining.length
    // 旧账本可保留已核实的否决，不得用它恢复当前信号。
    if (findings.some(f => f.failed)) return status('failed', text + (open ? '，另一分项待判定' : ''), open)
    if (evaluation.status === 'broken' || evaluation.status === 'lagging' || datasetFreshness(meta.data, now).stale) {
      return invalid('前推记录过期或中断' + (text ? '，上次核实为 ' + text : ''))
    }
    if (review?.description) return status('limited', review.description.date + ' ' + review.description.label)
    if (!findings.length) return status('pending', asOf + ' 仍在积累前推证据', true)
    if (open) return status('pending', text + (key === 'refill' ? '，另一分项待判定' : '，等待终判'), true)
    return status(findings.every(f => f.label.endsWith('前推确认')) ? 'confirmed' : 'limited', text)
  } catch {
    return invalid('无法核对前推账本')
  }
}

type RegistryCheck = { rows: readonly RegistryRow[]; issue?: string }
const refillSources = [...decisionSources.bear, ...postureSources]

/** 前推账本不替代原检验。复用前推判词时，必须同时核对本轮登记。 */
export function currentEvidence(key: ForwardKey, item: ForwardEvidence | undefined, registry?: RegistryCheck) {
  if (!item) return undefined
  const invalid = (detail: string): ForwardEvidence =>
    ({ key, state: 'invalid', tracking: false, asOf: item.asOf, detail })
  if (item.key !== key) return invalid('前推记录与当前策略不匹配')
  if (!allowSimulation(item)) return item
  if (!registry) return invalid('尚未核对研究登记')
  const depends = key === 'refill' ? refillSources : key === 'cbond' ? decisionSources.bonds : [Number(forwardKeys[key].slice(2))]
  const issue = registry.issue || reviewedIssue(registry.rows, depends)
  return issue ? invalid(issue) : item
}

export function forwardMap(
  books: Partial<Record<ForwardKey, unknown>>, now: Date, keys: readonly ForwardKey[],
  registry?: RegistryCheck,
): ForwardMap {
  const map: ForwardMap = {}
  for (const key of keys) {
    const item = forwardEvidence(key, books[key] ?? null, now)
    map[key] = registry ? currentEvidence(key, item, registry) : item
  }
  return map
}

export function allowSimulation(evidence: ForwardEvidence | undefined) {
  return evidence?.state === 'pending' || evidence?.state === 'confirmed'
}

export function reviewMessage(evidence?: ForwardEvidence) {
  if (!evidence || evidence.state === 'checking') return '正在核对前推记录'
  const limit = evidence.state === 'failed' ? '，暂停采用' : evidence.state === 'limited' ? '，仅作历史比较'
    : evidence.state === 'invalid' ? '，暂停建议' : ''
  return evidence.detail + limit
}
