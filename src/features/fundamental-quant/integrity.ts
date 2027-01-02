import { isCalendarDate, isMarketTimestamp } from '../../utils/datasetEnvelope'
import type { DatasetResult } from '../../utils/dataJson'
import publication from './publication.json'
import { FLAG, type EvidenceFile, type EvidenceItem, type EvidenceStats, type ForwardFile, type PresetKey, type PresetMeta, type ScreenFile } from './types'

// 由 python -m factorlab.fq_publication 从已审定的定义生成。单因子、同名预设、中性对照分别核对。
type Identity = typeof publication[number]
const identities = new Map(publication.map(row => [row.kind + '/' + row.key, row]))
export const publishedPreset = (key: PresetKey) => identities.get('preset/' + key)
const presets = publication.filter(row => row.kind === 'preset')
const factors = publication.filter(row => row.kind === 'factor')
const officialSource = 'docs/research/factorlab-confirm-2026Q4/forward.json'

function requireValid(condition: unknown): asserts condition {
  if (!condition) throw new Error('基本面量化数据与已发布的研究记录不符')
}

const text = (value: unknown) => typeof value === 'string' && value.trim().length > 0
const code = (value: unknown) => typeof value === 'string' && /^\d{6}$/.test(value)
const optionalNumber = (value: unknown) => value === null || Number.isFinite(value)
const percentile = (value: number | null) => value === null || (Number.isFinite(value) && value >= 0 && value <= 100)
const bit = (value: number) => value === 0 || value === 1
const gain = (value: number) => Number.isFinite(value) && value >= -1
const month = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7))
const chinaDate = (ms: number) => new Date(ms + 8 * 3600_000).toISOString().slice(0, 10)
const close = (date: string) => Date.parse(date + 'T15:00:00+08:00')
const column = <T,>(values: T[], length: number, test: (value: T) => boolean) =>
  Array.isArray(values) && values.length === length && values.every(test)

function sameDecision(item: EvidenceItem | PresetMeta, pin: Identity | PresetMeta): boolean {
  return item.key === pin.key && item.verdict === pin.verdict && item.verdictSource === pin.verdictSource
    && item.verdictMetric === pin.verdictMetric && item.posthoc === pin.posthoc
}

export function matchesPreset(item: EvidenceItem, preset: PresetMeta | undefined): boolean {
  return item.kind === 'preset' && !!preset && sameDecision(item, preset)
}

function checkRanking(data: ScreenFile, key: PresetKey): void {
  const { code, top, scores, rank, flags, mcapFloat } = data.rows
  const n = code.length
  requireValid(column(top[key], n, bit) && column(scores[key], n, percentile) && column(rank[key], n, optionalNumber))
  const count = rank[key].filter(r => r != null).length
  const quota = Math.max(1, Math.round(count * 0.2))
  const ordered = new Array<number>(count)
  for (let i = 0; i < n; i++) {
    const r = rank[key][i]
    const score = scores[key][i]
    requireValid(top[key][i] === Number(r !== null && r <= quota))
    if (r === null) {
      requireValid(score === null)
      continue
    }
    requireValid(score !== null && Number.isInteger(r) && r >= 1 && r <= count && ordered[r - 1] === undefined)
    requireValid(!(flags[i] & (FLAG.SIZE_CUT | FLAG.OUT_OF_UNIVERSE)) && (mcapFloat[i] ?? 0) > 0)
    ordered[r - 1] = score
  }
  requireValid(ordered.every((score, i) => i === 0 || score <= ordered[i - 1]))
}

function checkScreen(data: ScreenFile): string {
  const { asof, rows, dataSnapshot, universe, industries } = data
  const n = rows.code.length
  requireValid(isCalendarDate(asof) && close(asof) <= Date.parse(data.generatedAt))
  requireValid([dataSnapshot.prices, dataSnapshot.fin].every(h => typeof h === 'string' && /^[a-f0-9]{64}$/.test(h)))
  requireValid(Array.isArray(industries) && industries.every(text) && Array.isArray(universe.rules) && universe.rules.every(text)
    && Array.isArray(data.selectionRules) && data.selectionRules.every(text) && (data.asofNote === undefined || text(data.asofNote)))
  requireValid(n > 0 && n === universe.listed && column(rows.code, n, code) && new Set(rows.code).size === n && column(rows.name, n, text))
  requireValid(column(rows.ind, n, v => Number.isInteger(v) && v >= -1 && v < industries.length)
    && [rows.mcap, rows.mcapFloat, rows.amt20].every(col => column(col, n, optionalNumber))
    && column(rows.f8, n, v => v === null || (Number.isInteger(v) && v >= 0 && v <= 8))
    && column(rows.sizeTier, n, v => v === null || bit(v) || v === 2)
    && column(rows.flags, n, v => Number.isInteger(v) && v >= 0 && v < 1024))
  requireValid(universe.inUniverse === rows.flags.filter(f => !(f & FLAG.OUT_OF_UNIVERSE)).length
    && universe.afterSizeCut === rows.flags.filter(f => !(f & (FLAG.SIZE_CUT | FLAG.OUT_OF_UNIVERSE))).length)
  requireValid(column(rows.reportPeriod, n, v => v === null || (isCalendarDate(v) && v <= asof))
    && dataSnapshot.latestReportPeriod === rows.reportPeriod.reduce<string>((last, d) => d && d > last ? d : last, ''))
  requireValid(data.factors.length === factors.length && new Set(data.factors.map(f => f.key)).size === factors.length)
  for (const f of data.factors) {
    const pin = identities.get('factor/' + f.key)
    requireValid(pin && f.direction === pin.direction && f.unit === pin.unit && f.group === pin.group && f.label === pin.label && text(f.short))
    requireValid(column(rows.display[f.key], n, optionalNumber) && column(rows.pct[f.key], n, percentile)
      && column(rows.pctScope[f.key], n, bit))
  }
  requireValid(data.presets.length === presets.length && new Set(data.presets.map(p => p.key)).size === presets.length)
  for (const p of data.presets) {
    const pin = publishedPreset(p.key)
    requireValid(pin && sameDecision(p, pin) && p.label === pin.label && (p.since ?? null) === pin.since && text(p.verdictNote)
      && text(p.short) && (p.selectionNote === undefined || text(p.selectionNote))
      && JSON.stringify(p.components.map(c => [c.factor, c.sign])) === JSON.stringify(pin.components) && p.components.every(c => text(c.label)))
    checkRanking(data, p.key)
  }
  return asof
}

function checkStats(stats: EvidenceStats, pin: Identity, mode: EvidenceStats['mode']): void {
  requireValid(stats.mode === mode && stats.trialId === pin[mode] && stats.sourceHash === pin.sourceHash
    && stats.paramsHash === pin.paramsHash && stats.configHash === pin.configHash && stats.dataSnapshot === pin.dataSnapshot)
  requireValid(isCalendarDate(stats.firstPeriod) && isCalendarDate(stats.lastPeriodEnd) && stats.firstPeriod < stats.lastPeriodEnd
    && stats.lastPeriodEnd <= '2023-09-30' && Number.isInteger(stats.nPeriods) && stats.nPeriods > 0)
  requireValid([stats.universeMean, stats.coverageMean, stats.rankIcMean, stats.rankIcT, stats.rankIcPos, stats.rankIcIr,
    stats.tmuCapMean, stats.tmuCapT, stats.pTmu, stats.tmuEwMean, stats.tmuEwT, stats.tmbEwMean,
    stats.topTurnoverMean, stats.capacityMedianPosAdv].every(optionalNumber))
  for (const b of [stats.bt.cap, stats.bt.equal]) {
    requireValid([b.topCagr, b.topSharpe, b.topMaxdd, b.excessCagr, b.excessIr, b.turnover].every(optionalNumber)
      && (b.topMaxdd === null || (b.topMaxdd >= -1 && b.topMaxdd <= 0)))
  }
}

function checkEvidence(data: EvidenceFile): string {
  const seen = new Set<string>()
  let end = ''
  requireValid([data.zone.explore, data.zone.validate, data.zone.lockbox].every(text)
    && Array.isArray(data.method) && data.method.every(text))
  for (const item of data.items) {
    const id = item.kind + '/' + item.key
    const pin = identities.get(id)
    requireValid(pin && !seen.has(id) && sameDecision(item, pin) && item.direction === pin.direction
      && item.label === pin.label && item.group === pin.group && text(item.verdictNote))
    seen.add(id)
    checkStats(item.explore, pin, 'explore')
    if (pin.validate !== null) {
      requireValid(item.validate)
      checkStats(item.validate, pin, 'validate')
    } else requireValid(item.validate === undefined)
    const { date, topCap, topEw, univCap, univEw, rankIc, tmbEw } = item.series
    const n = date.length
    // nPeriods 是有有效 RankIC 的期数，不能据此截掉有分组收益、缺 RankIC 的月份。
    requireValid(n >= item.explore.nPeriods && Array.isArray(date) && date.every((d, i) => isCalendarDate(d)
      && (i === 0 ? d > item.explore.firstPeriod : month(d) === month(date[i - 1]) + 1)) && date[n - 1] === item.explore.lastPeriodEnd)
    requireValid([topCap, topEw].every(col => column(col, n, gain))
      && [univCap, univEw].every(col => column(col, n, v => Number.isFinite(v) && v > -1))
      && column(rankIc, n, v => v === null || (Number.isFinite(v) && Math.abs(v) <= 1)) && column(tmbEw, n, Number.isFinite)
      && rankIc.filter(v => v !== null).length === item.explore.nPeriods)
    if (date[n - 1] > end) end = date[n - 1]
  }
  requireValid(seen.size === publication.length)
  return end
}

function checkForward(data: ForwardFile): string {
  const { official, snapshots } = data
  const generated = Date.parse(data.generatedAt)
  const utcMonth = month(new Date(generated).toISOString())
  requireValid(text(data.note) && Array.isArray(official) && official.length === 1 && snapshots.length > 0)
  const record = official[0]
  requireValid(record.preset === 'cn_multi4' && record.metric === 'tmu_ew' && record.source === officialSource
    && record.label === '预注册候选' && Array.isArray(record.months))
  record.months.forEach(({ period, value }, i) => {
    requireValid(typeof period === 'string' && isCalendarDate(period + '-01') && month(period) === month('2026-12') + i
      && month(period) < utcMonth && Number.isFinite(value))
  })
  let lastFreeze = 0
  snapshots.forEach(({ asof, frozenAt, holdings, realized }, i) => {
    requireValid(isCalendarDate(asof) && month(asof) === month('2026-11') + i && isMarketTimestamp(frozenAt))
    const freeze = Date.parse(frozenAt)
    requireValid(freeze >= close(asof) && freeze <= generated && freeze > lastFreeze
      && month(new Date(freeze).toISOString()) <= month(asof) + 1)
    lastFreeze = freeze
    const active = presets.filter(row => !row.since || month(row.since) <= month(asof))
    requireValid(Object.keys(holdings).length === active.length)
    for (const { key } of active) {
      const target = holdings[key as PresetKey]
      requireValid(target && Array.isArray(target.code) && target.code.length && target.code.every(code)
        && new Set(target.code).size === target.code.length)
      requireValid(column(target.wCap, target.code.length, w => Number.isFinite(w) && w > 0)
        && Math.abs(target.wCap.reduce((sum, w) => sum + w, 0) - 1) <= 1e-9)
    }
    if (realized === undefined) return requireValid(i === snapshots.length - 1 || month(asof) + 1 >= utcMonth)
    requireValid(realized.netOfCost === true && isCalendarDate(realized.periodEnd)
      && month(realized.periodEnd) === month(asof) + 1 && month(realized.periodEnd) < utcMonth
      && (!snapshots[i + 1] || snapshots[i + 1].asof === realized.periodEnd)
      && gain(realized.univCap) && gain(realized.univEw) && Object.keys(realized.byPreset).length === active.length)
    for (const { key } of active) {
      const result = realized.byPreset[key as PresetKey]
      requireValid(result && gain(result.topCap) && gain(result.topEw))
    }
  })
  return snapshots[snapshots.length - 1].asof
}

/** 名称只能从同日且同一名单的截面补齐。冻结权重来自未舍入市值，截面只有四位有效数字。 */
export function forwardScreenNotice(forward: ForwardFile, screen: ScreenFile | null): string | null {
  const current = forward.snapshots[forward.snapshots.length - 1]
  if (!screen || !current || current.asof !== screen.asof) return '没有同日选股截面，仅展示前推文件中的记录。'
  const { code, mcapFloat, rank, top } = screen.rows
  for (const { key, since } of screen.presets) {
    if (since && month(current.asof) < month(since)) continue
    const holding = current.holdings[key]
    const selected = top[key].flatMap((flag, i) => flag ? [i] : [])
    selected.sort((a, b) => rank[key][a]! - rank[key][b]!)
    const total = selected.reduce((sum, i) => sum + mcapFloat[i]!, 0)
    if (!holding || !total || selected.length !== holding.code.length || selected.some((i, j) =>
      code[i] !== holding.code[j] || Math.abs(mcapFloat[i]! / total / holding.wCap[j] - 1) > 0.0011)) {
      return '同日选股结果与冻结名单或权重不一致，仅展示前推文件中的记录。'
    }
  }
  return null
}

export interface FqFiles { screen: ScreenFile; evidence: EvidenceFile; forward: ForwardFile }

const checks: { [K in keyof FqFiles]: (file: FqFiles[K]) => string } = {
  screen: checkScreen, evidence: checkEvidence, forward: checkForward,
}

export function checkedFile<K extends keyof FqFiles>(kind: K, result: DatasetResult<FqFiles[K]>, now = Date.now()) {
  const { meta, freshness, data } = result
  requireValid(data.schema === 'fq-' + kind + '-cn/1' && isMarketTimestamp(data.generatedAt) && Date.parse(data.generatedAt) <= now)
  const asof = checks[kind](data)
  const historical = kind === 'evidence'
  requireValid(meta && meta.schemaVersion === 1 && meta.asOf === asof && meta.generatedAt === data.generatedAt
    && meta.frequency === (historical ? 'static' : 'monthly') && meta.currency === 'CNY'
    && (historical ? meta.status === 'complete' : meta.calendar === 'cn'))
  if (historical) return { data }
  const issues = []
  if (month(asof) < month(chinaDate(now)) - 1) issues.push('上月末的名单尚未更新')
  else if (freshness?.stale) issues.push('数据已过期')
  if (meta.status === 'partial' || ('asofNote' in data && data.asofNote)) issues.push('截面有数据限制')
  const notice = issues.length ? `${issues.join('，')}。名单截至 ${asof}，仅供历史研究。` : undefined
  return { data, notice }
}
