import { CANDIDATES_SCHEMA_VERSION, MAX_ARCHIVE_NOTE, MAX_DECISIONS, MAX_NOTE, validAlertRule } from './validation'
import type { ArchiveReason, CandidateAlertRule, CandidateItem, CandidateMarket, DecisionRecord } from './validation'
import { ARCHIVE_REASONS, isArchived } from './validation'
import { candidateIdentity, canonicalCandidateCode, findCandidate } from './identity'
import { mergeArchive, normalizeCandidates, parseCandidateList, parseCandidatesPayload } from './migrate'

export const CANDIDATES_KEY = 'rn-candidates'
export const CANDIDATES_TOKEN_KEY = 'rn-candidates-token'
const PULSE_CONFIG_KEY = 'pulse_sync_config'
type FetchLike = typeof fetch

// ── 纯函数：列表操作，顺序即用户排序 ──
// 一律按证券身份匹配（identity.ts）：传 ndx:NVDA 也能找到存成 us:NVDA 的条目，hk:700 能找到 hk:00700
const isTarget = (market: string, code: string): ((i: CandidateItem) => boolean) => {
  const id = candidateIdentity({ market, code })
  return i => candidateIdentity(i) === id
}
export const hasCandidate = (list: CandidateItem[], market: string, code: string): boolean => list.some(i => isTarget(market, code)(i) && !isArchived(i))
export { findCandidate } from './identity'
export { isArchived } from './validation'

const stripArchive = (item: CandidateItem, now: string): CandidateItem => {
  const { archivedAt: _a, archiveReason: _r, archiveNote: _n, archiveUpdatedAt: _u, ...rest } = item
  return { ...rest, archiveUpdatedAt: now }
}

// 已有决策记录的公司不会被「切换」移出；无记录时「切换」改为归档，不删档案。已归档的再点一次则恢复。
export function toggleCandidate(list: CandidateItem[], market: CandidateMarket, code: string, now = new Date().toISOString()): CandidateItem[] {
  const existing = findCandidate(list, { market, code })
  if (existing && isArchived(existing)) return restoreCandidate(list, market, code, now)
  if (existing?.decisions?.length) return list
  return existing ? archiveCandidate(list, market, code, 'other', undefined, now) : [...list, { market, code: canonicalCandidateCode(market, code), addedAt: now }]
}

export function removeCandidate(list: CandidateItem[], market: string, code: string): CandidateItem[] {
  const target = isTarget(market, code)
  return list.filter(i => !target(i))
}

export function archiveCandidate(list: CandidateItem[], market: string, code: string, reason: ArchiveReason, note?: string, now = new Date().toISOString()): CandidateItem[] {
  if (!Object.hasOwn(ARCHIVE_REASONS, reason)) return list
  const text = note?.trim().slice(0, MAX_ARCHIVE_NOTE)
  const target = isTarget(market, code)
  return list.map(i => {
    if (!target(i)) return i
    const { archiveNote: _old, ...rest } = i
    return { ...rest, archivedAt: now, archiveReason: reason, archiveUpdatedAt: now, ...(text ? { archiveNote: text } : {}) }
  })
}

export function restoreCandidate(list: CandidateItem[], market: string, code: string, now = new Date().toISOString()): CandidateItem[] {
  const target = isTarget(market, code)
  return list.map(i => target(i) && isArchived(i) ? stripArchive(i, now) : i)
}

// ── 决策记录：只追加，不修改已有版本；超过上限时拒绝（返回原列表） ──
export function addDecision(list: CandidateItem[], market: string, code: string, record: DecisionRecord): CandidateItem[] {
  const target = isTarget(market, code)
  return list.map(i => {
    if (!target(i)) return i
    const decisions = i.decisions ?? []
    if (decisions.length >= MAX_DECISIONS) return i
    return { ...i, decisions: [...decisions, record] }
  })
}
// 规则与服务端每日提醒邮件共用，定义在 alertRules.ts
export { isReviewDue, latestDecision } from './alertRules'

// ── 价位提醒：每家公司最多一条；传 undefined 删除。规则不合规时拒绝（返回原列表） ──
export function setCandidateAlert(list: CandidateItem[], market: string, code: string, alert: CandidateAlertRule | undefined): CandidateItem[] {
  if (alert !== undefined && !validAlertRule(alert)) return list
  const target = isTarget(market, code)
  return list.map(i => {
    if (!target(i)) return i
    const { alert: _old, ...rest } = i
    return alert ? { ...rest, alert } : rest
  })
}
const patchAlert = (list: CandidateItem[], market: string, code: string, patch: Partial<CandidateAlertRule>): CandidateItem[] => {
  const target = isTarget(market, code)
  return list.map(i => (target(i) && i.alert ? { ...i, alert: { ...i.alert, ...patch } } : i))
}
/** 「已看过」：只标记已读，不删除提醒；同一行情日不再列出 */
export const markAlertSeen = (list: CandidateItem[], market: string, code: string, at = new Date().toISOString()): CandidateItem[] => patchAlert(list, market, code, { lastSeenAt: at })
/** 「暂停 N 天」：until 为恢复日 YYYY-MM-DD */
export const snoozeAlert = (list: CandidateItem[], market: string, code: string, until: string): CandidateItem[] => patchAlert(list, market, code, { snoozedUntil: until })

export function moveCandidate(list: CandidateItem[], from: number, to: number): CandidateItem[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list
  const next = [...list]
  next.splice(to, 0, next.splice(from, 1)[0])
  return next
}

// 备注：去掉首尾空白，空备注直接删除字段；超长截断（合并重复时拼接出的长备注不因编辑被截短，只是不能再变长）
export function setCandidateNote(list: CandidateItem[], market: string, code: string, note: string): CandidateItem[] {
  const target = isTarget(market, code)
  return list.map(i => {
    if (!target(i)) return i
    const text = note.trim().slice(0, Math.max(MAX_NOTE, i.note?.length ?? 0))
    const { note: _old, ...rest } = i
    return text ? { ...rest, note: text } : rest
  })
}

const withArchive = (item: CandidateItem, archive: ReturnType<typeof mergeArchive>): CandidateItem => {
  const { archivedAt: _a, archiveReason: _r, archiveNote: _n, archiveUpdatedAt: _u, ...rest } = item
  return { ...rest, ...archive }
}

// 首次连接云端：以云端顺序为准，本机独有（按证券身份）的追加在后面。
// 同一证券的备注/决策/提醒仍以云端为准；归档状态按 archiveUpdatedAt 较晚一侧合并，旧云端数据不能把本机已归档项救活。
export function mergeCandidates(cloud: CandidateItem[], local: CandidateItem[]): CandidateItem[] {
  const localById = new Map(local.map(i => [candidateIdentity(i), i]))
  const seen = new Set(cloud.map(candidateIdentity))
  const kept = cloud.map(c => {
    const mine = localById.get(candidateIdentity(c))
    return mine ? withArchive(c, mergeArchive(c, mine)) : c
  })
  return normalizeCandidates([...kept, ...local.filter(i => !seen.has(candidateIdentity(i)))])
}

export const CANDIDATE_CORRUPT_MESSAGE = '记录损坏，未改写'

function readCandidatesRaw(): string | null {
  try { return localStorage.getItem(CANDIDATES_KEY) } catch { return null }
}

function parseStoredCandidates(raw: string): CandidateItem[] | null {
  try { return parseCandidateList(JSON.parse(raw) as unknown) } catch { return null }
}

/** 本机有原文但 JSON / 校验失败：视为损坏，原文必须保留 */
export function isCandidatesCorrupt(raw: string | null = readCandidatesRaw()): boolean {
  return raw !== null && parseStoredCandidates(raw) === null
}

export type LocalCandidatesRead =
  | { corrupt: false; items: CandidateItem[]; raw: string | null }
  | { corrupt: true; items: []; raw: string }

// ── 本机缓存（只存条目数组）：读到 v1 写法时升级为 v2（规范代码、合并重复）并写回；迁移幂等，每次读都可以跑 ──
// 坏数据时返回空列表给展示，但绝不写回，调用方用 readLocal().corrupt 提示用户。
export function readLocal(): LocalCandidatesRead {
  const raw = readCandidatesRaw()
  if (raw === null) return { corrupt: false, items: [], raw: null }
  const items = parseStoredCandidates(raw)
  if (!items) return { corrupt: true, items: [], raw }
  if (JSON.stringify(items) !== raw) {
    try { localStorage.setItem(CANDIDATES_KEY, JSON.stringify(items)) } catch { /* 迁移写回失败仍返回升级后的列表 */ }
  }
  return { corrupt: false, items, raw }
}

export function loadLocal(): CandidateItem[] {
  return readLocal().items
}

export function saveLocal(list: CandidateItem[], options?: { recover?: boolean }): boolean {
  try {
    if (!options?.recover && isCandidatesCorrupt()) return false
    localStorage.setItem(CANDIDATES_KEY, JSON.stringify(list))
    return true
  } catch { return false }
}

/** 当前候选池快照：损坏时交出原文，否则交出存储格式 JSON */
export function snapshotCandidatesRaw(): string {
  const read = readLocal()
  return read.corrupt ? read.raw : JSON.stringify(read.items)
}

export type CandidateBackupParse =
  | { ok: true; items: CandidateItem[] }
  | { ok: false; message: string }

function isDisplayExport(value: unknown): boolean {
  if (!Array.isArray(value)) return false
  return value.some(row => !!row && typeof row === 'object' && ('序号' in row || '市场' in row || '代码' in row || '公司' in row))
}

/** 与本机存储对称的备份：条目数组。拒绝展示用导出（含「序号 / 市场 / 代码」列）。 */
export function parseCandidateBackup(text: string): CandidateBackupParse {
  let parsed: unknown
  try { parsed = JSON.parse(text) as unknown } catch { return { ok: false, message: '备份不是合法 JSON' } }
  if (isDisplayExport(parsed)) return { ok: false, message: '这是展示用导出，不能回灌。请使用「导出备份」。' }
  const items = parseCandidateList(parsed)
  if (!items) return { ok: false, message: '备份未通过候选池校验' }
  return { ok: true, items }
}

// 身份：只需校验一次。优先用本页保存的 token，其次沿用「每日复盘」已保存的同一把 token（PULSE_SYNC_TOKEN）
export function loadToken(): string | null {
  try {
    const own = localStorage.getItem(CANDIDATES_TOKEN_KEY)
    if (own && own.length >= 32) return own
    const pulse = JSON.parse(localStorage.getItem(PULSE_CONFIG_KEY) ?? 'null') as { token?: unknown } | null
    return typeof pulse?.token === 'string' && pulse.token.length >= 32 ? pulse.token : null
  } catch { return null }
}
export function saveToken(token: string): boolean {
  const t = token.trim()
  if (t.length < 32) return false
  try { localStorage.setItem(CANDIDATES_TOKEN_KEY, t); return true } catch { return false }
}
export function clearToken(): void {
  try { localStorage.removeItem(CANDIDATES_TOKEN_KEY) } catch { /* 忽略 */ }
}

// ── 云端 ──
export function candidatesEndpoint(): string {
  const base = ((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE ?? '').replace(/\/$/, '')
  return `${base}/api/candidates-sync`
}

export type CloudError = { kind: 'auth' | 'conflict' | 'unavailable'; message: string }
export type CloudRead = { items: CandidateItem[]; revision: number }

async function parseError(res: Response): Promise<CloudError> {
  let message = '同步失败'
  try { message = ((await res.json()) as { error?: string }).error ?? message } catch { /* 忽略 */ }
  return { kind: res.status === 401 ? 'auth' : res.status === 409 ? 'conflict' : 'unavailable', message }
}

export async function readCloud(token: string, fetchImpl: FetchLike = fetch, endpoint = candidatesEndpoint()): Promise<CloudRead> {
  let res: Response
  try { res = await fetchImpl(endpoint, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }) } catch { throw { kind: 'unavailable', message: '无法连接云端' } satisfies CloudError }
  if (!res.ok) throw await parseError(res)
  let body: unknown
  try { body = await res.json() } catch { throw { kind: 'unavailable', message: '云端接口不可用（未部署，或本地开发环境没有后端），数据暂存本机' } satisfies CloudError }
  // CDN 压缩响应时会把强 ETag 改成弱 ETag（W/"3"），所以优先读不会被改写的 X-Revision，ETag 兼容弱校验写法
  const revision = Number(/^(?:W\/)?"?(\d+)"?$/.exec(res.headers.get('X-Revision') ?? res.headers.get('ETag') ?? '')?.[1])
  if (!Number.isSafeInteger(revision)) throw { kind: 'unavailable', message: '云端响应缺少版本号，请稍后重试' } satisfies CloudError
  // 服务端已统一返回 v2；仍接受 v1（升级后使用），兼容尚未更新的服务端
  const payload = parseCandidatesPayload(body)
  if (!payload) throw { kind: 'unavailable', message: '云端数据无效（结构校验失败，可能含重复或不合规条目）' } satisfies CloudError
  return { items: payload.items, revision }
}

export async function writeCloud(token: string, items: CandidateItem[], revision: number, fetchImpl: FetchLike = fetch, endpoint = candidatesEndpoint()): Promise<void> {
  let res: Response
  try {
    res = await fetchImpl(endpoint, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'If-Match': `"${revision}"` },
      body: JSON.stringify({ schemaVersion: CANDIDATES_SCHEMA_VERSION, items }),
    })
  } catch { throw { kind: 'unavailable', message: '无法连接云端' } satisfies CloudError }
  if (!res.ok) throw await parseError(res)
}
