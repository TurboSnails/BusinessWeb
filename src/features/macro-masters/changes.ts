// 周 / 月变化（2026-12-02 新增）：关键读数相对一周前、一月前的变化，
// 以及相对当时快照（public/data/macro-masters-history.json，scripts/macro-masters-snapshot.mjs 每天追加）是新发布还是修订。
import { useEffect, useState } from 'react'
import type { Point } from '../us-market/model'
import { loadDataJson } from '../../utils/dataJson'
import { number } from './format'
import { READING_LABELS, type SeriesKey, type SeriesMap } from './readings'
import type { Reading, ReadingKey } from './types'

type Readings = Partial<Record<ReadingKey, Reading | null>>
type Obs = [date: string, value: number]

export const HISTORY_FILE = 'macro-masters-history.json'

/** 快照文件：rows 只记相对上一状态有变化的读数，按日期折叠即得到当天看到的全部读数 */
export type HistoryFile = {
  startedOn?: string
  rows?: Array<[string, Record<string, Obs>]>
}

export type HistoryState =
  | { status: 'loading' }
  | { status: 'ok'; file: HistoryFile }
  | { status: 'error' }

export function useMastersHistory(): HistoryState {
  const [state, setState] = useState<HistoryState>({ status: 'loading' })
  useEffect(() => {
    let alive = true
    loadDataJson<HistoryFile>(HISTORY_FILE)
      .then(file => { if (alive) setState({ status: 'ok', file }) })
      .catch(() => { if (alive) setState({ status: 'error' }) })
    return () => { alive = false }
  }, [])
  return state
}

function validRows(file: HistoryFile | undefined): Array<[string, Record<string, Obs>]> {
  if (!file || !Array.isArray(file.rows)) return []
  return file.rows.filter((row): row is [string, Record<string, Obs>] =>
    Array.isArray(row) && typeof row[0] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row[0])
    && row[1] !== null && typeof row[1] === 'object')
}

/** 折叠到某日（含）为止：每个读数取当时最后一次记录的 [观测日, 值] */
export function snapshotAsOf(file: HistoryFile | undefined, date: string): Record<string, Obs> | undefined {
  const rows = validRows(file).filter(([d]) => d <= date)
  if (!rows.length) return undefined
  const state: Record<string, Obs> = {}
  for (const [, values] of rows) {
    for (const [key, obs] of Object.entries(values)) {
      if (Array.isArray(obs) && typeof obs[0] === 'string' && Number.isFinite(obs[1])) state[key] = [obs[0], obs[1]]
    }
  }
  return state
}

export function historyStart(file: HistoryFile | undefined): string | undefined {
  return file?.startedOn ?? validRows(file)[0]?.[0]
}

type ChangeKind = 'pct' | 'bp' | 'yield' | 'pp' | 'level'

export const CHANGE_ITEMS: Array<{ key: SeriesKey; label: string; kind: ChangeKind; unit?: string; gapDays?: number; monthly?: boolean }> = [
  { key: 'spx', label: '标普 500', kind: 'pct', gapDays: 5 },
  { key: 'hySpread', label: READING_LABELS.hySpread, kind: 'bp', gapDays: 5 },
  { key: 'tenYear', label: READING_LABELS.tenYear, kind: 'yield', gapDays: 5 },
  { key: 'realYield10', label: READING_LABELS.realYield10, kind: 'yield', gapDays: 8 },
  { key: 'forwardPe', label: READING_LABELS.forwardPe, kind: 'level', unit: '倍', gapDays: 10 },
  { key: 'erpProxy', label: READING_LABELS.erpProxy, kind: 'pp', unit: 'pp', gapDays: 10 },
  { key: 'epsRevision', label: READING_LABELS.epsRevision, kind: 'pp', gapDays: 10 },
  { key: 'vix', label: 'VIX', kind: 'level', unit: '点', gapDays: 5 },
  { key: 'fearGreed', label: READING_LABELS.fearGreed, kind: 'level', unit: '分', gapDays: 5 },
  { key: 'dxy', label: READING_LABELS.dxy, kind: 'pct', gapDays: 5 },
  { key: 'copperGold', label: READING_LABELS.copperGold, kind: 'pct', gapDays: 5 },
  { key: 'wti', label: READING_LABELS.wti, kind: 'pct', gapDays: 5 },
  { key: 'corePce', label: READING_LABELS.corePce, kind: 'pp', monthly: true },
  { key: 'unrate', label: READING_LABELS.unrate, kind: 'pp', monthly: true },
  { key: 'sahm', label: READING_LABELS.sahm, kind: 'pp', unit: 'pp', monthly: true },
  { key: 'claims', label: READING_LABELS.claims, kind: 'level', unit: '万人', gapDays: 10 },
  { key: 'nfci', label: READING_LABELS.nfci, kind: 'level', gapDays: 10 },
  { key: 'indpro6m', label: READING_LABELS.indpro6m, kind: 'pp', monthly: true },
  { key: 'curve10y3m', label: '10 年 − 3 个月利差（月均）', kind: 'yield', unit: 'pp', monthly: true },
]

export type ReleaseStatus = 'new' | 'revised' | 'same' | 'unknown'

export type ChangeRow = {
  key: SeriesKey
  label: string
  current?: Obs
  currentText: string
  week: string
  month: string
  weekStatus: ReleaseStatus
  monthStatus: ReleaseStatus
  revisedFrom?: string
}

export type ChangesView = {
  asOf: string
  weekRef: string
  monthRef: string
  rows: ChangeRow[]
  /** 快照从哪天开始积累；undefined 表示快照文件不可用 */
  since?: string
  weekSnapshot: boolean
  monthSnapshot: boolean
}

const DAY = 86_400_000

function shiftDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T12:00:00Z`) + days * DAY).toISOString().slice(0, 10)
}

function onOrBefore(points: readonly Point[] | undefined, date: string): Point | undefined {
  let best: Point | undefined
  for (const point of points ?? []) {
    if (point[0] > date) break
    best = point
  }
  return best
}

function valueText(kind: ChangeKind, value: number, unit = ''): string {
  // 铜金比这类很小的比值保留三位有效数字
  if (value !== 0 && Math.abs(value) < 0.01) return value.toPrecision(3)
  if (kind === 'bp') return number(value, 'bp')
  if (kind === 'yield' || kind === 'pp') return number(value, unit || '%')
  if (kind === 'pct') return number(value, unit)
  return number(value, unit)
}

function deltaText(kind: ChangeKind, from: number, to: number, unit = ''): string {
  let delta: number
  let suffix: string
  if (kind === 'pct') {
    if (from === 0) return '—'
    delta = (to / from - 1) * 100
    suffix = '%'
  } else if (kind === 'bp') {
    delta = to - from
    suffix = 'bp'
  } else if (kind === 'yield') {
    delta = (to - from) * 100
    suffix = 'bp'
  } else if (kind === 'pp') {
    delta = to - from
    suffix = 'pp'
  } else {
    delta = to - from
    suffix = unit
  }
  const digits = suffix === 'bp' ? 0 : kind === 'level' && Math.abs(delta) >= 10 ? 1 : 2
  const rounded = Number(delta.toFixed(digits))
  if (rounded === 0) return '持平'
  return `${rounded > 0 ? '+' : '−'}${number(Math.abs(rounded), suffix)}`
}

function sameValue(a: number, b: number): boolean {
  return Math.abs(a - b) <= Math.max(1e-9, Math.abs(b) * 1e-6)
}

function releaseStatus(current: Obs | undefined, ref: Obs | undefined): { status: ReleaseStatus; revisedFrom?: number } {
  if (!current || !ref) return { status: 'unknown' }
  if (ref[0] < current[0]) return { status: 'new' }
  if (ref[0] === current[0] && !sameValue(ref[1], current[1])) return { status: 'revised', revisedFrom: ref[1] }
  return { status: 'same' }
}

function currentObs(key: SeriesKey, readings: Readings, series: SeriesMap): Obs | undefined {
  const reading = key in READING_LABELS ? readings[key as ReadingKey] : undefined
  if (reading) return [reading.date, reading.value]
  const last = series[key]?.at(-1)
  return last ? [last[0], last[1]] : undefined
}

function compare(kind: ChangeKind, points: Point[] | undefined, current: Obs, ref: string, unit?: string, gapDays?: number): string {
  const before = onOrBefore(points, ref)
  if (!before) return '—'
  if (before[0] === current[0]) return '无新数据'
  // 日频 / 周频序列：对比日附近没有观测（如美元指数、WTI 本站只存月末值）就不硬比
  if (gapDays !== undefined && (Date.parse(ref) - Date.parse(before[0])) / DAY > gapDays) return '—'
  return deltaText(kind, before[1], current[1], unit)
}

function versusPrevious(kind: ChangeKind, points: Point[] | undefined, current: Obs, unit?: string): string {
  const previous = (points ?? []).filter(([date]) => date < current[0]).at(-1)
  if (!previous) return '—'
  return `${deltaText(kind, previous[1], current[1], unit)}（较 ${Number(previous[0].slice(5, 7))} 月）`
}

export function buildChanges(readings: Readings, series: SeriesMap, asOf: string, history?: HistoryFile): ChangesView {
  const weekRef = shiftDays(asOf, -7)
  const monthRef = shiftDays(asOf, -30)
  const weekSnap = snapshotAsOf(history, weekRef)
  const monthSnap = snapshotAsOf(history, monthRef)
  const rows = CHANGE_ITEMS.map(({ key, label, kind, unit, gapDays, monthly }): ChangeRow => {
    const current = currentObs(key, readings, series)
    if (!current) {
      return { key, label, currentText: '本站暂无', week: '—', month: '—', weekStatus: 'unknown', monthStatus: 'unknown' }
    }
    const points = series[key]
    const week = releaseStatus(current, weekSnap?.[key])
    const month = releaseStatus(current, monthSnap?.[key])
    const revisedFrom = week.revisedFrom ?? month.revisedFrom
    return {
      key, label, current,
      currentText: valueText(kind, current[1], unit),
      // 月度数据按观测月对比会和公布时间错开（10 月数据 11 月中才公布），改为与上一期比，周列留空
      week: monthly ? '—' : compare(kind, points, current, weekRef, unit, gapDays),
      month: monthly ? versusPrevious(kind, points, current, unit) : compare(kind, points, current, monthRef, unit, gapDays),
      weekStatus: week.status,
      monthStatus: month.status,
      ...(revisedFrom !== undefined ? { revisedFrom: valueText(kind, revisedFrom, unit) } : {}),
    }
  })
  return {
    asOf, weekRef, monthRef, rows,
    since: history ? historyStart(history) : undefined,
    weekSnapshot: Boolean(weekSnap),
    monthSnapshot: Boolean(monthSnap),
  }
}
