/** 本机周复盘：只存在这台设备的浏览器，不上传、不发给 AI */

export const STORAGE_KEY = 'life-weekly-review-v1'
export const TEXT_LIMIT = 500
export const HOURS_MAX = 80
export const PEOPLE_MAX = 99

export type WeekStatus = 'continue' | 'adjust' | 'pause'

export interface WeekRecord {
  delivered: string
  hours: number | null
  /** 和几个可能的客户说上话，对方回了话才算。2026-12-30 起才有，更早的记录读出来是 null */
  talked: number | null
  /** 几个人付了钱 */
  paid: number | null
  /** 这一周里最近一次有人回话或付钱是哪天；没有就是空字 */
  talkedOn: string
  feedback: string
  /** 哪个判断被现实推翻了 */
  wrong: string
  next: string
  /** 下周那件事，看到什么就停 */
  stop: string
  status: WeekStatus | null
  savedAt: string
}

export interface WeekDraft {
  delivered: string
  hours: number | string | null
  talked?: number | string | null
  paid?: number | string | null
  talkedOn?: string
  feedback: string
  wrong?: string
  next: string
  stop?: string
  status: WeekStatus | null
  /** 打开表单时那一周的保存时间，没存过是空字。传了就核对，别的标签页改过便不覆盖 */
  base?: string
}

export interface StoreV1 {
  version: 1
  weeks: Record<string, WeekRecord>
}

export type ReadResult =
  | { broken: false; store: StoreV1 }
  | { broken: true; store: StoreV1 }

export type SaveResult =
  | { ok: true; store: StoreV1; record: WeekRecord }
  /** conflict 是别处那份的保存时间，清空了就是空字 */
  | { ok: false; error: string; conflict?: string }

export interface MonthSummary {
  weekCount: number
  totalHours: number
  talked: number
  paid: number
  /** 有几周没填说上话的人数、付钱的人数 */
  talkedBlank: number
  paidBlank: number
  counts: { continue: number; adjust: number; pause: number; unset: number }
  latestNext: string
}

export const STATUS_LABEL: Record<WeekStatus, string> = {
  continue: '继续',
  adjust: '调整',
  pause: '暂停',
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const MONTH_RE = /^\d{4}-\d{2}$/
const STATUS_SET = new Set<string>(['continue', 'adjust', 'pause'])
export function emptyStore(): StoreV1 {
  return { version: 1, weeks: {} }
}

export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false
  const time = Date.parse(`${value}T00:00:00.000Z`)
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value
}

/** 日历日加减天数；用 UTC 正午避开夏令时，结果仍是 YYYY-MM-DD */
export function addDays(date: string, days: number): string {
  if (!isCalendarDate(date)) throw new Error('日期须为 YYYY-MM-DD')
  const time = Date.parse(`${date}T12:00:00.000Z`) + days * 86_400_000
  return new Date(time).toISOString().slice(0, 10)
}

/** 本地周的周一。周日算上一周。纯日期字符串，不读浏览器时区。 */
export function weekStart(date: string): string {
  if (!isCalendarDate(date)) throw new Error('日期须为 YYYY-MM-DD')
  const dow = new Date(`${date}T00:00:00.000Z`).getUTCDay()
  const shift = dow === 0 ? 6 : dow - 1
  return addDays(date, -shift)
}

export function previousWeekStart(date: string): string {
  return addDays(weekStart(date), -7)
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function parseHours(value: unknown): number | null | undefined {
  if (value === null || value === undefined) return null
  if (typeof value === 'string' && value.trim() === '') return null
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim()) : NaN
  if (!Number.isFinite(n) || n < 0 || n > HOURS_MAX) return undefined
  return n
}

/** 人数：空着是没填，填了就得是 0–99 的整数 */
function parsePeople(value: unknown): number | null | undefined {
  if (value === null || value === undefined) return null
  if (typeof value === 'string' && value.trim() === '') return null
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim()) : NaN
  return Number.isInteger(n) && n >= 0 && n <= PEOPLE_MAX ? n : undefined
}

/** 后来加的文字栏：旧记录里没有，当空着 */
function parseLaterText(value: unknown): string | null {
  if (value === undefined) return ''
  return typeof value === 'string' ? value.trim() : null
}

function parseStatus(value: unknown): WeekStatus | null | undefined {
  if (value === null || value === undefined || value === '') return null
  if (typeof value === 'string' && STATUS_SET.has(value)) return value as WeekStatus
  return undefined
}

function parseRecord(value: unknown): WeekRecord | null {
  if (!isPlainObject(value)) return null
  const delivered = typeof value.delivered === 'string' ? value.delivered.trim() : null
  const feedback = typeof value.feedback === 'string' ? value.feedback.trim() : null
  const next = typeof value.next === 'string' ? value.next.trim() : null
  const wrong = parseLaterText(value.wrong)
  const stop = parseLaterText(value.stop)
  if (delivered === null || feedback === null || next === null || wrong === null || stop === null) return null
  if ([delivered, feedback, wrong, next, stop].some(t => t.length > TEXT_LIMIT)) return null
  const talked = parsePeople(value.talked)
  const paid = parsePeople(value.paid)
  if (talked === undefined || paid === undefined) return null
  const talkedOn = parseLaterText(value.talkedOn)
  if (talkedOn === null || (talkedOn && !isCalendarDate(talkedOn))) return null
  const hours = parseHours(value.hours)
  if (hours === undefined) return null
  const status = parseStatus(value.status)
  if (status === undefined) return null
  if (typeof value.savedAt !== 'string' || value.savedAt.trim() === '') return null
  return { delivered, hours, talked, paid, talkedOn, feedback, wrong, next, stop, status, savedAt: value.savedAt }
}

function parseStore(raw: string): StoreV1 | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isPlainObject(parsed) || parsed.version !== 1 || !isPlainObject(parsed.weeks)) return null
  const weeks: Record<string, WeekRecord> = {}
  for (const [key, value] of Object.entries(parsed.weeks)) {
    if (!isCalendarDate(key) || weekStart(key) !== key) return null
    const record = parseRecord(value)
    if (!record) return null
    weeks[key] = record
  }
  return { version: 1, weeks }
}

export function readWeeklyReview(storage: Storage | null = typeof localStorage === 'undefined' ? null : localStorage): ReadResult {
  if (!storage) return { broken: false, store: emptyStore() }
  let raw: string | null
  try {
    raw = storage.getItem(STORAGE_KEY)
  } catch {
    return { broken: true, store: emptyStore() }
  }
  if (raw === null || raw === '') return { broken: false, store: emptyStore() }
  const store = parseStore(raw)
  if (!store) return { broken: true, store: emptyStore() }
  return { broken: false, store }
}

function writeRaw(storage: Storage, store: StoreV1): boolean {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(store))
    return true
  } catch {
    return false
  }
}

/** 坏数据时直接返回 false，不覆盖。 */
export function writeWeeklyReview(
  store: StoreV1,
  storage: Storage | null = typeof localStorage === 'undefined' ? null : localStorage,
): boolean {
  if (!storage) return false
  const current = readWeeklyReview(storage)
  if (current.broken) return false
  return writeRaw(storage, store)
}

/** 用户确认「清空重来」后才调用：覆盖坏数据。 */
export function clearWeeklyReview(
  storage: Storage | null = typeof localStorage === 'undefined' ? null : localStorage,
): boolean {
  if (!storage) return false
  return writeRaw(storage, emptyStore())
}

export function normalizeDraft(draft: WeekDraft): { ok: true; fields: Omit<WeekRecord, 'savedAt'> } | { ok: false; error: string } {
  const delivered = draft.delivered.trim()
  const feedback = draft.feedback.trim()
  const wrong = (draft.wrong ?? '').trim()
  const next = draft.next.trim()
  const stop = (draft.stop ?? '').trim()
  if ([delivered, feedback, wrong, next, stop].some(t => t.length > TEXT_LIMIT)) {
    return { ok: false, error: `每段文字最多 ${TEXT_LIMIT} 字` }
  }
  const hours = parseHours(draft.hours)
  if (hours === undefined) return { ok: false, error: `实际用时须在 0–${HOURS_MAX} 小时，或留空` }
  const talked = parsePeople(draft.talked)
  const paid = parsePeople(draft.paid)
  if (talked === undefined || paid === undefined) return { ok: false, error: `人数须是 0–${PEOPLE_MAX} 的整数，或留空` }
  const talkedOn = (draft.talkedOn ?? '').trim()
  if (talkedOn && !isCalendarDate(talkedOn)) return { ok: false, error: '最近一次的日期没填对，填完整或留空' }
  const met = (talked ?? 0) > 0 || (paid ?? 0) > 0
  if (met && !talkedOn) return { ok: false, error: '写了有人回话或付钱，就填上最近一次是哪天' }
  if (!met && talkedOn) return { ok: false, error: '填了日期，就写上几个人回话或付钱' }
  const status = parseStatus(draft.status)
  if (status === undefined) return { ok: false, error: '结论只能是继续、调整或暂停' }
  return { ok: true, fields: { delivered, hours, talked, paid, talkedOn, feedback, wrong, next, stop, status } }
}

export function saveWeek(
  today: string,
  draft: WeekDraft,
  now = new Date(),
  storage: Storage | null = typeof localStorage === 'undefined' ? null : localStorage,
): SaveResult {
  if (!storage) return { ok: false, error: '这台设备读不到本机存储' }
  const current = readWeeklyReview(storage)
  if (current.broken) return { ok: false, error: '本机记录损坏，没有覆盖。清空后才能再保存。' }
  const normalized = normalizeDraft(draft)
  if (!normalized.ok) return normalized
  const monday = weekStart(today)
  const latest = current.store.weeks[monday]?.savedAt ?? ''
  if (draft.base !== undefined && latest !== draft.base) {
    return { ok: false, conflict: latest, error: '没有保存：这一周在别的标签页改过。' }
  }
  const { talkedOn } = normalized.fields
  if (talkedOn && weekStart(talkedOn) !== monday) return { ok: false, error: `日期要在 ${monday} 这一周里。不是这一周的，点「写前一周」去补` }
  const record: WeekRecord = { ...normalized.fields, savedAt: now.toISOString() }
  const store: StoreV1 = {
    version: 1,
    weeks: { ...current.store.weeks, [monday]: record },
  }
  if (!writeRaw(storage, store)) return { ok: false, error: '保存失败，本机存储不可写' }
  return { ok: true, store, record }
}

export function monthSummary(weeks: Record<string, WeekRecord>, month: string): MonthSummary {
  const counts = { continue: 0, adjust: 0, pause: 0, unset: 0 }
  let weekCount = 0
  let totalHours = 0
  let talked = 0
  let paid = 0
  let talkedBlank = 0
  let paidBlank = 0
  let latestNext = ''
  let latestKey = ''
  if (!MONTH_RE.test(month)) return { weekCount: 0, totalHours: 0, talked: 0, paid: 0, talkedBlank: 0, paidBlank: 0, counts, latestNext: '' }
  for (const [key, record] of Object.entries(weeks)) {
    if (!key.startsWith(`${month}-`) || !isCalendarDate(key)) continue
    weekCount += 1
    if (record.hours !== null) totalHours += record.hours
    talked += record.talked ?? 0
    paid += record.paid ?? 0
    if (record.talked === null) talkedBlank += 1
    if (record.paid === null) paidBlank += 1
    if (record.status === 'continue') counts.continue += 1
    else if (record.status === 'adjust') counts.adjust += 1
    else if (record.status === 'pause') counts.pause += 1
    else counts.unset += 1
    if (key >= latestKey) {
      latestKey = key
      latestNext = record.next
    }
  }
  return { weekCount, totalHours, talked, paid, talkedBlank, paidBlank, counts, latestNext }
}

function hoursText(hours: number | null): string {
  return hours === null ? '未记' : `${hours} 小时`
}

export function peopleText(n: number | null): string {
  return n === null ? '未记' : `${n} 个人`
}

function statusText(status: WeekStatus | null): string {
  return status ? STATUS_LABEL[status] : '未选'
}

/** 按周倒序的 Markdown，给用户自己复制保存。 */
export function exportText(weeks: Record<string, WeekRecord>): string {
  const keys = Object.keys(weeks).filter(isCalendarDate).sort((a, b) => b.localeCompare(a))
  if (keys.length === 0) return '# 本周复盘\n\n还没有记录。\n'
  return `# 本周复盘\n\n${keys.map(key => weekText(key, weeks[key])).join('\n\n')}\n`
}

function weekText(key: string, r: WeekRecord): string {
  return [
    `## ${key} 这一周`,
    '',
    `- 本周交付：${r.delivered || '（空）'}`,
    `- 和可能的客户说上话：${peopleText(r.talked)}`,
    `- 付了钱的：${peopleText(r.paid)}`,
    `- 最近一次回话或付钱：${r.talkedOn || '未记'}`,
    `- 实际用时：${hoursText(r.hours)}`,
    `- 收到的反馈：${r.feedback || '（空）'}`,
    `- 被现实推翻的判断：${r.wrong || '（空）'}`,
    `- 下周唯一动作：${r.next || '（空）'}`,
    `- 看到什么就停：${r.stop || '（空）'}`,
    `- 这周结论：${statusText(r.status)}`,
    `- 保存于：${r.savedAt}`,
  ].join('\n')
}

/** 贴给 AI 起草决策单用。开头这句能让它找到仓库里的 opportunity-mining；拍板的还是本人 */
export function askText(key: string, record: WeekRecord): string {
  return `挖商机，做这周的复盘：先对账，再起草一页决策单。做不做由我定，别替我决定。下面是我自己写的记录。\n\n${weekText(key, record)}\n`
}

/** 从 since 那天起，最近一次有客户回话或付钱是哪天；没有就是 null */
export function lastTalk(weeks: Record<string, WeekRecord>, since = ''): string | null {
  return Object.values(weeks).map(r => r.talkedOn).filter(day => day && day >= since).sort().at(-1) ?? null
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000)
}

export function recentWeeks(weeks: Record<string, WeekRecord>, limit = 8, except?: string): { key: string; record: WeekRecord }[] {
  return Object.keys(weeks)
    .filter(key => isCalendarDate(key) && key !== except)
    .sort((a, b) => b.localeCompare(a))
    .slice(0, limit)
    .map(key => ({ key, record: weeks[key] }))
}

export function formatSavedClock(savedAt: string): string {
  const d = new Date(savedAt)
  if (Number.isNaN(d.getTime())) return ''
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}
