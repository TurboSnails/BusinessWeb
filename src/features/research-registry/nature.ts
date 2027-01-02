import type { Nature, RegistryRow } from './model'
import { candidateReviews, type CandidateReview } from './candidateReviews'
import { auditedGroups, auditedStages } from './nature-audit'
import { fingerprint, fingerprintRow } from './nature-evidence'

export interface NatureReview { nature: Nature; reason: string; breakdown?: CandidateReview }

type Group = keyof typeof auditedGroups
interface AuditedEntry { date: string; summary: string; full: string }
const groups: Record<Exclude<Group, 'byItem'>, NatureReview> = {
  review: { nature: '复核或描述', reason: '登记的是审计、复核或描述性读数。' },
  shortReview: { nature: '复核或描述', reason: '短线明细记零确认、零新增候选。' },
  explore: { nature: '探索', reason: '登记为探索，本条未给出可用于确认的判定。' },
  stopped: { nature: '撤回或停止', reason: '按登记停止候选检验。' },
  mixed: { nature: '审计含探索', reason: '重算并更正旧结果，同时登记一项看过结果后确定的探索。' },
}

const reasons: Record<string, string> = {
  'L-059': '样本已展示且检验力低，冻结前撤回，未计算收益。',
  'L-114': '同数据上的同类变体处于冷却，按规则跳过。',
  'L-126': '预注册草稿未定稿，数据未达入选条件，没有计算收益。',
  'L-127': '冻结后仅一个区域满足数据质量门槛，按方案未计算收益。',
  'L-132': '确认预算已用完，原文只按探索处理。',
  'L-163': '用旧数据复核 L-096 的 ETF 成交价格。四格长假对照属事后诊断，原判维持。',
  'L-191': '沿用 L-183 交易规则做事后归因。「未过线组」是用于比较利润筛选贡献的参照组。',
  'L-208': '沿用 L-207 的交易与配对做机制审计。登记为零确认、零新规则。',
  'L-265': '八项中六项到观察线，跨所择高两项未过，实际成交未验证。',
  'L-283': '六项中一项到历史观察线，新规后样本少且利润集中。',
  'L-300': '历史观察读数与计占款、扣成本后亏损并存。',
  'L-319': '两个品种到历史观察线，执行复核后未采用。',
  'L-333': '两项到历史观察线，限量并计占款后均亏。',
  'L-362': '四项中一项到观察线，后段计入时间成本后模拟净亏。',
}

const evidence = new Map<string, AuditedEntry & { group: Group }>(Object.entries(auditedGroups).flatMap(([group, entries]) =>
  entries.map(([key, date, summary, full]) => [key, { group: group as Group, date, summary, full }] as const)))

function reviewProblem(row: RegistryRow, count: number | undefined, prior: AuditedEntry | undefined, texts: Record<string, string> | null): string | undefined {
  if (count !== 1 || row.warnings?.length) return '登记编号重复或有解析警告，需核对原文。'
  if (!prior) return '本条尚未逐项核对。'
  if (!row.sourceSha256) return '旧索引没有逐项来源标记，需核对原文。'
  if (row.id !== row.key || row.date !== prior.date || fingerprintRow(row) !== prior.summary) return '登记或对应明细有变动，需重新核对。'
  if (texts && fingerprint(texts[row.key] ?? '') !== prior.full) return '判定全文有变动，需重新核对。'
}

export function reviewNatures(rows: readonly RegistryRow[], texts: Record<string, string> | null): Map<string, NatureReview> {
  const counts = new Map<string, number>()
  for (const row of rows) counts.set(row.id, (counts.get(row.id) ?? 0) + 1)
  const reviews = new Map<string, NatureReview>()
  for (const row of rows) {
    if (row.verdict !== '未能归类') continue
    const prior = evidence.get(row.key)
    const reason = reviewProblem(row, counts.get(row.id), prior, texts)

    if (reason) {
      reviews.set(row.key, { nature: '待复核', reason })
    } else if (prior?.group === 'byItem') {
      const breakdown = candidateReviews[row.key]
      reviews.set(row.key, breakdown ? { nature: breakdown.nature, reason: breakdown.reason, breakdown }
        : { nature: '待复核', reason: '分项依据缺失，需核对原文。' })
    } else if (prior) {
      const group = groups[prior.group]
      reviews.set(row.key, { nature: group.nature, reason: reasons[row.key] ?? group.reason })
    }
  }
  return reviews
}

export function reviewStagedFindings(rows: readonly RegistryRow[], texts: Record<string, string> | null): Map<string, NatureReview> {
  const reviews = new Map<string, NatureReview>()
  for (const [key, date, summary, full] of auditedStages) {
    const matches = rows.filter(row => row.id === key)
    const row = matches.find(row => row.key === key)
    if (!row) continue
    const reason = reviewProblem(row, matches.length, { date, summary, full }, texts)
    const breakdown = candidateReviews[key]
    reviews.set(key, reason ? { nature: '待复核', reason } : { nature: breakdown.nature, reason: breakdown.reason, breakdown })
  }
  return reviews
}

export function reviewText(review?: NatureReview): string {
  if (!review?.breakdown) return ''
  return [review.reason, ...review.breakdown.parts.map(part => part.join(' '))].join(' ')
}
