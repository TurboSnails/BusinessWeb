import type { TimingDeps } from './timing-digest.js'
import { composeStrategyMail } from './strategy-mail.js'
import { RECOVERY_DAYS, type StrategyEvent, type StrategyFeed } from '../src/features/strategy-health/pushTypes.js'
import { LIMITS } from '../src/features/strategy-health/alertTypes.js'
import { beijingDay } from '../src/features/weekly/weeklySummary.js'
import { isCalendarDate } from '../src/utils/datasetEnvelope.js'

type Deps = Omit<TimingDeps, 'isLogMissing' | 'logTable'>
interface Response { status(code: number): { json(body: unknown): unknown } }
const DAY = 86_400_000
const label = (v: unknown) => typeof v === 'string' && v.trim().length > 0 && v.length <= 180 && !/[\r\n]/.test(v)
const instant = (v: unknown) => typeof v === 'string' && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v

// 月度判定的 asOf 会随账本更新，同一研究分项的正式否决只报一次。
function openingKey(e: StrategyEvent) {
  const scope = 'strategy|' + e.id + '|' + e.kind + '|'
  return scope + (e.kind === 'failed' ? e.label : e.triggered)
}
function eventKey(e: StrategyEvent) {
  return openingKey(e) + (e.kind !== 'failed' && e.ended ? '|closed' : '')
}

function validEvent(e: StrategyEvent, day: string) {
  if (!e || typeof e.id !== 'string' || !/^[a-z0-9-]{1,64}$/.test(e.id) || !label(e.name)
    || !isCalendarDate(e.asOf) || e.asOf > day) return false
  if (e.kind === 'failed') return label(e.label) && /^(?:(?:管理期货|谷底回补) · )?前推不成立$/.test(e.label)
  if ((e.kind !== 'behind' && e.kind !== 'drawdown') || !label(e.benchmark)
    || !isCalendarDate(e.anchor) || !isCalendarDate(e.triggered) || e.anchor >= e.triggered || e.triggered > e.asOf
    || !Number.isFinite(e.triggerValue) || e.triggerValue >= 0 || !Number.isFinite(e.current)) return false
  if (-e.triggerValue + 1e-12 < LIMITS[e.kind] && Date.parse(e.triggered) - Date.parse(e.anchor) < LIMITS.days * DAY) return false
  return e.ended === null ? e.current < 0
    : isCalendarDate(e.ended) && e.ended > e.triggered && e.ended <= e.asOf && e.current === 0
}

export function parseStrategyFeed(raw: unknown, now: Date) {
  const f = raw as StrategyFeed & { expires: Record<string,string> }
  if (!f || f.version !== 1 || !instant(f.generatedAt) || !Array.isArray(f.events) || f.events.length > 1000
    || !Number.isSafeInteger(f.total) || f.total < 1 || !Number.isSafeInteger(f.unavailable)
    || f.unavailable < 0 || f.unavailable > f.total || !f.expires || typeof f.expires !== 'object' || Array.isArray(f.expires)) return null
  const age = now.getTime() - Date.parse(f.generatedAt)
  if (age < 0 || age >= DAY || !f.events.every(e => validEvent(e, f.generatedAt.slice(0, 10)))) return null
  const ids = new Set(f.events.map(e => e.id))
  if (ids.size > f.total - f.unavailable || new Set(f.events.map(openingKey)).size !== f.events.length) return null
  const expired = new Set<string>()
  for (const [id, at] of Object.entries(f.expires)) {
    if (!ids.has(id) || !instant(at) || at <= f.generatedAt) return null
    if (Date.parse(at) <= now.getTime()) expired.add(id)
  }
  const cutoff = Date.parse(now.toISOString().slice(0, 10)) - RECOVERY_DAYS * DAY
  const events = f.events.filter(e => !expired.has(e.id) && (e.kind === 'failed' || !e.ended || Date.parse(e.ended) >= cutoff))
  return { events, unavailable: f.unavailable + expired.size, total: f.total, generatedAt: f.generatedAt }
}

export function createStrategyDigest({ env, now, log, site, fetchJson, repository, send }: Deps) {
  return async (res: Response, dryRun: boolean) => {
    const clock = now()
    const today = beijingDay(clock)
    const info = { strategy: true, today, dryRun }
    const reply = (data: object) => res.status(200).json({ ...info, ok: true, sent: false, ...data })
    const fail = (status: number, error: string) => {
      log.error('[strategy-digest]', error)
      return res.status(status).json({ ...info, ok: false, sent: false, error })
    }
    const disabled = env.STRATEGY_ALERTS_DISABLED === '1'
    if (disabled && !dryRun) return reply({ skipped: 'disabled' })
    const mailConfigured = ['GMAIL_USER','GMAIL_APP_PASSWORD','ALERT_EMAIL_TO'].every(k => !!env[k]?.trim())
    if (!dryRun && !mailConfigured) return fail(503, '策略邮件未配置')
    const repo = repository()
    if (!repo) return fail(503, '策略去重库未配置')
    let raw: unknown
    try { raw = await fetchJson(site + '/data/strategy-health-alerts.json') }
    catch { return fail(502, '读取策略预警快照失败') }
    const feed = parseStrategyFeed(raw, clock)
    if (!feed || feed.unavailable === feed.total) return fail(502, '策略预警快照异常、过期或全部数据待核')
    const { events, generatedAt, unavailable } = feed
    const summary = { generatedAt, unavailable, candidates: events.length }
    let sent: Set<string>
    try { sent = await repo.sent([...new Set(events.flatMap(e => [openingKey(e), eventKey(e)]))]) }
    catch { return fail(502, '无法核对策略推送记录，暂停发送') }
    // 解除须能找到对应的开警记录。历史已结束的预警不会在首次启用时补发。
    const fresh = events.filter(e => !sent.has(eventKey(e)) &&
      (e.kind === 'failed' || !e.ended || sent.has(openingKey(e))))
    if (dryRun) {
      const mail = fresh.length ? composeStrategyMail(fresh, site, today) : null
      return reply({ ...summary, disabled, mailConfigured, wouldSend: !!mail && !disabled && mailConfigured,
        ...(mail ? { subject: mail.subject, text: mail.text } : {}) })
    }
    if (!fresh.length) return reply({ ...summary, skipped: 'no-changes' })
    let claimed: Set<string>
    try {
      claimed = await repo.claim(fresh.map(e => ({ fingerprint: eventKey(e), day: today, kind: 'digest' })))
    } catch { return fail(502, '无法认领策略推送记录，暂停发送') }
    const items = fresh.filter(e => claimed.has(eventKey(e)))
    if (!items.length) return reply({ ...summary, skipped: 'already-sent' })
    try { await send(composeStrategyMail(items, site, today)) }
    catch {
      try { await repo.release(items.map(eventKey)) }
      catch { return fail(502, '策略邮件发送失败且认领未能释放，请人工核对') }
      return fail(502, '策略邮件发送失败，已释放认领')
    }
    log.info('[strategy-digest] 已发送事件数', items.length)
    return reply({ ...summary, sent: true, delivered: items.length })
  }
}
