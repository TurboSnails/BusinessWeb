// 「我的决策复盘」的纯函数：只读本机候选记录，按每家公司最新一条决策分组排序。
// 不写本机（不用 loadLocal：它会把迁移结果写回）、不联网、不推断收益或胜率。
import { CANDIDATES_KEY } from '../candidates/store'
import { candidateIdentity } from '../candidates/identity'
import { parseCandidateList } from '../candidates/migrate'
import { latestDecision } from '../candidates/alertRules'
import type { CandidateItem, DecisionRecord } from '../candidates/validation'

export type ReadResult =
  | { status: 'ok'; items: CandidateItem[] }
  | { status: 'empty' }
  | { status: 'unreadable' }

/** 只读：缺失 → empty；JSON 或结构不合规、浏览器拒绝访问 → unreadable。不会写回任何内容 */
export function readLocalCandidates(): ReadResult {
  try {
    const raw = localStorage.getItem(CANDIDATES_KEY)
    if (raw === null) return { status: 'empty' }
    const items = parseCandidateList(JSON.parse(raw))
    if (!items) return { status: 'unreadable' }
    return items.length ? { status: 'ok', items } : { status: 'empty' }
  } catch { return { status: 'unreadable' } }
}

export type ReviewBucket = 'overdue' | 'today' | 'upcoming' | 'unrecorded'
export interface ReviewRow {
  item: CandidateItem
  bucket: ReviewBucket
  latest?: DecisionRecord
  /** 该公司共有几条决策记录（只用最新一条，其余不参与分组） */
  recordCount: number
  /** 逾期天数（仅 overdue） */
  overdueDays?: number
}

const dayNumber = (day: string): number => Date.parse(`${day}T00:00:00Z`) / 86_400_000

/** 同一家公司（按证券身份）若出现多条，保留最新决策更晚的那条；无决策的让位给有决策的 */
function dedupe(items: CandidateItem[]): CandidateItem[] {
  const best = new Map<string, CandidateItem>()
  for (const i of items) {
    const id = candidateIdentity(i)
    const cur = best.get(id)
    if (!cur) { best.set(id, i); continue }
    const a = latestDecision(cur)?.at
    const b = latestDecision(i)?.at
    if (b !== undefined && (a === undefined || Date.parse(b) >= Date.parse(a))) best.set(id, i)
  }
  return [...best.values()]
}

/** today 为本地日期 YYYY-MM-DD；与候选池一致：下次复查日 ≤ 今天即到期，今天当天单列 */
export function buildReviewRows(items: CandidateItem[], today: string): ReviewRow[] {
  const rows = dedupe(items).map((item): ReviewRow => {
    const latest = latestDecision(item)
    const recordCount = item.decisions?.length ?? 0
    if (!latest) return { item, bucket: 'unrecorded', recordCount }
    if (latest.nextCheck < today) return { item, bucket: 'overdue', latest, recordCount, overdueDays: Math.round(dayNumber(today) - dayNumber(latest.nextCheck)) }
    return { item, bucket: latest.nextCheck === today ? 'today' : 'upcoming', latest, recordCount }
  })
  const order: Record<ReviewBucket, number> = { overdue: 0, today: 1, upcoming: 2, unrecorded: 3 }
  return rows
    .map((r, n) => ({ r, n }))
    .sort((x, y) => order[x.r.bucket] - order[y.r.bucket]
      || (x.r.latest && y.r.latest ? x.r.latest.nextCheck.localeCompare(y.r.latest.nextCheck) : 0)
      || x.n - y.n)
    .map(x => x.r)
}
