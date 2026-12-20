// 候选池 v1 → v2 迁移（docs/TODO-投资工具优化.md 6.2）：纯函数、幂等，站内（本机缓存、云端读取）与服务端共用。
//
// 1. 代码改成规范写法：港股补足 5 位（hk:700 → hk:00700）、美股类别股用点号；不能识别的代码原样保留。
// 2. 同一证券（candidateIdentity，us/ndx/adr 都是 US.*）合并成一条，放在最先出现的位置：
//    - 加入时间取最早；
//    - 研究池分组（market）按 us > ndx > adr 固定取一个（只用于显示与回退链接，公司资料按身份查找）；
//    - 备注：去重后按出现顺序拼接（不截断，v2 允许到 MAX_MERGED_NOTE）；
//    - 决策记录（只追加的日志）：取并集，按记录时间排序（同一时间保持出现顺序），完全相同的记录只留一条；
//    - 价位提醒：同一条件（方向、条件价、币种）视为同一条，合并「已看过」「暂停到」取较晚的；
//      条件不同时取启用中的、其次创建较晚的（再相同按内容排序），另一条的条件写进备注，不丢。
import { candidateIdentity, canonicalCandidateCode } from './identity.js'
import {
  ALERT_ANCHOR_LABEL, MAX_MERGED_DECISIONS, MAX_MERGED_NOTE, validCandidatesPayloadV1, validCandidatesPayloadV2,
  type CandidateAlertRule, type CandidateItem, type CandidatesPayload, type DecisionRecord,
} from './validation.js'

const time = (iso: string | undefined): number => { const t = Date.parse(iso ?? ''); return Number.isFinite(t) ? t : Number.POSITIVE_INFINITY }

/** 键排序后的 JSON：比较两条记录是否完全相同、做确定性排序 */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${stable((value as Record<string, unknown>)[k])}`).join(',')}}`
  return JSON.stringify(value) ?? 'null'
}

const GROUP_RANK: Record<string, number> = { us: 0, ndx: 1, adr: 2 }

export function mergeDecisionLogs(a: DecisionRecord[] = [], b: DecisionRecord[] = []): DecisionRecord[] {
  const seen = new Set<string>()
  const all = [...a, ...b].filter(r => { const k = stable(r); if (seen.has(k)) return false; seen.add(k); return true })
  // Array.prototype.sort 是稳定排序：同一时间的记录保持出现顺序
  return all.sort((x, y) => time(x.at) - time(y.at))
}

const DIRECTION: Record<CandidateAlertRule['kind'], string> = { 'price-below': '低于', 'price-above': '高于' }
const sameRule = (x: CandidateAlertRule, y: CandidateAlertRule): boolean => x.kind === y.kind && x.threshold === y.threshold && x.currency === y.currency
const later = (x: string | undefined, y: string | undefined): string | undefined => (x === undefined ? y : y === undefined ? x : x >= y ? x : y)

/** 价位提醒取哪一条：启用中优先，其次创建较晚，最后按内容排序（与输入顺序无关） */
function pickAlert(x: CandidateAlertRule, y: CandidateAlertRule): [CandidateAlertRule, CandidateAlertRule] {
  if (x.enabled !== y.enabled) return x.enabled ? [x, y] : [y, x]
  const tx = time(x.createdAt), ty = time(y.createdAt)
  if (tx !== ty) return tx > ty ? [x, y] : [y, x]
  return stable(x) <= stable(y) ? [x, y] : [y, x]
}

export const droppedAlertNote = (r: CandidateAlertRule): string =>
  `［合并重复条目时未保留的价位提醒：收盘价${DIRECTION[r.kind]} ${r.currency} ${r.threshold}，来自${ALERT_ANCHOR_LABEL[r.anchor.type]}（${r.anchor.asOf}），${r.createdAt.slice(0, 10)} 设，${r.enabled ? '启用中' : '已停用'}］`

function mergeNotes(...notes: (string | undefined)[]): string | undefined {
  const out: string[] = []
  for (const n of notes) {
    const t = n?.trim()
    if (t && !out.includes(t)) out.push(t)
  }
  return out.length ? out.join('\n') : undefined
}

/** 两条同一证券的条目合并成一条（a 是先出现的那条，决定位置） */
export function mergeCandidateItems(a: CandidateItem, b: CandidateItem): CandidateItem {
  const market = a.market === b.market ? a.market : (GROUP_RANK[a.market] ?? 9) <= (GROUP_RANK[b.market] ?? 9) ? a.market : b.market
  const addedAt = time(a.addedAt) <= time(b.addedAt) ? a.addedAt : b.addedAt
  let alert: CandidateAlertRule | undefined = a.alert ?? b.alert
  let extraNote: string | undefined
  if (a.alert && b.alert) {
    if (sameRule(a.alert, b.alert)) {
      const [keep, other] = pickAlert(a.alert, b.alert)
      const lastSeenAt = later(keep.lastSeenAt, other.lastSeenAt)
      const snoozedUntil = later(keep.snoozedUntil, other.snoozedUntil)
      alert = { ...keep, ...(lastSeenAt ? { lastSeenAt } : {}), ...(snoozedUntil ? { snoozedUntil } : {}) }
    } else {
      const [keep, other] = pickAlert(a.alert, b.alert)
      alert = keep
      extraNote = droppedAlertNote(other)
    }
  }
  const note = mergeNotes(a.note, b.note, extraNote)
  const decisions = a.decisions || b.decisions ? mergeDecisionLogs(a.decisions, b.decisions) : undefined
  const archive = mergeArchive(a, b)
  return {
    market, code: canonicalCandidateCode(market, a.code), addedAt,
    ...(note ? { note } : {}), ...(decisions?.length ? { decisions } : {}), ...(alert ? { alert } : {}),
    ...archive,
  }
}

/** 归档状态：按 archiveUpdatedAt（缺省用 archivedAt）较晚的一侧；都没有时间戳时，任一侧已归档则保留归档，避免旧数据把归档项救活 */
export function mergeArchive(a: CandidateItem, b: CandidateItem): Pick<CandidateItem, 'archivedAt' | 'archiveReason' | 'archiveNote' | 'archiveUpdatedAt'> {
  const stamp = (item: CandidateItem): number => {
    const raw = item.archiveUpdatedAt ?? item.archivedAt
    const t = Date.parse(raw ?? '')
    return Number.isFinite(t) ? t : Number.NEGATIVE_INFINITY
  }
  const ta = stamp(a), tb = stamp(b)
  const pick = ta === tb ? (a.archivedAt || !b.archivedAt ? a : b) : ta > tb ? a : b
  if (!pick.archivedAt) return pick.archiveUpdatedAt ? { archiveUpdatedAt: pick.archiveUpdatedAt } : {}
  return {
    archivedAt: pick.archivedAt,
    ...(pick.archiveReason ? { archiveReason: pick.archiveReason } : { archiveReason: 'other' as const }),
    ...(pick.archiveNote ? { archiveNote: pick.archiveNote } : {}),
    ...(pick.archiveUpdatedAt || pick.archivedAt ? { archiveUpdatedAt: pick.archiveUpdatedAt ?? pick.archivedAt } : {}),
  }
}

/** 超出 v2 存储上限时的兜底（正常数据碰不到）：备注截断、决策记录保留最近的 */
function clamp(item: CandidateItem): CandidateItem {
  let out = item
  if (out.note && out.note.length > MAX_MERGED_NOTE) out = { ...out, note: out.note.slice(0, MAX_MERGED_NOTE) }
  if (out.decisions && out.decisions.length > MAX_MERGED_DECISIONS) out = { ...out, decisions: out.decisions.slice(-MAX_MERGED_DECISIONS) }
  return out
}

/**
 * 规范化整份列表：代码改规范写法，同一证券合并为一条（位置取最先出现的）。幂等：结果再跑一次不变。
 * 已经规范的列表原样返回同一个数组引用，调用方可用 === 判断有没有迁移。
 */
export function normalizeCandidates(items: CandidateItem[]): CandidateItem[] {
  const byId = new Map<string, number>()
  const out: CandidateItem[] = []
  let changed = false
  for (const raw of items) {
    const code = canonicalCandidateCode(raw.market, raw.code)
    const item = code === raw.code ? raw : { ...raw, code }
    if (item !== raw) changed = true
    const id = candidateIdentity(item)
    const at = byId.get(id)
    if (at === undefined) { byId.set(id, out.length); out.push(item); continue }
    changed = true
    out[at] = clamp(mergeCandidateItems(out[at], item))
  }
  return changed ? out : items
}

/**
 * 云端 / 本机读到的候选池 → v2。接受 v2 原样，接受 v1 并升级；结构不合法返回 null。
 * 旧客户端仍可能写入 v1：服务端照收、升级后再存（见 api/candidates-sync.ts）。
 */
export function parseCandidatesPayload(value: unknown): CandidatesPayload | null {
  if (validCandidatesPayloadV2(value)) return value
  if (!validCandidatesPayloadV1(value)) return null
  const upgraded: CandidatesPayload = { schemaVersion: 2, items: normalizeCandidates(value.items) }
  return validCandidatesPayloadV2(upgraded) ? upgraded : null
}

/** 本机缓存只存条目数组（不带外壳）：按 v2 读，读不通按 v1 读再升级 */
export const parseCandidateList = (items: unknown): CandidateItem[] | null =>
  parseCandidatesPayload({ schemaVersion: 2, items })?.items ?? parseCandidatesPayload({ schemaVersion: 1, items })?.items ?? null
