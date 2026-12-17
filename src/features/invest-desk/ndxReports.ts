import { isCalendarDate } from '../../utils/datasetEnvelope'
import {
  buildTrack,
  parseEarningsTrack,
  type EarningsTrackFile,
} from '../research-hub/earningsTrack.ts'
import type { Datasets, Metric, Reading } from './types'

const WINDOW_DAYS = 90
const MIN_SAMPLE = 5
const TO = '/earnings'

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

function addCalendarDays(day: string, delta: number): string | null {
  if (!isCalendarDate(day)) return null
  const ms = Date.parse(`${day}T00:00:00.000Z`) + delta * 86_400_000
  if (!Number.isFinite(ms)) return null
  return new Date(ms).toISOString().slice(0, 10)
}

function minDay(a: string, b: string): string {
  return a <= b ? a : b
}

function ndxMemberCodes(data: Datasets, day: string): string[] {
  const file = data['index-history']
  if (!isRecord(file) || !isRecord(file.indexes)) return []
  const ndx = file.indexes.ndx
  if (!isRecord(ndx) || !Array.isArray(ndx.members)) return []
  if (isRecord(ndx.agg) && (!isCalendarDate(ndx.agg.date) || ndx.agg.date > day)) return []
  const codes: string[] = []
  const seen = new Set<string>()
  for (const row of ndx.members) {
    if (!isRecord(row)) continue
    const code = typeof row.code === 'string' ? row.code.trim() : ''
    if (!code || seen.has(code)) continue
    seen.add(code)
    codes.push(code)
  }
  return codes
}

function trackFile(data: Datasets): EarningsTrackFile | null {
  const raw = data['earnings-track']
  const parsed = parseEarningsTrack(raw)
  return parsed.success ? parsed.data : null
}

type Hit = {
  code: string
  date: string
  resultAsOf: string
  direction: 'above' | 'below' | 'inline'
}

/**
 * 在 [start, end] 内取该公司最近一次有 EPS 超预期依据的披露（每公司至多一次）。
 * 依据 = research-hub/earningsTrack 同币种、披露日前预期与结果配对后的 eps.surprise。
 */
function latestHit(file: EarningsTrackFile, code: string, start: string, end: string): Hit | null {
  const tracked = buildTrack(file, 'us', code)
  let best: Hit | null = null
  for (const row of tracked.history) {
    if (row.phase !== 'reported') continue
    if (row.date < start || row.date > end) continue
    if (!row.resultAsOf || row.resultAsOf > end) continue
    const surprise = row.eps.surprise
    if (!surprise) continue
    if (!best || row.date > best.date || (row.date === best.date && row.resultAsOf > best.resultAsOf)) {
      best = { code, date: row.date, resultAsOf: row.resultAsOf, direction: surprise.direction }
    }
  }
  return best
}

function stateOf(beat: number, n: number): string {
  const r = beat / n
  if (r >= 0.6) return '多数超预期'
  if (r <= 0.4) return '超预期偏少'
  return '超预期参半'
}

/**
 * 纳指100成分 × 财报追踪 的独立 EPS 超预期样本读数（非指数盈利增长）。
 * 样本 < 5 或数据不足时返回 undefined。
 */
export function ndxReports(data: Datasets, day: string): Reading | undefined {
  if (!isCalendarDate(day)) return undefined
  const file = trackFile(data)
  if (!file) return undefined
  const members = ndxMemberCodes(data, day)
  if (!members.length) return undefined

  const end = minDay(file.asOf, day)
  const start = addCalendarDays(end, 1 - WINDOW_DAYS)
  if (!start) return undefined

  const hits: Hit[] = []
  for (const code of members) {
    const hit = latestHit(file, code, start, end)
    if (hit) hits.push(hit)
  }
  if (hits.length < MIN_SAMPLE) return undefined

  hits.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.code.localeCompare(b.code)))
  const beat = hits.filter(h => h.direction === 'above').length
  const miss = hits.filter(h => h.direction === 'below').length
  const inline = hits.length - beat - miss
  const ratio = (beat / hits.length) * 100
  const codes = hits.map(h => h.code)
  const firstDate = hits[0]!.date
  const lastDate = hits[hits.length - 1]!.date
  const coverPct = (hits.length / members.length) * 100

  const metric: Metric = {
    label: 'EPS 超预期占比（' + beat + '/' + hits.length + ' 家）',
    unit: '%',
    points: [[end, Math.round(ratio * 10) / 10]],
    source: '财报追踪',
    frequency: '日',
    note: `近${WINDOW_DAYS}日纳指成分且有同币种EPS配对依据的公司中，实际高于事前预期的占比。非指数盈利增速。`,
  }

  return {
    id: 'earnings',
    state: stateOf(beat, hits.length),
    observation: [
      `在有可比预期的纳指成分公司中，${ratio.toFixed(1)}% 的每股盈利超过预期（${beat}/${hits.length}）。样本占比不代表指数盈利增速`,
      `统计期 ${start} 至 ${end}，实际披露日为 ${firstDate} 至 ${lastDate}`,
      `计入 ${hits.length} 家，覆盖当前 ${members.length} 只成分股的 ${coverPct.toFixed(0)}%，包括 ${codes.join('、')}`,
      inline > 0 ? `其中持平 ${inline}、低于预期 ${miss}` : `其中低于预期 ${miss}`,
    ].filter(Boolean).join('。') + '。',
    counter: '超预期占比达到 60% 或降至 40% 时重新判断。样本少于 5 家时不作判断。',
    to: TO,
    metrics: [metric],
  }
}
