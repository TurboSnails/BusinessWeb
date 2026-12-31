// EDGAR 增量的持久状态 data-raw/screener-us/edgar-state.json（design 第 3.2 节）：随数据同一次提交，
// 不放 Actions 缓存——换运行器、缓存丢失都不影响增量。≤ 512 KB，超过时生成失败（不静默截断）。
//
// 相对 design 的补充：
// - days[*].status 多一个 'closed'：该营业日之后至少 3 个营业日的索引都已落地、季度目录里却没有它（临时闭馆，
//   如国丧日），按 SEC 未开门处理、允许水位越过；判定前必须读到季度目录，读不到就按 not-landed 停住。
// - 已结束（ingested / no-facts）的 accession 在文件里按索引日分组只存号码（settled），accessions 只放 pending 的完整记录；
//   读入时展开回 accessions（内存结构与 design 相同）。旺季 10 个营业日约 4,800 份申报，逐条完整记录会超过 512 KB。
// - excluded：剔除的非经营实体 CIK（基金、ETF 信托等，没有定期报告），之后的运行不再逐家重查；
//   它们在每日索引里出现财报类申报时照常重取。
// - published：本代两份发布文件在磁盘上的 SHA-256（{ fundamentals, securities }）。状态文件是三份文件里最后改名的
//   提交点，下次启动先核对摘要，混代（数据改了一半）就停止，见 commit.mjs。
// - coldStart 的暂存改为每批独立、不可变的键（含快照标识与批号），batches 记每批的键与内容摘要；
//   提交进度前先把暂存读回核对摘要（能恢复才记为完成）。
// - coverPending：封面 R1 404 的发行人。申报入账后仍按 UTC 自然日重取，封面恢复就更新证券结构。
//   旧文件没有这个字段时读成 null，增量首轮按 CLASS_UNKNOWN / ADR_RATIO_MISSING 补名单。
// - coverAttemptDay：最近一次封面补取的 UTC 日，同一天重跑不再取。
// - coverAttempt：当天各发行人最近一次封面取数（含成功但因 companyfacts 暂缺尚未并入的）。同一天同一 accession 不再请求。
//   只留当前 UTC 日：跨日之后的重试由 coverPending / coverAttemptDay 决定。落盘压成 { d, a: { cik: [accn, flags] } }，
//   flags 为 ok=1、applied=2。口径整库重算当天约 4,000 家要记封面，逐条对象会把状态文件顶过 512 KB。
// - rulesVersion：生成这批行时的口径版本。缺失或与代码不一致时，无新申报的发行人也整库重算。
// - rulesPending：口径重算时上游暂缺、仍沿用旧行的 CIK，恢复后补算。
import { businessDaysBetween, shiftBusinessDays } from './sec-calendar.mjs'

export const STATE_SCHEMA = 'screener-edgar-state/2'
export const STATE_MAX_BYTES = 512 * 1024
export const KEEP_BUSINESS_DAYS = 10
export const OVERLAP_BUSINESS_DAYS = 5
export const MAX_ATTEMPTS = 5

export const emptyState = () => ({ schema: STATE_SCHEMA, watermark: null, days: {}, accessions: {}, excluded: [], published: null, coldStart: null, coverPending: [], coverAttemptDay: null, coverAttempt: {}, rulesVersion: null, rulesPending: [] })

const SETTLED = ['ingested', 'no-facts']

/** 读状态：文件缺失、解析失败或 schema 不认识 → null（需要冷启动）。settled 里的已结束 accession 展开回 accessions */
export function parseState(text) {
  if (text == null) return null
  try {
    const s = JSON.parse(text)
    if (s?.schema !== STATE_SCHEMA) return null
    const accessions = { ...(s.accessions ?? {}) }
    for (const [day, groups] of Object.entries(s.settled ?? {})) {
      for (const state of SETTLED) for (const acc of groups?.[state] ?? []) accessions[acc] = { cik: null, form: null, indexDay: day, state, attempts: null, lastAttemptDay: null }
    }
    return {
      schema: STATE_SCHEMA, watermark: s.watermark ?? null, days: s.days ?? {}, accessions, excluded: s.excluded ?? [], published: s.published ?? null, coldStart: s.coldStart ?? null,
      coverPending: Array.isArray(s.coverPending) ? [...s.coverPending].map(String).sort() : null,
      coverAttemptDay: s.coverAttemptDay ?? null,
      coverAttempt: readCoverAttempt(s.coverAttempt ?? s.coverFail),
      rulesVersion: s.rulesVersion ?? null,
      rulesPending: Array.isArray(s.rulesPending) ? [...s.rulesPending].map(String).sort() : [],
    }
  } catch {
    return null
  }
}

const sortObject = obj => Object.fromEntries(Object.keys(obj).sort().map(k => [k, obj[k]]))

const attemptFlags = a => (a?.ok ? 1 : 0) + (a?.applied ? 2 : 0)

/** 读封面取数记录：内存里一律展开成 { accn, day, ok, applied }。兼容旧对象写法与旧名 coverFail */
function readCoverAttempt(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  if (raw.a && typeof raw.a === 'object' && !Array.isArray(raw.a)) {
    const day = raw.d ?? null
    const out = {}
    for (const [cik, v] of Object.entries(raw.a)) {
      if (!Array.isArray(v) || !v[0]) continue
      const flags = Number(v[1]) || 0
      out[cik] = { accn: String(v[0]), day, ok: !!(flags & 1), applied: !!(flags & 2) }
    }
    return out
  }
  const out = {}
  for (const [cik, v] of Object.entries(raw)) {
    if (Array.isArray(v) && v[0]) {
      const flags = Number(v[2] ?? v[1]) || 0
      out[cik] = { accn: String(v[0]), day: v[2] != null ? v[1] : null, ok: !!(flags & 1), applied: !!(flags & 2) }
    } else if (v && typeof v === 'object') {
      out[cik] = { accn: v.accn, day: v.day ?? null, ok: !!v.ok, applied: !!v.applied }
    }
  }
  return out
}

/** 封面取数只服务当天的去重；跨日记录丢掉，重试交给 coverPending */
export function pruneCoverAttempts(state, day) {
  state.coverAttempt = Object.fromEntries(Object.entries(state.coverAttempt ?? {}).filter(([, a]) => a?.day === day))
  return state
}

function writeCoverAttempt(attempts) {
  const entries = Object.entries(attempts ?? {}).filter(([, a]) => a?.accn)
  if (!entries.length) return {}
  const days = new Set(entries.map(([, a]) => a.day ?? null))
  if (days.size === 1) {
    return { d: [...days][0], a: sortObject(Object.fromEntries(entries.map(([cik, a]) => [cik, [a.accn, attemptFlags(a)]]))) }
  }
  return sortObject(Object.fromEntries(entries.map(([cik, a]) => [cik, [a.accn, a.day ?? null, attemptFlags(a)]])))
}

/** 确定性序列化：键排序，每个 accession 一行（便于 git 增量） */
export function serializeState(state) {
  const head = { schema: state.schema, watermark: state.watermark }
  const days = sortObject(state.days)
  const acc = sortObject(state.accessions)
  // 未结束（pending）的逐条完整记录；已结束的只需 accession 号与索引日（用于跳过与裁剪），按日分组存列表——
  // 财报旺季 10 个营业日约 4,800 份申报，逐条完整记录约 750 KB，超过上限
  const pending = Object.entries(acc).filter(([, v]) => !SETTLED.includes(v.state))
  const accLines = pending.map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify({ cik: v.cik, form: v.form, indexDay: v.indexDay, state: v.state, attempts: v.attempts, lastAttemptDay: v.lastAttemptDay })}`)
  const settled = {}
  for (const [k, v] of Object.entries(acc)) if (SETTLED.includes(v.state)) ((settled[v.indexDay] ??= {})[v.state] ??= []).push(k)
  const settledLines = Object.keys(settled).sort().map(d => `    ${JSON.stringify(d)}: ${JSON.stringify(Object.fromEntries(SETTLED.filter(x => settled[d][x]).map(x => [x, settled[d][x].sort()])))}`)
  const dayLines = Object.entries(days).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify({ status: v.status, lines: v.lines, sha256: v.sha256 })}`)
  return [
    '{',
    `  "schema": ${JSON.stringify(head.schema)},`,
    `  "watermark": ${JSON.stringify(head.watermark)},`,
    `  "days": {${dayLines.length ? `\n${dayLines.join(',\n')}\n  ` : ''}},`,
    `  "accessions": {${accLines.length ? `\n${accLines.join(',\n')}\n  ` : ''}},`,
    `  "settled": {${settledLines.length ? `\n${settledLines.join(',\n')}\n  ` : ''}},`,
    `  "excluded": ${JSON.stringify([...(state.excluded ?? [])].sort())},`,
    `  "published": ${JSON.stringify(state.published ? { fundamentals: state.published.fundamentals, securities: state.published.securities } : null)},`,
    `  "coldStart": ${JSON.stringify(state.coldStart)},`,
    `  "coverPending": ${JSON.stringify([...(state.coverPending ?? [])].sort())},`,
    `  "coverAttemptDay": ${JSON.stringify(state.coverAttemptDay ?? null)},`,
    `  "coverAttempt": ${JSON.stringify(writeCoverAttempt(state.coverAttempt))},`,
    `  "rulesVersion": ${JSON.stringify(state.rulesVersion ?? null)},`,
    `  "rulesPending": ${JSON.stringify([...(state.rulesPending ?? [])].sort())}`,
    '}',
    '',
  ].join('\n')
}

export function checkStateSize(text) {
  const bytes = Buffer.byteLength(text)
  if (bytes > STATE_MAX_BYTES) throw new Error(`状态文件 ${bytes} 字节，超过上限 ${STATE_MAX_BYTES}（不截断，作业失败）`)
  return bytes
}

/**
 * 水位推进：从 watermark 的下一个营业日起逐日检查，只有已落地（或判定闭馆）才推进；遇到没落地的日子就停，
 * 后面的日子即使处理过也不越过它。
 */
export function advanceWatermark(watermark, dayStatus, latest) {
  let wm = watermark
  for (const d of businessDaysBetween(shiftBusinessDays(wm, 1), latest)) {
    const s = dayStatus[d]?.status
    if (s === 'landed' || s === 'closed') wm = d
    else break
  }
  return wm
}

/** 只保留最近 KEEP_BUSINESS_DAYS 个营业日；accession 只留这些日子里的和仍在重试的 */
export function pruneState(state, latest) {
  const keep = new Set(businessDaysBetween(shiftBusinessDays(latest, -(KEEP_BUSINESS_DAYS - 1)), latest))
  state.days = Object.fromEntries(Object.entries(state.days).filter(([d]) => keep.has(d)))
  state.accessions = Object.fromEntries(Object.entries(state.accessions).filter(([, a]) => a.state === 'pending' || keep.has(a.indexDay)))
  return state
}
