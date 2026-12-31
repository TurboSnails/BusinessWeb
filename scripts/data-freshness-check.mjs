// 数据新鲜度巡检：读关键数据文件里的「真实观测日期」，按市场交易日与各数据组阈值判断是否过期，
// 并汇总各定时工作流的最近结论与排程延迟。规则见 docs/data-maintenance.md「如何判断过期」：
// 文件修改时间、提交时间、generatedAt 都不算观测日期，这里一律不用。
//
// 用法：node scripts/data-freshness-check.mjs [--json out.json] [--md out.md] [--now ISO] [--root DIR] [--no-gh]
// 未给 --json/--md 时把 Markdown 打到 stdout。退出码恒为 0；是否告警看 JSON 的 alarm 字段。
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  daysBetween, latestReadySession, recentTradingDays, tradingDaysBetween, addDays,
  HOLIDAY_COVERAGE_THROUGH, holidayCoverageGaps, localParts, marketDate, MARKETS,
} from './lib/trading-calendar.mjs'
import { datasetPayload, isDatasetEnvelope, metaProblems, pickMeta } from './lib/dataset-envelope.mjs'
import { beijingDay } from './lib/finance-news/wscn.mjs'
import { specFor } from './lib/dataset-specs.mjs'
import { checkDue as erpMonthDue } from './erp-forward-record.mjs'
import { beijingToday, checkPublishedTier } from './lib/combined-strategy/tier-freshness.mjs'
import { WORKFLOW_OUTPUTS, earlyCloseDateError, expectedFor } from './lib/workflow-outputs.mjs'
import { DEFINITIONS, staleLimitOf } from './lib/market-radar/indicators.mjs'

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url))

/**
 * 各数据组阈值（滞后超过 max 即过期）。trading = 该市场交易日数（截至应已落地的最近交易日），days = 自然日。
 * - dailyQuote：公司行情、估值覆盖层、林奇 PE、指数、ETF 技术面、DCF 现价、美股收盘扫描——每个工作日自动刷新，
 *   允许 GitHub 排程迟到 7–9 小时或偶发一次失败，超过 3 个交易日才告警。
 * - dailyAnalysis：每日分析只在当天收盘后落盘，少一个交易日就告警（2026-11-12 漏档即属此类），近 10 个交易日缺档也告警。
 * - cycleDaily：周期页日频事实（融资、成交额、国债、ERP 等），部分官方源 T+1～T+2 才发布，放宽到 5 个交易日。
 * - weekly：周度序列（Forward PE、换手率 52 周比、周期周报、信号台账、评级复盘、趋势规则回测），10 个自然日。
 * - monthly：月末观测（恒生官方 PE 月报，次月初发布），45 个自然日。
 * - fredWeeklyRelease：FRED DEXHKUS（美联储 H.10）是日频观测但每周一才批量发布到上周五，最新观测正常就滞后 3–10 天
 *   （周一假日顺延一天），按 12 个自然日判断，不当作日频 5 个交易日。
 * - breadth：成分 MA200 宽度分批轮询，沿用生产脚本自身的 14 天口径（market-cycle-breadth.mjs）。
 * - fpe：手动/月度录入的指数 Forward PE（日期标在月初），62 天。
 * - macro：逐指标阈值直接调用 src/features/macro/quality.ts。
 * - 季报类（国家队持仓）：按法定披露截止日 + 14 天宽限推算「应已有的最新报告期」。
 * - staleShare：同一文件里单条记录过期/缺日期的占比超过 10% 也算过期（批量采集失败但少数成功的情形）；低于此值只提示。
 */
export const THRESHOLDS = {
  dailyQuote: { unit: 'trading', max: 3 },
  dailyAnalysis: { unit: 'trading', max: 0 },
  dailyAnalysisWindow: 10,
  cycleDaily: { unit: 'trading', max: 5 },
  weekly: { unit: 'days', max: 10 },
  monthly: { unit: 'days', max: 45 },
  fredWeeklyRelease: { unit: 'days', max: 12 },
  breadth: { unit: 'days', max: 14 },
  cycleReport: { unit: 'days', max: 8 },
  fpe: { unit: 'days', max: 62 },
  earningsSource: { unit: 'days', max: 3 },
  portfolioPrices: { unit: 'days', max: 5 },
  usNews: { unit: 'days', max: 2 },
  financeNews: { unit: 'days', max: 2 },
  macroCalendar: { unit: 'days', max: 2 },
  memoryDaily: { unit: 'days', max: 7 },
  memoryWeekly: { unit: 'days', max: 21 },
  // FINRA ATS 周度：一档股票晚约 2 周发布，最新一周的周一正常距今 14–28 天；再留 10 天给假日顺延与一次失败
  finraAtsWeekly: { unit: 'days', max: 38 },
  // 收盘后批量采集的页签产物（开盘啦、同花顺、今天几星、短线情绪、中国市场）：工作流自己已在当天判失败，
  // 巡检再兜一层，连续 2 个交易日没更新才告警（应到交易日按各工作流 readyAfter 推算，见 scripts/lib/workflow-outputs.mjs）
  cnTabs: { unit: 'trading', max: 1 },
  disclosureSlackDays: 14,
  staleShare: 0.1,
}

/**
 * 已知「源本身没有新数据」的情形：命中后标为「已知停更」，不触发告警。
 * - id 支持末尾 * 前缀匹配；
 * - observedDate：只在观测日仍等于该日期时生效（序列恢复后又停住会重新告警）；
 * - until：到期后自动失效，逼着人重新核实。
 */
export const ALLOWLIST = [
  { id: 'macro.us.equityShare', until: '2026-12-31', reason: '美联储 Z.1 资金流量表季度发布（日期标季初），2026Q3 版预计 12 月中旬发布' },
  { id: 'macro.us.buffett', until: '2026-12-31', reason: '分子取 Z.1 季度数据，随 Z.1 发布节奏更新' },
  { id: 'macro.us.debtService', until: '2026-12-31', reason: '美联储家庭偿债比季度发布，滞后约一个季度' },
  { id: 'macro.us.ccDelinq', until: '2026-12-31', reason: '美联储信用卡拖欠率季度发布，滞后约一个季度' },
  { id: 'nationalTeam.etfHolders', observedDate: '2025-12-31', until: '2027-04-30', reason: '实名持有人榜单源最新仍为 2025-12-31；2026H1 原件只披露匿名结构（etf.json holderFreshnessNote）' },
  { id: 'envelope.national-team/etf', observedDate: '2025-12-31', until: '2027-04-30', reason: '同上：etf.json 外壳数据日即实名持有人报告期，源最新仍为 2025-12-31' },
  // 2026-12-06 巡检登记
  { id: 'tabs.kpl-tabs.kpl-funds', observedDate: '2026-11-27', until: '2026-12-31', reason: '主力资金四个排行的源（东财 push2）境外 502，2026-12-04 起有意降级（91e2581f1）：资金历史单独发布到 kpl-funds-history.json，页面保留 11-27 的存档排行' },
  { id: 'envelope.kpl-funds', observedDate: '2026-11-27', until: '2026-12-31', reason: '同上：kpl-funds.json 外壳数据日即页面保留的 11-27 排行快照' },
  { id: 'macro.hk.hkd', observedDate: '2026-11-23', until: '2026-12-15', reason: 'FRED DEXHKUS（美联储 H.10）源本身最新观测即 2026-11-23（2026-12-06 核对 fredgraph.csv），不是抓取失败' },
  { id: 'envelope.kpl-irm-sun', observedDate: '2026-12-13', until: '2026-12-29', reason: '周日分片：12-20（周日）两个平台都没有任何回复，没有新内容可写；页面按索引读分片，不读这份旧文件。12-27 起休市日零回复会写空分片' },
  // L-139 首个排序日 2026-12-31；在此之前空壳 asOf 停在建档日，不算采集停更
  { id: 'envelope.cbond-bsdl-forward/l139', observedDate: '2026-12-06', until: '2027-01-07', reason: 'L-139 第一个排序日是 2026-12-31，此前 rankings/prices 为空，外壳 asOf 停在 2026-12-06 建档日；12-31 收盘后开始逐日更新' },
]

// 决策页实际读取的文件。market-cycle-auto 混合多市场，连续降级按 A 股交易日计。
const DECISION_PARTIAL = {
  'macro-posture.json': { market: 'us', grace: 2 },
  'market-radar.json': { market: 'us', grace: 2 },
  'silver-physical.json': { market: 'cn', grace: 2 },
  'daily-analysis-latest.json': { market: 'cn', grace: 2 },
  'market-cycle-auto.json': { market: 'cn', grace: 2 },
  'cn.json': { market: 'cn', grace: 2 },
  'market-cycle-report.json': { grace: 7 },
}

const ALARM_STATUSES = new Set(['stale', 'error'])
const ISO_DATE = /(\d{4}-\d{2}-\d{2})/
const firstDate = text => (typeof text === 'string' ? text.match(ISO_DATE)?.[1] : undefined) ?? null
const maxDate = dates => dates.filter(Boolean).sort().at(-1) ?? null
const calendarOf = market => (market === 'adr' || market === 'ndx' ? 'us' : market)

// ---------------------------------------------------------------- judging

/** 计算单个观测日期的滞后与状态 */
export function judgeDate({ observed, market = 'cn', unit, max, now, expected, closeDate = false }) {
  const today = now.toISOString().slice(0, 10)
  if (!observed || !/^\d{4}-\d{2}-\d{2}$/.test(observed)) return { observed: observed ?? null, status: 'error', detail: '缺少有效观测日期' }
  if (unit === 'trading') {
    const exp = expected ?? latestReadySession(calendarOf(market), now)
    const localDay = marketDate(calendarOf(market), now)
    const problem = closeDate ? earlyCloseDateError(observed, exp, localDay, calendarOf(market))
      : observed > localDay ? `观测日 ${observed} 晚于市场当地今天，日期疑似错误` : null
    if (problem) return { observed, expected: exp, status: 'error', detail: problem }
    const lag = tradingDaysBetween(calendarOf(market), observed, exp)
    return { observed, expected: exp, lag, unit, max, status: lag > max ? 'stale' : 'ok' }
  }
  const lag = daysBetween(observed, expected ?? today)
  if (lag < -3) return { observed, expected: expected ?? today, status: 'error', detail: `观测日 ${observed} 在未来，日期疑似错误` }
  return { observed, expected: expected ?? today, lag: Math.max(0, lag), unit, max, status: lag > max ? 'stale' : 'ok' }
}

function item(base, judged, extra = {}) {
  return { ...base, ...judged, ...extra, detail: [judged.detail, extra.detail].filter(Boolean).join('；') || undefined }
}

/** 一组记录：最新日期决定「任务是否还在跑」，单条过期占比决定「是否批量失败」 */
export function judgeCollection({ base, entries, market, threshold, now, countMissing = true, note }) {
  const total = entries.length
  if (!total) return item(base, { status: 'error', detail: '文件里没有记录' })
  const newest = maxDate(entries.map(e => e.date))
  const head = judgeDate({ observed: newest, market, ...threshold, now })
  const staleKeys = []
  let missing = 0
  for (const e of entries) {
    if (!e.date) { if (countMissing) missing++; continue }
    const j = judgeDate({ observed: e.date, market, ...threshold, now, expected: head.expected })
    if (j.status !== 'ok') staleKeys.push(`${e.key}(${e.date})`)
  }
  const bad = staleKeys.length + missing
  const share = bad / total
  const parts = [`${total} 条`]
  if (staleKeys.length) parts.push(`${staleKeys.length} 条过期：${staleKeys.slice(0, 8).join('、')}${staleKeys.length > 8 ? ' 等' : ''}`)
  if (missing) parts.push(`${missing} 条缺日期`)
  if (note) parts.push(note)
  let status = head.status
  if (status === 'ok' && share > THRESHOLDS.staleShare) status = 'stale'
  else if (status === 'ok' && bad) status = 'warn'
  return item(base, { ...head, status }, { detail: parts.join('；'), total, staleCount: staleKeys.length, missing })
}

export function matchAllow(entry, it, today) {
  const idOk = entry.id.endsWith('*') ? it.id?.startsWith(entry.id.slice(0, -1)) : it.id === entry.id
  if (!idOk) return false
  if (entry.until && today > entry.until) return false
  if (entry.observedDate && it.observed !== entry.observedDate) return false
  return true
}

export function applyAllowlist(items, allowlist, now) {
  const today = now.toISOString().slice(0, 10)
  return items.map(it => {
    if (it.status !== 'stale') return it
    const hit = allowlist.find(a => matchAllow(a, it, today))
    return hit ? { ...it, status: 'known', ackReason: hit.reason, ackUntil: hit.until } : it
  })
}

// ---------------------------------------------------------------- data checks

const readJson = (root, rel) => JSON.parse(readFileSync(join(root, rel), 'utf8'))
/** 读文件并拆统一外壳（旧文件原样）：数组 / 映射载荷在 data 里 */
const readPayload = (root, rel) => datasetPayload(readJson(root, rel))

/** 包一层：读文件或解析失败时给出 error 条目，不让一处坏文件拖垮整份报告 */
function guarded(group, file, fn) {
  try { return fn() } catch (error) {
    return [{ id: `${group}.load`, group, label: `${file} 读取`, file, status: 'error', detail: error.message }]
  }
}

function checkCompanyQuotes(root, now) {
  return ['us', 'cn', 'hk', 'adr'].flatMap(m => guarded('quotes', `public/data/${m}.json`, () => {
    const file = `public/data/${m}.json`
    const rows = readPayload(root, file)
    const entries = rows.map(r => ({ key: r.code, date: firstDate((r.metrics ?? []).find(x => x[0] === '价格锚点')?.[1]) }))
    return [judgeCollection({ base: { id: `quotes.${m}`, group: '公司行情', label: `${m} 价格锚点`, file, market: m }, entries, market: m, threshold: THRESHOLDS.dailyQuote, now })]
  }))
}

function groupByPrefix(obj, pick) {
  const out = {}
  for (const [key, v] of Object.entries(obj)) (out[key.split(':')[0]] ??= []).push({ key, date: pick(v) })
  return out
}

function checkMarketSnapshot(root, now) {
  const file = 'src/data/companyMarketSnapshot.json'
  return guarded('snapshot', file, () => Object.entries(groupByPrefix(readJson(root, file), v => v?.date ?? null)).map(([m, entries]) =>
    judgeCollection({ base: { id: `snapshot.${m}`, group: '公司行情', label: `行情快照 ${m}`, file, market: m }, entries, market: m, threshold: THRESHOLDS.dailyQuote, now })))
}

function checkLynch(root, now) {
  const file = 'public/data/lynch.json'
  return guarded('lynch', file, () => Object.entries(groupByPrefix(readPayload(root, file), v => v?.peAsOf ?? null)).map(([m, entries]) =>
    judgeCollection({ base: { id: `lynch.${m}`, group: '林奇 PE', label: `peAsOf ${m}`, file, market: m }, entries, market: m, threshold: THRESHOLDS.dailyQuote, now })))
}

function checkValuations(root, now) {
  let files = []
  try { files = readdirSync(join(root, 'public/data/company-valuations')).filter(f => f.endsWith('.json')).sort() } catch (error) {
    return [{ id: 'valuations.load', group: '估值覆盖层', label: 'company-valuations 目录', status: 'error', detail: error.message }]
  }
  return files.flatMap(f => guarded('valuations', `public/data/company-valuations/${f}`, () => {
    const file = `public/data/company-valuations/${f}`
    const m = f.replace(/\.json$/, '')
    const body = readJson(root, file)
    const entries = (body.records ?? []).map(r => ({ key: r.key ?? r.code, date: r.price?.date ?? null }))
    // asOf 只是生成标签，判断用记录内 price.date；二者不一致时提示（记录内 comparison 可能未按新价重算）
    const newest = maxDate(entries.map(e => e.date))
    const note = body.asOf && newest && body.asOf !== newest ? `文件 asOf ${body.asOf} ≠ 记录最新价格日 ${newest}` : undefined
    return [judgeCollection({ base: { id: `valuations.${m}`, group: '估值覆盖层', label: `${m} 记录价格日`, file, market: m }, entries, market: m, threshold: THRESHOLDS.dailyQuote, now, countMissing: false, note })]
  }))
}

function checkDailyAnalysis(root, now) {
  const file = 'public/data/daily-analysis.json'
  return guarded('dailyAnalysis', file, () => {
    const snaps = readJson(root, file).snapshots ?? []
    const dates = new Set(snaps.map(s => s.dataDate))
    const latest = maxDate([...dates])
    const base = { id: 'dailyAnalysis.latest', group: '每日分析', label: '最新收盘快照 vs 最近 A 股交易日', file, market: 'cn' }
    const judged = judgeDate({ observed: latest, market: 'cn', ...THRESHOLDS.dailyAnalysis, now })
    const out = [item(base, judged)]
    const latestSnap = snaps.find(s => s.dataDate === latest)
    if (latestSnap && latestSnap.session !== 'closed') out[0] = { ...out[0], status: out[0].status === 'ok' ? 'warn' : out[0].status, detail: `最新快照 session=${latestSnap.session}` }
    if (judged.expected) {
      const window = recentTradingDays('cn', judged.expected, THRESHOLDS.dailyAnalysisWindow)
      const gaps = window.filter(d => !dates.has(d) && d < judged.expected)
      out.push({
        id: 'dailyAnalysis.gaps', group: '每日分析', label: `近 ${THRESHOLDS.dailyAnalysisWindow} 个交易日缺档`, file, market: 'cn',
        observed: latest, expected: judged.expected, status: gaps.length ? 'stale' : 'ok',
        detail: gaps.length ? `缺 ${gaps.join('、')}（回补脚本未补上）` : undefined,
      })
    }
    return out
  })
}

const MACRO_LABEL = { us: '美国', cn: '中国', hk: '香港' }

async function checkMacro(root, now) {
  let quality
  try { quality = await import(new URL('../src/features/macro/quality.ts', import.meta.url).href) } catch (error) {
    return [{ id: 'macro.load', group: '宏观', label: 'quality.ts 导入', status: 'error', detail: error.message }]
  }
  const load = name => { try { return { data: readJson(root, `public/data/macro-${name}.json`) } } catch (error) { return { error } } }
  const us = load('us'); const cn = load('cn'); const hk = load('hk')
  const out = []
  for (const [name, f] of [['us', us], ['cn', cn], ['hk', hk]]) {
    if (f.error) out.push({ id: `macro.${name}.load`, group: '宏观', label: `macro-${name}.json 读取`, file: `public/data/macro-${name}.json`, status: 'error', detail: f.error.message })
  }
  const results = {}
  if (us.data) {
    const report = quality.checkQuality(us.data, cn.data ?? null, now)
    results.us = report.us
    if (cn.data) results.cn = report.cn
  }
  if (hk.data) results.hk = quality.checkHkQuality(hk.data, now)
  const status = { ok: 'ok', stale: 'stale', invalid: 'error', missing: 'error' }
  for (const [name, set] of Object.entries(results)) {
    const series = (name === 'us' ? us : name === 'cn' ? cn : hk).data.series ?? {}
    for (const r of Object.values(set)) {
      out.push({
        id: `macro.${name}.${r.key}`, group: '宏观', label: `${MACRO_LABEL[name]} ${r.key}`, file: `public/data/macro-${name}.json`,
        observed: series[r.key]?.latest?.date ?? null, unit: 'days', status: status[r.quality], detail: r.reason || undefined,
        lag: series[r.key]?.latest?.date ? daysBetween(series[r.key].latest.date, now.toISOString().slice(0, 10)) : undefined,
      })
    }
  }
  return out
}

const CYCLE_MARKET = { csi300: 'cn', hsi: 'hk', hstech: 'hk', spx: 'us', ndx: 'us' }
const cycleMarketOf = (market, metricId) => CYCLE_MARKET[market] ?? (metricId === 'hkd' ? 'hk' : 'cn')

function checkMarketCycle(root, now) {
  const out = []
  out.push(...guarded('cycle', 'public/data/market-cycle.json', () => {
    const file = 'public/data/market-cycle.json'
    return Object.entries(readJson(root, file).markets ?? {}).map(([k, v]) => {
      const m = cycleMarketOf(k)
      return item({ id: `cycle.price.${k}`, group: '市场周期', label: `${k} 周线最新收盘`, file, market: m },
        judgeDate({ observed: v.week?.at(-1)?.date ?? null, market: m, ...THRESHOLDS.dailyQuote, now }))
    })
  }))
  out.push(...guarded('cycle', 'public/data/market-cycle-auto.json', () => {
    const file = 'public/data/market-cycle-auto.json'
    const latest = new Map()
    for (const f of readJson(root, file).facts ?? []) {
      if (f.kind && f.kind !== 'observed') continue
      const key = `${f.market}.${f.metricId}`
      const prev = latest.get(key)
      if (!prev || f.observationDate > prev.observationDate) latest.set(key, f)
    }
    const byFreq = { daily: THRESHOLDS.cycleDaily, weekly: THRESHOLDS.weekly, monthly: THRESHOLDS.monthly }
    return [...latest.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, f]) => {
      const m = cycleMarketOf(f.market, f.metricId)
      return item({ id: `cycle.fact.${key}`, group: '市场周期', label: `${key}（${f.frequency}）`, file, market: m },
        judgeDate({ observed: f.observationDate, market: m, ...(f.metricId === 'hkd' ? THRESHOLDS.fredWeeklyRelease : byFreq[f.frequency] ?? THRESHOLDS.weekly), now }))
    })
  }))
  out.push(...guarded('cycle', 'public/data/market-cycle-breadth.json', () => {
    const file = 'public/data/market-cycle-breadth.json'
    return Object.entries(readJson(root, file).markets ?? {}).map(([k, v]) =>
      item({ id: `cycle.breadth.${k}`, group: '市场周期', label: `${k} MA200 宽度`, file, market: cycleMarketOf(k) },
        judgeDate({ observed: v.observationDate ?? null, ...THRESHOLDS.breadth, now })))
  }))
  out.push(...guarded('cycle', 'public/data/market-cycle-hk-pe-history.json', () => {
    const file = 'public/data/market-cycle-hk-pe-history.json'
    const rows = readJson(root, file).rows ?? []
    // The archive is a frozen, audited 60-month seed (no collector rewrites it). New official months (XLSX / Monthly
    // Roundup) accumulate as monthly facts in market-cycle-auto.json and are merged with the seed by
    // officialMonthlyPePercentile, so the series' newest month is the later of the seed and those live facts.
    let live = []
    try {
      live = (readJson(root, 'public/data/market-cycle-auto.json').facts ?? [])
        .filter(f => ['hsi', 'hstech'].includes(f.market) && f.metricId === 'pe_official_5y_percentile' && f.kind === 'observed')
        .map(f => f.observationDate)
    } catch { /* auto snapshot has its own check */ }
    const archived = maxDate(rows.map(r => r.date)), observed = maxDate([archived, ...live])
    const judged = judgeDate({ observed, ...THRESHOLDS.monthly, now })
    return [item({ id: 'cycle.hkPeHistory', group: '市场周期', label: '恒生官方月末 PE', file, market: 'hk' },
      observed !== archived ? { ...judged, detail: [judged.detail, `归档种子止于 ${archived}，其后月份取 market-cycle-auto.json 官方月末 PE 分位`].filter(Boolean).join('；') } : judged)]
  }))
  out.push(...guarded('cycle', 'public/data/market-cycle-report.json', () => {
    const file = 'public/data/market-cycle-report.json'
    const body = readJson(root, file)
    const issues = body.issues ?? []
    return [item({ id: 'cycle.report', group: '市场周期', label: '周期周报 weekEnding', file },
      judgeDate({ observed: maxDate((body.records ?? []).map(r => r.weekEnding)), ...THRESHOLDS.cycleReport, now }),
      { detail: issues.length ? `报告自带 ${issues.length} 条问题，如：${issues.slice(0, 3).join(' / ')}` : undefined })]
  }))
  return out
}

const INDEX_MARKET = { '美股': 'us', '港股': 'hk', 'A 股': 'cn', 'A股': 'cn' }

function checkIndexHistory(root, now) {
  const file = 'public/data/index-history.json'
  return guarded('index', file, () => {
    const body = readJson(root, file)
    const out = Object.entries(body.indexes ?? {}).flatMap(([k, v]) => {
      const m = INDEX_MARKET[v.group] ?? 'us'
      const rows = [item({ id: `index.${k}.price`, group: '指数', label: `${k} 最新价`, file, market: m },
        judgeDate({ observed: v.latest?.date ?? null, market: m, ...THRESHOLDS.dailyQuote, now }))]
      // 空 fpe 序列多为本来没有免费源，不算过期；有序列才检查
      if (Array.isArray(v.fpe) && v.fpe.length) {
        rows.push(item({ id: `index.${k}.fpe`, group: '指数', label: `${k} Forward PE（月）`, file, market: m },
          judgeDate({ observed: maxDate(v.fpe.map(r => r[0])), ...THRESHOLDS.fpe, now })))
      }
      return rows
    })
    // keepRewrittenRefOwn / 取数失败等写入 body.warnings 后立刻 warn，不等 asOf 过期
    if (Array.isArray(body.warnings) && body.warnings.length) {
      const preview = body.warnings.slice(0, 5).join('；')
      const more = body.warnings.length > 5 ? ` 等 ${body.warnings.length} 条` : ''
      out.push(item({ id: 'index.warnings', group: '指数', label: 'index-history 取数告警', file },
        { status: 'warn', detail: `${preview}${more}` }))
    }
    return out
  })
}

function checkSpreads(root, now) {
  return [
    ...guarded('spread', 'public/data/equity-bond-spread.json', () => {
      const file = 'public/data/equity-bond-spread.json'
      const rows = readJson(root, file).rows ?? []
      return [item({ id: 'spread.cn', group: '股债利差', label: 'A 股股债利差最新行', file, market: 'cn' },
        judgeDate({ observed: rows.at(-1)?.[0] ?? null, market: 'cn', ...THRESHOLDS.dailyQuote, now }))]
    }),
    ...guarded('spread', 'public/data/us-equity-bond-spread.json', () => {
      const file = 'public/data/us-equity-bond-spread.json'
      const body = readJson(root, file)
      return [
        item({ id: 'spread.us.forwardPe', group: '股债利差', label: '美股利差 Forward PE 周度行', file, market: 'us' },
          judgeDate({ observed: body.rows?.at(-1)?.[0] ?? null, ...THRESHOLDS.weekly, now })),
        item({ id: 'spread.us.yield', group: '股债利差', label: '美债 10Y（DGS10）', file, market: 'us' },
          judgeDate({ observed: body.latestYield?.date ?? null, market: 'us', ...THRESHOLDS.dailyQuote, now })),
        item({ id: 'spread.us.real', group: '股债利差', label: 'TIPS 10Y（DFII10）', file, market: 'us' },
          judgeDate({ observed: body.latestReal?.date ?? null, market: 'us', ...THRESHOLDS.dailyQuote, now })),
      ]
    }),
  ]
}

function checkEtfTechnical(root, now) {
  const file = 'public/data/etf-technical-latest.json'
  return guarded('etf', file, () => {
    const body = readJson(root, file)
    const entries = (body.records ?? []).map(r => ({ key: r.code, date: r.asOf ?? r.day?.asOf ?? null }))
    const errors = body.errors ?? []
    const res = judgeCollection({
      base: { id: 'etf.technical', group: 'ETF 技术面', label: 'ETF/债基日线 asOf', file, market: 'cn' }, entries, market: 'cn', threshold: THRESHOLDS.dailyQuote, now,
      note: errors.length ? `采集错误 ${errors.length} 条` : undefined,
    })
    return [errors.length && res.status === 'ok' ? { ...res, status: 'warn' } : res]
  })
}

/** 按「报告期 → 法定披露截止日」推算截至 today 应已可得的最新报告期 */
export function expectedReportPeriod(today, schedule, slackDays = THRESHOLDS.disclosureSlackDays) {
  const year = Number(today.slice(0, 4))
  let best = null
  for (let y = year - 2; y <= year; y++) {
    for (const { period, deadline, nextYear } of schedule) {
      const p = `${y}-${period}`
      const due = addDays(`${y + (nextYear ? 1 : 0)}-${deadline}`, slackDays)
      if (due <= today && (!best || p > best)) best = p
    }
  }
  return best
}
// 上市公司：一季报 4/30、半年报 8/31、三季报 10/31、年报次年 4/30
const STOCK_SCHEDULE = [
  { period: '03-31', deadline: '04-30' }, { period: '06-30', deadline: '08-31' },
  { period: '09-30', deadline: '10-31' }, { period: '12-31', deadline: '04-30', nextYear: true },
]
// 基金持有人结构只在半年报（8/31）与年报（次年 3/31）披露
const FUND_SCHEDULE = [{ period: '06-30', deadline: '08-31' }, { period: '12-31', deadline: '03-31', nextYear: true }]

function periodItem(base, observed, schedule, now) {
  const expected = expectedReportPeriod(now.toISOString().slice(0, 10), schedule)
  if (!observed) return { ...base, observed: null, status: 'error', detail: '缺少报告期' }
  const stale = expected && observed < expected
  return { ...base, observed, expected, unit: 'period', status: stale ? 'stale' : 'ok', detail: stale ? `按披露截止日 + ${THRESHOLDS.disclosureSlackDays} 天，应已可得 ${expected}` : undefined }
}

function checkNationalTeam(root, now) {
  return [
    ...guarded('nationalTeam', 'public/data/national-team/meta.json', () => {
      const file = 'public/data/national-team/meta.json'
      return [periodItem({ id: 'nationalTeam.stocks', group: '国家队', label: '个股持仓报告期', file, market: 'cn' }, readJson(root, file).reportDate, STOCK_SCHEDULE, now)]
    }),
    ...guarded('nationalTeam', 'public/data/national-team/etf.json', () => {
      const file = 'public/data/national-team/etf.json'
      const meta = readJson(root, file).meta ?? {}
      return [
        periodItem({ id: 'nationalTeam.etfHolders', group: '国家队', label: 'ETF 实名持有人报告期', file, market: 'cn' }, meta.latestDate, FUND_SCHEDULE, now),
        item({ id: 'nationalTeam.etfPrice', group: '国家队', label: 'ETF 现价日', file, market: 'cn' },
          judgeDate({ observed: meta.priceAsOf ?? null, market: 'cn', ...THRESHOLDS.dailyQuote, now })),
      ]
    }),
  ]
}

function checkDcfPrefill(root, now) {
  const file = 'public/data/dcf-prefill.json'
  return guarded('dcf', file, () => {
    const body = readJson(root, file)
    const byMarket = {}
    for (const it of body.items ?? []) (byMarket[it.m] ??= []).push({ key: it.c, date: it.pxDate ?? null })
    const issues = body.issues ?? []
    const out = Object.entries(byMarket).map(([m, entries]) =>
      judgeCollection({ base: { id: `dcf.price.${m}`, group: 'DCF 预填', label: `${m} 现价日 pxDate`, file, market: m }, entries, market: m, threshold: THRESHOLDS.dailyQuote, now }))
    for (const [m, rf] of Object.entries(body.riskFree ?? {})) {
      out.push(item({ id: `dcf.riskFree.${m}`, group: 'DCF 预填', label: `${rf.label ?? m} 无风险利率`, file, market: m },
        judgeDate({ observed: rf.date ?? null, market: m, ...THRESHOLDS.dailyQuote, now }),
        { detail: issues.length ? `预填自带问题：${issues.slice(0, 2).join(' / ')}` : undefined }))
    }
    return out
  })
}

/**
 * 研究方法复盘（weekly）：信号台账最新一期、评级复盘 asOf（应等于台账最新一期）、趋势规则回测的最后完整周。
 * 三者都按周度 10 个自然日判断；复盘落后于台账时提示（每周工作流没跑或失败）。
 */
function checkMethodReviews(root, now) {
  let ledgerLatest = null, ledgerDates = []
  const out = guarded('review', 'public/data/signal-ledger-*.json', () => {
    const files = readdirSync(join(root, 'public/data')).filter(f => /^signal-ledger-\d{4}\.json$/.test(f)).sort()
    if (!files.length) throw new Error('没有 signal-ledger-YYYY.json')
    ledgerDates = files.flatMap(f => Object.keys(readJson(root, `public/data/${f}`).snapshots ?? {}))
    ledgerLatest = maxDate(ledgerDates)
    return [item({ id: 'review.signalLedger', group: '方法复盘', label: '信号台账最新一期', file: `public/data/${files.at(-1)}` },
      judgeDate({ observed: ledgerLatest, ...THRESHOLDS.weekly, now }))]
  })
  out.push(...guarded('review', 'public/data/rating-review.json', () => {
    const file = 'public/data/rating-review.json'
    const body = readJson(root, file)
    const judged = judgeDate({ observed: body.asOf ?? null, ...THRESHOLDS.weekly, now })
    // rating-review.yml runs Sat 09:30 UTC with a Sunday backstop, and the ledger's current-week period keeps moving
    // (company-refresh rewrites it each weekday). Only ledger periods before the last review weekend that has fully
    // passed (Sunday 23:00 UTC) are due; a mid-week snapshot newer than the review is the normal state.
    const lastSunday = addDays(now.toISOString().slice(0, 10), -now.getUTCDay() - (now.getUTCDay() === 0 && now.getUTCHours() < 23 ? 7 : 0))
    const due = maxDate(ledgerDates.filter(d => d < lastSunday))
    const behind = judged.status === 'ok' && due && body.asOf < due
    return [item({ id: 'review.rating', group: '方法复盘', label: '评级复盘 asOf', file }, behind ? { ...judged, status: 'warn' } : judged,
      { detail: behind ? `复盘 ${body.asOf} 落后于上个复盘周末前的台账一期 ${due}（每周复盘工作流未跑？）` : undefined })]
  }))
  out.push(...guarded('review', 'public/data/market-cycle-backtest.json', () => {
    const file = 'public/data/market-cycle-backtest.json'
    return [item({ id: 'review.cycleBacktest', group: '方法复盘', label: '趋势规则回测最后完整周', file },
      judgeDate({ observed: readJson(root, file).asOf ?? null, ...THRESHOLDS.weekly, now }))]
  }))
  return out
}

/**
 * 财报前瞻（daily）：earnings-calendar.json 各源 sources[id].fetchedAt 的日期，3 个自然日内算新鲜。
 * 某源失败时生成器沿用上次的 fetchedAt，所以连续失败会在这里变成过期；A 股淡季预约表为空不影响 fetchedAt。
 */
export const EARNINGS_SOURCES = [['yahoo', 'Yahoo Finance'], ['hkex', '港交所董事会会议通告'], ['cnAppoint', '东方财富预约披露']]
function checkEarningsCalendar(root, now) {
  const file = 'public/data/earnings-calendar.json'
  return guarded('earnings', file, () => {
    const body = readJson(root, file)
    return EARNINGS_SOURCES.map(([id, label]) => {
      const src = body.sources?.[id]
      const judged = judgeDate({ observed: typeof src?.fetchedAt === 'string' ? src.fetchedAt.slice(0, 10) : null, ...THRESHOLDS.earningsSource, now })
      return item({ id: `earnings.${id}`, group: '财报日历', label: `${label} fetchedAt`, file }, judged,
        { detail: src?.ok === false && src.error ? `最近一次抓取失败：${String(src.error).slice(0, 120)}` : undefined })
    })
  })
}

/** 组合价格数据：索引的真实最新行情日期，5 个自然日内算新鲜。 */
/** A 股实验页：今天几星估值表、ETF 资金净流入（2026-11-18 至 11-27 曾停更 8 个交易日未被发现） */
function checkCnLabPages(root, now) {
  const jixing = 'public/data/jixing-table.json'
  const flow = 'public/data/etf-flow.json'
  return [
    ...guarded('jixing', jixing, () => [item({ id: 'jixing.table', group: 'A 股实验页', label: '今天几星 · A 股估值表 asOf', file: jixing, market: 'cn' },
      judgeDate({ observed: readJson(root, jixing).asOf ?? null, market: 'cn', ...THRESHOLDS.dailyQuote, now }))]),
    ...guarded('etfFlow', flow, () => [item({ id: 'etfFlow.series', group: 'A 股实验页', label: 'ETF 资金净流入最新交易日', file: flow, market: 'cn' },
      judgeDate({ observed: readJson(root, flow).series?.at(-1)?.date ?? null, market: 'cn', ...THRESHOLDS.dailyQuote, now }))]),
  ]
}

/** 美股数据页收盘后扫描（成交量激增 / 期权成交异常）：asOf 是扫描所用的美股交易日，按美股交易日计滞后 */
export const US_SCAN_FILES = [
  ['usScan.volumeSurge', 'public/data/us-volume-surge.json', '美股成交量激增 / 急速涨跌 asOf'],
  ['usScan.optionsActivity', 'public/data/us-options-activity.json', '美股期权成交异常 asOf'],
]
function checkUsScans(root, now) {
  return US_SCAN_FILES.flatMap(([id, file, label]) => guarded('usScan', file, () => [item({ id, group: '美股数据页', label, file, market: 'us' },
    judgeDate({ observed: readJson(root, file).asOf ?? null, market: 'us', ...THRESHOLDS.dailyQuote, now }))]))
}

/**
 * 美股数据中心每日快照（us-data-center-daily.yml）：内部交易看最新申报日，评级变动看最新评级日，热门股看报价所属纽约交易日，
 * Cboe 看跌看涨比长历史看最后一行的交易日，科技 ETF 对比看价格截至日。
 * 都按美股交易日 3 天阈值；文件里某一部分 / 来源这次没取到（ok:false，沿用旧数据）时降为提示。
 */
export const US_DATA_CENTER_FILES = [
  { id: 'usdc.insider', file: 'public/data/us-insider-trades.json', label: '美股内部交易 最新申报日', parts: body => body.sections },
  { id: 'usdc.ratings', file: 'public/data/us-analyst-ratings.json', label: '美股分析师评级变动 最新评级日', parts: () => null },
  { id: 'usdc.trending', file: 'public/data/us-trending.json', label: '美股热门股 报价交易日', parts: body => body.sources },
  { id: 'usdc.putcall', file: 'public/data/cboe-putcall-daily.json', label: 'Cboe 看跌看涨比 最新交易日', parts: () => null },
  // 科技 ETF 对比：价格截至日按美股交易日；持仓有基金沿用旧文件时降为提示
  { id: 'usdc.techEtf', file: 'public/data/tech-etf-compare.json', label: '科技 ETF 对比 价格截至', parts: body => Object.fromEntries((body.holdingFailures ?? []).map(s => [`${s} 持仓`, { ok: false }])) },
]
function checkUsDataCenter(root, now) {
  return US_DATA_CENTER_FILES.flatMap(({ id, file, label, parts }) => guarded('usdc', file, () => {
    const body = readJson(root, file)
    const judged = judgeDate({ observed: body.asOf ?? null, market: 'us', ...THRESHOLDS.dailyQuote, now })
    const failed = Object.entries(parts(body) ?? {}).filter(([, part]) => part?.ok === false && !part.blocked).map(([key]) => key)
    const status = judged.status === 'ok' && failed.length ? 'warn' : judged.status
    return [item({ id, group: '美股数据中心', label, file, market: 'us' }, { ...judged, status },
      { detail: failed.length ? `本次未取到：${failed.join('、')}（沿用上次数据）` : undefined })]
  }))
}

function checkPortfolioPrices(root, now) {
  const file = 'public/data/portfolio-prices/index.json'
  return guarded('portfolioPrices', file, () => {
    const body = readJson(root, file)
    return [item({ id: 'portfolioPrices.index', group: '组合回测', label: '组合价格最新行情', file },
      judgeDate({ observed: body.items?.map(x => x.asOf).filter(Boolean).sort().at(-1) ?? null, ...THRESHOLDS.portfolioPrices, now }))]
  })
}

function checkFinanceNews(root, now) {
  const file = 'public/data/finance-news/week.json'
  return guarded('financeNews', file, () => {
    const dates = (readPayload(root, file).items ?? []).map(row => Date.parse(row?.publishedAt)).filter(Number.isFinite)
    const newest = dates.length ? beijingDay(Math.max(...dates)) : null
    const base = { id: 'financeNews.latest', group: '市场观察', label: '财经热点 · 最新一条发布日期', file }
    return [item(base, judgeDate({ observed: newest, ...THRESHOLDS.financeNews, now, expected: beijingDay(now) }))]
  })
}

/** 宏观数据日历：看抓取日（北京时间）。窗口含未来五周，条目日期不能代表新鲜度；随财经热点每天跑两次，2 个自然日没抓到算过期。 */
function checkMacroCalendar(root, now) {
  const file = 'public/data/macro-calendar.json'
  return guarded('macroCalendar', file, () => {
    const fetchedAt = readPayload(root, file).fetchedAt
    const observed = typeof fetchedAt === 'string' && Number.isFinite(Date.parse(fetchedAt)) ? beijingDay(fetchedAt) : null
    const base = { id: 'macroCalendar.fetched', group: '新闻与事件', label: '宏观数据日历 · 最近抓取日期', file }
    return [item(base, judgeDate({ observed, ...THRESHOLDS.macroCalendar, now, expected: beijingDay(now) }))]
  })
}

/**
 * 美股数据中心的静态文件：
 * - 美股新闻（us-market-news.json）：最新一条新闻的发布日期，工作流每天跑约 4 次，2 个自然日没有新新闻即过期；
 * - 存储芯片现货价（memory-prices.json）：DRAM 颗粒表的源站报价日（台湾交易日更新，春节等长假可能超 7 天，届时加白名单）；
 *   内存条 / NAND 晶圆等周表取各表最新报价日，源站约每 1–2 周更新，21 天未更新算过期。
 */
function checkUsFeeds(root, now) {
  const news = 'public/data/us-market-news.json'
  const memory = 'public/data/memory-prices.json'
  const group = '美股数据中心'
  return [
    ...guarded('usNews', news, () => {
      const newest = (readJson(root, news).items ?? []).map(x => firstDate(x?.time)).filter(Boolean).sort().at(-1) ?? null
      return [item({ id: 'usNews.latest', group, label: '美股新闻 · 最新一条发布日期', file: news, market: 'us' }, judgeDate({ observed: newest, ...THRESHOLDS.usNews, now }))]
    }),
    ...guarded('memoryPrices', memory, () => {
      const groups = readJson(root, memory).groups ?? []
      const dram = groups.find(g => g?.id === 'dram')?.date ?? null
      const weekly = maxDate(groups.filter(g => g?.id !== 'dram').map(g => firstDate(g?.date)))
      return [
        item({ id: 'memoryPrices.dram', group, label: '存储芯片 · DRAM 颗粒现货报价日', file: memory }, judgeDate({ observed: dram, ...THRESHOLDS.memoryDaily, now })),
        item({ id: 'memoryPrices.weekly', group, label: '存储芯片 · 内存条 / NAND 周表最新报价日', file: memory }, judgeDate({ observed: weekly, ...THRESHOLDS.memoryWeekly, now })),
      ]
    }),
  ]
}

/**
 * 美股数据中心 FINRA 两页：
 * - 做空比例（finra-short-volume.json）：asOf 是 Reg SHO 日文件的交易日，按美股交易日 dailyQuote 阈值；
 * - 暗池周度（finra-ats-weekly.json）：latestWeek 是最新一周的周一，按自然日 finraAtsWeekly 阈值（源本身晚 2–4 周）。
 */
export const FINRA_FILES = { shortVolume: 'public/data/finra-short-volume.json', ats: 'public/data/finra-ats-weekly.json' }
function checkFinra(root, now) {
  const group = '美股数据中心'
  return [
    ...guarded('finra', FINRA_FILES.shortVolume, () => [item({ id: 'finra.shortVolume', group, label: 'FINRA 做空比例 交易日', file: FINRA_FILES.shortVolume, market: 'us' },
      judgeDate({ observed: readJson(root, FINRA_FILES.shortVolume).asOf ?? null, market: 'us', ...THRESHOLDS.dailyQuote, now }))]),
    ...guarded('finra', FINRA_FILES.ats, () => [item({ id: 'finra.atsWeekly', group, label: 'FINRA 暗池周度 最新一周（周一）', file: FINRA_FILES.ats, market: 'us' },
      judgeDate({ observed: readJson(root, FINRA_FILES.ats).latestWeek ?? null, ...THRESHOLDS.finraAtsWeekly, now }))]),
  ]
}

/**
 * 影子记录（防守倾斜、板块轮动、风格轮动、VT3、牛市后期、A 股 ETF 择时）：读各文件里的观测日期与冻结月，
 * 规则直接复用策略监控面板（src/features/strategy-lab/monitor/shadowChecks.ts），面板与巡检同一口径。
 * 面板的「滞后」「中断」在这里都算过期（告警）；「未开始」算正常。A 股 ETF 另查：最新快照缺行情 → 过期；
 * 近 10 个交易日里没有快照或快照不完整的日子 → 提示（已冻结的旧快照不回改，只提示不告警）。
 */
export const SHADOW_STATUS = { ok: 'ok', pending: 'ok', none: 'ok', lagging: 'stale', broken: 'stale' }
export async function checkShadowRecords(root, now) {
  let mod
  try { mod = await import(new URL('../src/features/strategy-lab/monitor/shadowChecks.ts', import.meta.url).href) } catch (error) {
    return [{ id: 'shadow.load', group: '影子记录', label: 'shadowChecks.ts 导入', status: 'error', detail: error.message }]
  }
  const out = []
  for (const key of Object.keys(mod.SHADOW_FILES)) {
    const file = `public/${mod.SHADOW_FILES[key]}`
    out.push(...guarded('shadow', file, () => {
      const data = readJson(root, file)
      const market = key === 'etf' ? 'cn' : 'us'
      const items = mod.shadowChecks(key, data, now).map((c, i) => ({
        id: `shadow.${key}.${i}`, group: '影子记录', label: `${mod.SHADOW_NAMES[key]} · ${c.label}`, file, market,
        observed: c.observed ?? null, lag: c.lag ?? undefined, unit: /交易日/.test(c.detail) ? 'trading' : 'days',
        // 读不到有效日期 → 错误；滞后 / 中断（含最新快照不完整）→ 过期
        status: c.status === 'broken' && !c.observed ? 'error' : SHADOW_STATUS[c.status] ?? 'error',
        detail: c.detail,
      }))
      if (key === 'etf') {
        const comp = mod.etfSnapshotCompleteness(data)
        const expected = latestReadySession('cn', now)
        const window = recentTradingDays('cn', expected, THRESHOLDS.dailyAnalysisWindow)
        const have = new Set(comp.dates)
        const gaps = window.filter(d => !have.has(d) && d < expected && d >= (comp.dates[0] ?? d)).sort()
        const partial = comp.incomplete.filter(d => window.includes(d)).sort()
        const parts = []
        if (gaps.length) parts.push(`缺快照 ${gaps.join('、')}`)
        if (partial.length) parts.push(`快照不完整 ${partial.join('、')}`)
        items.push({
          id: 'shadow.etf.recent', group: '影子记录', label: `${mod.SHADOW_NAMES.etf} · 近 ${THRESHOLDS.dailyAnalysisWindow} 个交易日`, file, market: 'cn',
          observed: comp.latestAsOf, expected, status: parts.length ? 'warn' : 'ok',
          detail: parts.length ? `${parts.join('；')}（已冻结的快照不回改，复核时按完整快照复算）` : undefined,
        })
      }
      return items
    }))
  }
  return out
}

// ---------------------------------------------------------------- 统一外壳（按外壳自动发现）

/** public/data 下全部 .json（相对仓库根的路径，含子目录） */
function listDataFiles(root, dir = 'public/data') {
  const out = []
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${entry.name}`
    if (entry.isDirectory()) out.push(...listDataFiles(root, rel))
    else if (entry.name.endsWith('.json')) out.push(rel)
  }
  return out.sort()
}

// 回看发布版本，遇到 complete 就结束本轮。观测日可在 partial 期间持续推进，
// 同一日重跑也可恢复完整；只看今天的 asOf、最后一次成功运行或每天最后一版都会误判。
function* publishedVersions(root, file, gh) {
  const git = (...args) => execFileSync('git', args, {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024,
  }).trim()
  if (git('rev-parse', '--is-shallow-repository') === 'true') {
    // data-freshness.yml 默认只检出一个提交。按已检出的 SHA 只读回查同一条历史。
    if (!gh) throw new Error('浅检出且已跳过 GitHub')
    const head = git('rev-parse', 'HEAD')
    for (let page = 1; ; page++) {
      const commits = JSON.parse(gh(['api', `repos/{owner}/{repo}/commits?sha=${head}&path=${file}&per_page=30&page=${page}`]))
      for (const { sha, commit } of commits) {
        const contents = gh(['api', '-H', 'Accept: application/vnd.github.raw+json', `repos/{owner}/{repo}/contents/${file}?ref=${sha}`])
        yield { at: commit.committer.date, status: JSON.parse(contents).status }
      }
      if (commits.length < 30) return
    }
  }
  const log = git('log', '--first-parent', '--format=%H %cI', '--', file)
  for (const line of log.split('\n').filter(Boolean)) {
    const [sha, at] = line.split(' ')
    yield { at, status: JSON.parse(git('show', `${sha}:${file}`)).status }
  }
}

function partialStreak(root, file, { market, grace }, now, gh) {
  const unit = market ? '个交易日' : '个自然日'
  const end = market ? latestReadySession(market, now) : now.toISOString().slice(0, 10)
  let days = 0
  try {
    for (const version of publishedVersions(root, file, gh)) {
      if (version.status !== 'partial') break
      const date = localParts(new Date(version.at), market ? MARKETS[market].tz : 'UTC').date
      days = market ? tradingDaysBetween(market, addDays(date, -1), end) : Math.max(0, daysBetween(date, end) + 1)
      if (days > grace) return { overdue: true, detail: `已证实连续 partial 至少 ${days} ${unit}（宽限 ${grace}）` }
    }
    return { overdue: false, detail: `连续 partial 已计 ${days} ${unit}（宽限 ${grace}）` }
  } catch {
    return { overdue: false, detail: `历史版本不可用，无法确认连续 partial 是否超过 ${grace} ${unit}` }
  }
}

function partialReasons(body, rel) {
  const reasons = []
  for (const key of ['failedSources', 'issues']) {
    const values = body[key]
    if (Array.isArray(values) && values.length) reasons.push(`${key}：${values.map(v => typeof v === 'string' ? v : JSON.stringify(v)).join('、')}`)
  }
  if (rel === 'daily-analysis-latest.json') {
    const latest = body.snapshots?.find(s => s.dataDate === body.asOf)
    for (const source of latest?.sources ?? []) {
      if (source.status !== 'ready') reasons.push(`${source.id} (${source.status}) ${source.note ?? ''}`)
    }
  }
  return reasons
}

/**
 * 按统一外壳（docs/TODO-投资工具优化.md 3.2）自动覆盖：public/data 下凡是带外壳的文件，
 * 都按外壳自己声明的 asOf / calendar / expectedLagDays 判断是否过期，不用在这里逐个登记。
 * - 外壳字段不合规：error；status=partial：提示；决策文件连续超过宽限则告警；
 * - 已在 scripts/lib/dataset-specs.mjs 登记、却没有外壳的文件：error（生产脚本写丢了外壳）；
 * - 另出一条覆盖率提示：多少文件已带外壳、多少还是旧格式（逐步迁移）。
 * asOf 是外壳声明的数据日（生产脚本从载荷里的真实观测日期推算），不是生成时间。
 */
export function checkEnvelopes(root, now, gh = defaultGh) {
  let files
  try { files = listDataFiles(root) } catch (error) {
    return [{ id: 'envelope.load', group: '统一外壳', label: 'public/data 目录', status: 'error', detail: error.message }]
  }
  const out = []
  const legacy = []
  for (const file of files) {
    const rel = file.replace(/^public\/data\//, '')
    const base = { id: `envelope.${rel.replace(/\.json$/, '')}`, group: '统一外壳', label: rel, file }
    let body
    try { body = readJson(root, file) } catch (error) {
      out.push({ ...base, status: 'error', detail: `读取失败：${error.message}` })
      continue
    }
    if (!isDatasetEnvelope(body)) {
      if (specFor(file)) out.push({ ...base, status: 'error', detail: '已登记统一外壳（dataset-specs.mjs），文件却没有外壳' })
      else legacy.push(rel)
      continue
    }
    const meta = pickMeta(body)
    const problems = metaProblems(meta)
    if (problems.length) { out.push({ ...base, status: 'error', detail: `外壳字段不合规：${problems.join('；')}` }); continue }
    if (meta.frequency === 'static') {
      // 冻结研究快照：不再更新，不判过期，只核对外壳合规
      out.push({ ...base, observed: meta.asOf, status: 'ok', detail: 'static（冻结快照，不判过期）' })
      continue
    }
    const unit = meta.calendar === 'days' ? 'days' : 'trading'
    // 往年的周台账只需更新到当年年底，最新一期仍由 review.signalLedger 跨文件检查。
    const ledgerYear = /^signal-ledger-(\d{4})\.json$/.exec(rel)?.[1]
    const expected = ledgerYear && ledgerYear < String(now.getUTCFullYear()) ? ledgerYear + '-12-31' : undefined
    const judged = judgeDate({ expected, observed: meta.asOf, market: unit === 'trading' ? meta.calendar : 'cn', unit, max: meta.expectedLagDays, now })
    if (rel === 'combined-strategy.json') {
      const tier = checkPublishedTier(body.current?.official, beijingToday(now))
      if (tier.stale && judged.status !== 'error') {
        out.push({ ...base, observed: body.current?.official?.tier ? body.current.official.month : null,
          expected: tier.expected, status: 'stale', detail: `${tier.expected} 月底的正式档位还没出来` })
        continue
      }
    }
    const partial = meta.status === 'partial'
    const policy = DECISION_PARTIAL[rel]
    const streak = partial && policy ? partialStreak(root, file, policy, now, gh) : null
    let status = judged.status
    if (partial && status === 'ok') status = streak?.overdue ? 'stale' : 'warn'
    out.push(item({ ...base, market: unit === 'trading' ? meta.calendar : undefined }, { ...judged, status },
      { detail: [meta.frequency, partial && 'status=partial', streak?.detail, ...(partial && policy ? partialReasons(body, rel) : [])].filter(Boolean).join('；') }))
  }
  const enveloped = out.length
  for (const rel of [...Object.keys(DECISION_PARTIAL), 'combined-strategy.json']) {
    const file = 'public/data/' + rel
    if (!files.includes(file)) out.push({ id: 'envelope.' + rel.slice(0, -5), group: '统一外壳', label: rel, file, status: 'error', detail: '缺少决策文件' })
  }
  out.push({
    id: 'envelope.coverage', group: '统一外壳', label: '外壳覆盖率', status: legacy.length ? 'warn' : 'ok',
    detail: `${enveloped} 个文件带外壳，${legacy.length} 个仍是旧格式${legacy.length ? `：${legacy.slice(0, 12).join('、')}${legacy.length > 12 ? ' 等' : ''}` : ''}`,
    total: files.length, enveloped, legacy: legacy.length,
  })
  return out
}

/**
 * 收盘后批量采集工作流的产物（清单与工作流末尾的 check-workflow-outputs.mjs 共用 scripts/lib/workflow-outputs.mjs）。
 * 已有专门检查的两份（jixing-table、etf-flow）跳过，免得同一文件两条告警；status: partial 算过期，已知降级只提示。
 */
const TAB_OUTPUTS_COVERED = new Set(['public/data/jixing-table.json', 'public/data/etf-flow.json'])
export function checkTabOutputs(root, now) {
  const out = []
  for (const [name, spec] of Object.entries(WORKFLOW_OUTPUTS)) {
    for (const entry of spec.files) {
      if (TAB_OUTPUTS_COVERED.has(entry.file)) continue
      const expected = expectedFor(entry, spec, now)
      const market = entry.market ?? spec.market
      const stem = entry.file.replace(/^.*\//, '').replace(/\.json$/, '')
      const id = `tabs.${name}.${stem}${entry.key ? `.${entry.key}` : ''}`
      out.push(...guarded(id, entry.file, () => {
        const json = readJson(root, entry.file)
        const base = { id, group: `页签产物 · ${spec.label}`, label: `${entry.label ?? stem} 观测日`, file: entry.file, market }
        const judged = judgeDate({ observed: entry.date(json) ?? null, market, unit: THRESHOLDS.cnTabs.unit, max: THRESHOLDS.cnTabs.max + (entry.lag ?? 0), now, expected, closeDate: true })
        if (json?.status === 'partial') return [item(base, { ...judged, status: 'stale' }, { detail: '文件标记 status: partial' })]
        const degraded = judged.status === 'ok' ? entry.degraded?.(json) : null
        return [item(base, degraded ? { ...judged, status: 'warn' } : judged, { detail: degraded || undefined })]
      }))
    }
  }
  return out
}

/** 12 月若下一年假期未录入 → warn（不进 alarm），避免跨年后把公休当交易日 */
/** L-118：计分雷达指标超过最长沿用期 → warn（不改计分；正常节奏下不应出现） */
export function radarScoredOverdueDetail(label, ageDays, limit) {
  return `计分指标「${label}」读数滞后 ${ageDays} 天，超过最长沿用期 ${limit} 天；按规则沿用最后一个读数（L-118：数据停更时沿用比不计分更接近真实读数）。`
}

export function checkRadarScoredStale(root, now) {
  const file = 'public/data/market-radar.json'
  if (!existsSync(join(root, file))) return []
  return guarded('radar', file, () => {
    const body = readJson(root, file)
    const today = now.toISOString().slice(0, 10)
    const out = []
    for (const row of body.indicators ?? []) {
      if (!row?.inScore || !row.observedOn) continue
      const def = DEFINITIONS[row.id]
      if (!def?.score) continue
      const limit = staleLimitOf(def)
      const age = daysBetween(row.observedOn, today)
      if (!(age > limit)) continue
      out.push(item(
        { id: `radar.scored.${row.id}`, group: '市场雷达', label: `计分·${row.label}`, file, market: 'us' },
        {
          status: 'warn',
          observed: row.observedOn,
          lag: age,
          max: limit,
          unit: 'days',
          detail: radarScoredOverdueDetail(row.label, age, limit),
        },
      ))
    }
    return out
  })
}

export function checkHolidayCoverage(now = new Date(), gaps = holidayCoverageGaps(now)) {
  const byMarket = new Map(gaps.map(g => [g.market, g]))
  return Object.keys(MARKETS).map(market => {
    const through = HOLIDAY_COVERAGE_THROUGH[market]
    const gap = byMarket.get(market)
    if (!gap) {
      return {
        id: `calendar.coverage.${market}`, group: '交易日历', label: `${market} 假期覆盖至 ${through ?? '无'}`,
        status: 'ok', detail: through == null ? '无休市日表（只排周末）' : `覆盖到 ${through} 年`,
      }
    }
    return {
      id: `calendar.coverage.${market}`, group: '交易日历', label: `${market} 假期覆盖至 ${through ?? '无'}`,
      status: 'warn',
      detail: `截至 ${gap.localDate}，假期表未含 ${gap.need} 年。请补休市日，否则工作日假期会被当成交易日`,
    }
  })
}

export async function runDataChecks(root, now, gh = defaultGh) {
  return [
    ...checkHolidayCoverage(now),
    ...checkCompanyQuotes(root, now),
    ...checkMarketSnapshot(root, now),
    ...checkLynch(root, now),
    ...checkValuations(root, now),
    ...checkDailyAnalysis(root, now),
    ...await checkMacro(root, now),
    ...checkRadarScoredStale(root, now),
    ...checkMarketCycle(root, now),
    ...checkIndexHistory(root, now),
    ...checkSpreads(root, now),
    ...checkEtfTechnical(root, now),
    ...checkNationalTeam(root, now),
    ...checkDcfPrefill(root, now),
    ...checkMethodReviews(root, now),
    ...checkEarningsCalendar(root, now),
    ...checkPortfolioPrices(root, now),
    ...checkCnLabPages(root, now),
    ...checkUsDataCenter(root, now),
    ...checkUsFeeds(root, now),
    ...checkFinanceNews(root, now),
    ...checkMacroCalendar(root, now),
    ...checkUsScans(root, now),
    ...checkFinra(root, now),
    ...checkTabOutputs(root, now),
    ...await checkShadowRecords(root, now),
    ...checkEnvelopes(root, now, gh),
  ]
}

// ---------------------------------------------------------------- workflows & cron

function parseField(field, lo, hi) {
  const out = new Set()
  for (const part of field.split(',')) {
    const [range, stepText] = part.split('/')
    const step = stepText ? Number(stepText) : 1
    const [a, end] = range === '*' ? [lo, hi] : range.split('-').map(Number)
    const b = end ?? (stepText ? hi : a)
    for (let v = a; v <= b; v += step) out.add(v)
  }
  return out
}

/** 解析 5 段 cron（GitHub 用 UTC）；日与周同时受限时按 POSIX 取「或」 */
export function parseCron(expr) {
  const f = expr.trim().split(/\s+/)
  if (f.length !== 5) throw new Error(`cron 段数不对：${expr}`)
  const dow = f[4] === '*' ? null : new Set([...parseField(f[4], 0, 7)].map(d => d % 7))
  return {
    minute: parseField(f[0], 0, 59), hour: parseField(f[1], 0, 23),
    dom: f[2] === '*' ? null : parseField(f[2], 1, 31), month: parseField(f[3], 1, 12), dow,
  }
}

function dayMatches(c, d) {
  if (!c.month.has(d.getUTCMonth() + 1)) return false
  const domOk = c.dom ? c.dom.has(d.getUTCDate()) : true
  const dowOk = c.dow ? c.dow.has(d.getUTCDay()) : true
  return c.dom && c.dow ? domOk || dowOk : domOk && dowOk
}

/** [from, to] 区间内所有排程触发时刻（升序，Date） */
export function firesBetween(crons, from, to) {
  const out = []
  const parsed = crons.map(parseCron)
  const start = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()))
  for (let d = start; d <= to; d = new Date(d.getTime() + 86_400_000)) {
    for (const c of parsed) {
      if (!dayMatches(c, d)) continue
      for (const h of c.hour) for (const m of c.minute) {
        const t = new Date(d.getTime() + (h * 60 + m) * 60_000)
        if (t >= from && t <= to) out.push(t)
      }
    }
  }
  return out.sort((a, b) => a - b).filter((t, i, arr) => i === 0 || t.getTime() !== arr[i - 1].getTime())
}

/**
 * 给每次定时运行配对触发时刻，算排程延迟（分钟）。GitHub 不返回是哪条 cron 触发的，
 * 这里按先进先出配对：早于运行 MAX_PAIR_HOURS 小时仍没对应运行的触发视为被 GitHub 丢弃，
 * 否则一次丢弃会让后面所有运行都错配到更早的触发。实测延迟 4–11 小时，超过 12 小时的延迟会被低估。
 */
const MAX_PAIR_HOURS = 12
export function scheduleDelays(crons, runs) {
  const scheduled = runs.filter(r => r.event === 'schedule').map(r => ({ ...r, at: new Date(r.createdAt) })).sort((a, b) => a.at - b.at)
  if (!scheduled.length || !crons.length) return []
  const fires = firesBetween(crons, new Date(scheduled[0].at.getTime() - (MAX_PAIR_HOURS + 2) * 3_600_000), scheduled.at(-1).at)
  let i = 0
  return scheduled.map(r => {
    while (i < fires.length && fires[i] < r.at.getTime() - MAX_PAIR_HOURS * 3_600_000) i++
    let fire
    if (i < fires.length && fires[i] <= r.at) fire = fires[i++]
    else fire = fires.filter(t => t <= r.at).at(-1)
    return { createdAt: r.createdAt, fire: fire?.toISOString() ?? null, delayMinutes: fire ? Math.round((r.at - fire) / 60_000) : null }
  })
}

/**
 * vercel.json 里经 /api/market-data/cron-dispatch?workflow=<file> 准点派发的 Vercel Cron：Map(file → [schedule])。
 * 这些运行在 GitHub 上的 event 是 workflow_dispatch（GitHub 自带 schedule 常迟到 6–10 小时，只作兜底）。
 */
export function listVercelDispatchCrons(root) {
  let config
  try { config = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')) } catch { return new Map() }
  const out = new Map()
  for (const c of config?.crons ?? []) {
    const m = /\/cron-dispatch\?(?:[^#]*&)?workflow=([^&#]+)/.exec(c?.path ?? '')
    if (!m || typeof c.schedule !== 'string') continue
    const file = decodeURIComponent(m[1])
    out.set(file, [...(out.get(file) ?? []), c.schedule])
  }
  return out
}

export function listScheduledWorkflows(root) {
  const dir = join(root, '.github/workflows')
  let files = []
  try { files = readdirSync(dir).filter(f => /\.ya?ml$/.test(f)).sort() } catch { return [] }
  const vercel = listVercelDispatchCrons(root)
  return files.filter(f => f !== 'data-freshness.yml').map(file => {
    const text = readFileSync(join(dir, file), 'utf8')
    const name = text.match(/^name:\s*(.+)$/m)?.[1]?.trim().replace(/^['"]|['"]$/g, '') ?? file
    const crons = [...text.matchAll(/^\s*-\s*cron:\s*['"]([^'"]+)['"]/gm)].map(m => m[1])
    return { file, name, crons, dispatchCrons: vercel.get(file) ?? [] }
  }).filter(w => w.crons.length || w.dispatchCrons.length)
}

/**
 * Vercel Cron 派发的延迟：workflow_dispatch 运行配对到它之前 DISPATCH_PAIR_MINUTES 内最近的 Vercel 触发时刻。
 * 配不上的视为手动触发，不计入。Hobby 计划 Vercel 只保证在该小时内触发（±59 分钟），所以延迟含这段抖动。
 */
const DISPATCH_PAIR_MINUTES = 120
export function dispatchDelays(dispatchCrons, runs) {
  if (!dispatchCrons?.length) return []
  const dispatched = runs.filter(r => r.event === 'workflow_dispatch').map(r => ({ ...r, at: new Date(r.createdAt) })).sort((a, b) => a.at - b.at)
  if (!dispatched.length) return []
  const fires = firesBetween(dispatchCrons, new Date(dispatched[0].at.getTime() - DISPATCH_PAIR_MINUTES * 60_000), dispatched.at(-1).at)
  return dispatched.flatMap(r => {
    const fire = fires.filter(t => t <= r.at && r.at - t <= DISPATCH_PAIR_MINUTES * 60_000).at(-1)
    return fire ? [{ createdAt: r.createdAt, fire: fire.toISOString(), delayMinutes: Math.round((r.at - fire) / 60_000) }] : []
  })
}

const median = xs => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null }
const FAILED = new Set(['failure', 'timed_out', 'startup_failure'])

// 每个定时生产者的关键观测产物；六组页签直接复用工作流末尾用的逐项规则。
const MACRO_KEY_OUTPUTS = ['macro-posture', 'market-radar', 'silver-physical']

// 与运行开始时检出的版本比较。补跑常遇到同一交易日，汇总同时列出应到日期。
export function macroRunWarnings(root, before, now = new Date()) {
  const warnings = []
  for (const stem of MACRO_KEY_OUTPUTS) {
    const file = `public/data/${stem}.json`
    const notes = []
    try {
      const body = readJson(root, file)
      const expected = latestReadySession(DECISION_PARTIAL[stem + '.json'].market, now)
      if (body.status === 'partial') notes.push('status=partial', ...partialReasons(body, stem + '.json'))
      if (!body.asOf) notes.push(`缺少观测日，应到 ${expected}`)
      else if (body.asOf < expected) {
        notes.push(`观测日 ${body.asOf}，应到 ${expected}`)
        const previous = execFileSync('git', ['show', `${before}:${file}`], {
          cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
        })
        if (JSON.parse(previous).asOf === body.asOf) notes.push('本次观测日未推进')
      }
    } catch (error) {
      notes.push(`无法核对运行前后产物（${error.code ?? error.name}）`)
    }
    if (notes.length) warnings.push(`${file} — ${notes.join('；')}`)
  }
  return warnings
}

const WORKFLOW_DATE_FILES = {
  'cbond-bsdl-forward': ['cbond-bsdl-forward/l139'],
  'cbond-forward': ['cbond-forward/l093'],
  'cbond-guide': ['cbond-guide/market', 'cbond-guide/alerts'],
  'company-refresh': ['cn', 'hk', 'us', 'adr', 'lynch'],
  'cycle-hk-south': ['cycle-hk-south'],
  'daily-analysis-snapshot': ['daily-analysis', 'daily-analysis-latest'],
  'dcf-prefill': ['dcf-prefill', 'dcf-auto'],
  'earnings-calendar': ['earnings-calendar'],
  'erp-rsrs-forward': ['erp-rsrs-forward/l140'],
  'etf-technical': ['etf-technical-latest'],
  'etf-timing-shadow': ['etf-timing', 'etf-timing-broad'],
  'etf-uptrend': ['etf-uptrend/index', 'etf-uptrend/detail', 'etf-uptrend/reconstructed'],
  'finance-news': ['finance-news/week', 'macro-calendar'],
  'finra-ats-weekly': ['finra-ats-weekly'],
  'finra-short-volume': ['finra-short-volume'],
  'forward-digest': ['forward-digest/index'],
  'fx-rates': ['fx'],
  'gpu-rent': ['gpu-rent/latest', 'gpu-rent/history'],
  'gsr-silver-forward': ['gsr-silver-forward/l069'],
  'l077k2-forward': ['l077k2-forward/l141'],
  'limitdown-forward': ['limitdown-forward/l087'],
  'lv-timing-forward': ['lv-timing-forward/l110'],
  'macro-snapshot': [...MACRO_KEY_OUTPUTS, 'macro-cn', 'macro-us', 'macro-hk', 'index-history',
    'macro-posture-daily', 'vol-target-shadow', 'late-cycle-shadow', 'defensive-tilt-shadow',
    'sector-rotation-shadow', 'style-rotation-shadow', 'three-market-votes', 'ah-radar-forward/l125', 'stress-signal'],
  'market-cycle': ['market-cycle', 'market-cycle-auto', 'market-cycle-report', 'market-cycle-breadth', 'us-market-data', 'us-market-slices'],
  'masters-holdings': ['master-holdings'],
  'memory-prices': ['memory-prices'],
  'narrative-engine': ['narrative-engine'],
  'national-team': ['national-team/meta', 'national-team/etf'],
  'polymarket-sentiment': ['polymarket-sentiment'],
  'portfolio-prices': ['portfolio-prices/index'],
  'rating-review': ['rating-review', 'market-cycle-backtest'],
  'refill-shadow': ['refill-shadow/l086'],
  'spread-snapshot': ['equity-bond-spread', 'us-equity-bond-spread'],
  'turbulence-mf-forward': ['turbulence-mf-forward/l138'],
  'us-activity-scan': ['us-volume-surge', 'us-options-activity'],
  'us-data-center-daily': US_DATA_CENTER_FILES.map(({ file }) => file.slice('public/data/'.length, -5)),
  'us-market-breadth': ['us-market-breadth'],
  'us-market-news': ['us-market-news'],
  'screener-us': ['screener/us-fundamentals', 'screener/us-securities'],
}

function workflowDates(root, file, now) {
  const name = file.replace(/\.ya?ml$/, '')
  const tab = WORKFLOW_OUTPUTS[name]
  if (tab) {
    return tab.files.map(entry => guarded('workflow', entry.file, () => {
      const judged = judgeDate({ observed: entry.date(readJson(root, entry.file)), expected: expectedFor(entry, tab, now), market: entry.market ?? tab.market, unit: 'trading', max: entry.lag ?? 0, now, closeDate: true })
      return [{ ...judged, file: entry.file, label: entry.label, id: `envelope.${entry.file.slice('public/data/'.length, -5)}` }]
    })[0])
  }
  const special = {
    'index-panorama': () => judgeDate({ observed: readJson(root, 'tools/index-panorama/data/manifest.json').asOf, market: 'cn', unit: 'trading', max: 0, now }),
    'ai-token-economics': () => judgeDate({ observed: readJson(root, 'src/features/ai-token-economics/openrouter-weekly.json').totals.at(-1)?.week, unit: 'days', max: 14, now }),
    'crypto-forward-record': () => {
      const last = readFileSync(join(root, 'public/data/crypto-forward/l039.jsonl'), 'utf8').trim().split('\n').at(-1)
      const due = new Date(now.getTime() - 90 * 60_000).toISOString().slice(0, 10)
      return judgeDate({ observed: JSON.parse(last).marketDate, expected: addDays(due, -1), unit: 'days', max: 0, now })
    },
    'erp-forward-record': () => {
      const ledgerText = readFileSync(join(root, 'public/data/erp-forward/l057.jsonl'), 'utf8')
      const due = erpMonthDue({ ledgerText, now })
      return { status: due.due ? 'stale' : 'ok', expected: due.Dcal, detail: due.reason }
    },
  }
  if (special[name]) return guarded('workflow', name, () => [{ file: name, ...special[name]() }])
  return (WORKFLOW_DATE_FILES[name] ?? []).map(stem => {
    const file = `public/data/${stem}.json`
    return guarded('workflow', file, () => {
      const body = readJson(root, file)
      const unit = body.calendar === 'days' ? 'days' : 'trading'
      // 日频交易行情要求最近一个收盘日；混频、低频与延迟发布的源沿用各自的发布宽限。
      const strict = unit === 'trading' && ['daily', 'intraday'].includes(body.frequency)
      const judged = judgeDate({ observed: body.asOf, market: body.calendar, unit, max: strict ? 0 : body.expectedLagDays, now })
      return [{ ...judged, file, id: `envelope.${stem}` }]
    })[0]
  })
}

function failedStepKind(gh, run) {
  if (run.conclusion === 'startup_failure') return '基础设施启动失败'
  if (run.databaseId) {
    try {
      const { jobs } = JSON.parse(gh(['run', 'view', String(run.databaseId), '--json', 'jobs']))
      const names = jobs.flatMap(job => (job.steps ?? []).filter(s => FAILED.has(s.conclusion)).map(s => s.name))
      if (names.length) return names.map(name => {
        if (/checkout|set up job|setup-node|setup-python|setup-uv|complete job/i.test(name)) return `基础设施步骤失败（${name}）`
        if (/^(?:run |record|fetch|refresh|update|check|fail if|fail unless|verify|build)/i.test(name)) return `脚本步骤失败（${name}）`
        return `失败步骤 ${name}（无法区分基础设施与脚本失败）`
      }).join('、')
    } catch { /* 仍按产物日期判断 */ }
  }
  return '缺少失败步骤，无法区分基础设施与脚本失败'
}

/**
 * 工作流状态：已停用或最近一次已完成运行失败且产物落后应到日期时告警；
 * 最近一个「已过 24 小时」且晚于工作流创建时间的触发没有对应定时运行则提示。
 */
export function judgeWorkflow(wf, runs, now, meta = null, failureEvidence = () => ({})) {
  const sorted = [...runs].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const last = sorted[0] ?? null
  const lastCompleted = sorted.find(r => r.status === 'completed') ?? null
  const delays = scheduleDelays(wf.crons, runs).filter(d => d.delayMinutes !== null)
  const recent = delays.slice(-10).map(d => d.delayMinutes)
  const dispatchCrons = wf.dispatchCrons ?? []
  const dDelays = dispatchDelays(dispatchCrons, runs)
  const dRecent = dDelays.slice(-10).map(d => d.delayMinutes)
  const notes = []
  let status = 'ok'
  const bump = s => { if (status === 'ok' || (s === 'stale' && status === 'warn')) status = s }
  if (meta?.state && meta.state !== 'active') { bump('stale'); notes.push(`工作流状态 ${meta.state}（定时任务已停用）`) }
  if (lastCompleted && FAILED.has(lastCompleted.conclusion)) {
    const { dates = [], cause = '无法区分基础设施与脚本失败' } = failureEvidence(lastCompleted)
    const behind = dates.filter(d => ALARM_STATUSES.has(d.status))
    bump(behind.length ? 'stale' : 'warn')
    notes.push(`最近完成的运行 ${lastCompleted.createdAt} 结论 ${lastCompleted.conclusion}；${cause}`)
    if (behind.length) {
      for (const d of behind) {
        const allowance = d.max ? `（允许落后 ${d.max}${d.unit === 'trading' ? ' 个交易日' : ' 天'}）` : ''
        notes.push(`${d.label ?? d.file}：${d.observed ?? '无有效观测'}，应到 ${d.expected ?? '—'}${allowance}${d.detail ? `，${d.detail}` : ''}`)
      }
    } else if (dates.length) {
      const known = dates.filter(d => d.status === 'known')
      notes.push(`已核对的产物日期均在应到范围内${known.length ? `（已知停更豁免：${known.map(d => d.file).join('、')}）` : ''}`)
      const sample = dates.find(d => d.status === 'ok' && d.observed && d.expected)
      if (sample) notes.push(`${sample.label ?? sample.file} 观测日 ${sample.observed}，应到 ${sample.expected}`)
    } else notes.push('未登记可核对的观测日产物')
  } else if (lastCompleted?.conclusion === 'cancelled') { bump('warn'); notes.push('最近完成的运行被取消') }
  const since = Math.max(now.getTime() - 40 * 86_400_000, meta?.createdAt ? Date.parse(meta.createdAt) : 0)
  const dueFire = firesBetween(wf.crons, new Date(since), new Date(now.getTime() - 24 * 3_600_000)).at(-1)
  // 配了 Vercel Cron 的工作流，准点的 workflow_dispatch 运行同样算「排程已执行」（GitHub 兜底排程被跳过或丢弃都无妨）
  const lastScheduled = sorted.find(r => r.event === 'schedule' || (dispatchCrons.length && r.event === 'workflow_dispatch'))
  if (dueFire && (!lastScheduled || new Date(lastScheduled.createdAt) < dueFire)) {
    bump('warn')
    notes.push(`排程 ${dueFire.toISOString().slice(0, 16)}Z 之后 24 小时内没有定时运行（被 GitHub 丢弃或工作流被停用？）`)
  }
  // Vercel 派发：最近一个已过 DISPATCH_PAIR_MINUTES 的触发前 30 分钟到后 2 小时内应有运行（30 分钟内已成功时派发端会跳过）
  const dueDispatch = firesBetween(dispatchCrons, new Date(since), new Date(now.getTime() - DISPATCH_PAIR_MINUTES * 60_000)).at(-1)
  if (dueDispatch && !sorted.some(r => {
    const t = Date.parse(r.createdAt)
    return t >= dueDispatch.getTime() - 30 * 60_000 && t <= dueDispatch.getTime() + DISPATCH_PAIR_MINUTES * 60_000
  })) {
    bump('warn')
    notes.push(`Vercel Cron ${dueDispatch.toISOString().slice(0, 16)}Z 前后没有运行（CRON_SECRET／GITHUB_DISPATCH_TOKEN 未配置或派发失败？查 Vercel → Cron Jobs → View Logs）`)
  }
  if (!last && !dueFire) notes.push('创建后尚未到首次排程')
  const failures = sorted.filter(r => FAILED.has(r.conclusion))
  if (failures.length && !(lastCompleted && FAILED.has(lastCompleted.conclusion))) notes.push(`近 ${sorted.length} 次运行中失败 ${failures.length} 次（最近 ${failures[0].createdAt.slice(0, 10)}），已恢复`)
  return {
    file: wf.file, name: wf.name, crons: wf.crons, dispatchCrons, status,
    lastRun: last && { createdAt: last.createdAt, event: last.event, status: last.status, conclusion: last.conclusion, url: last.url },
    lastCompleted: lastCompleted && { createdAt: lastCompleted.createdAt, conclusion: lastCompleted.conclusion, url: lastCompleted.url },
    delay: { last: delays.at(-1)?.delayMinutes ?? null, median: median(recent), max: recent.length ? Math.max(...recent) : null, samples: recent.length },
    dispatchDelay: { last: dDelays.at(-1)?.delayMinutes ?? null, median: median(dRecent), max: dRecent.length ? Math.max(...dRecent) : null, samples: dRecent.length },
    detail: notes.join('；') || undefined,
  }
}

export function defaultGh(args) {
  return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30_000, maxBuffer: 64 * 1024 * 1024 })
}

const ghMessage = error => String(error.stderr || error.message || error).trim().split('\n')[0]

/** 远端工作流元数据（状态、创建时间）；取不到时返回 null，不影响后续逐个查询 */
function workflowMeta(gh) {
  const text = gh(['api', 'repos/{owner}/{repo}/actions/workflows?per_page=100', '--jq', '[.workflows[] | {path, state, createdAt: .created_at}]'])
  return new Map(JSON.parse(text).map(w => [w.path.replace(/^\.github\/workflows\//, ''), w]))
}

export function checkWorkflows(root, now, { gh = defaultGh, skip = false } = {}) {
  const workflows = listScheduledWorkflows(root)
  if (skip) return { skipped: '已按 --no-gh 跳过', workflows: [] }
  let meta = null
  try { meta = workflowMeta(gh) } catch (error) {
    const message = ghMessage(error)
    if (error.code === 'ENOENT' || /auth|login|token|GH_TOKEN/i.test(message)) return { skipped: `gh 不可用：${message}`, workflows: [] }
  }
  const out = []
  for (const wf of workflows) {
    if (meta && !meta.has(wf.file)) {
      out.push({ file: wf.file, name: wf.name, crons: wf.crons, status: 'warn', detail: '远端默认分支尚无此工作流（本地新增未推送？）' })
      continue
    }
    let runs
    try {
      runs = JSON.parse(gh(['run', 'list', '--workflow', wf.file, '--limit', '20', '--json', 'conclusion,createdAt,databaseId,event,status,url']))
    } catch (error) {
      out.push({ file: wf.file, name: wf.name, crons: wf.crons, status: 'warn', detail: `gh 查询失败：${ghMessage(error)}` })
      continue
    }
    out.push(judgeWorkflow(wf, runs, now, meta?.get(wf.file) ?? null, run => ({
      dates: applyAllowlist(workflowDates(root, wf.file, now), ALLOWLIST, now),
      cause: failedStepKind(gh, run),
    })))
  }
  return { skipped: null, workflows: out }
}

// ---------------------------------------------------------------- 发布管线

/**
 * 发布告警阈值。逐个工作流的检查只看带排程的工作流的末次结论：pages.yml 没有排程，不在其中；
 * deploy-branch.yml 决定「不推」时也算成功，看不出 deploy 停在旧版本。所以单列两项：
 * - pagesFailures：Pages 连续失败次数（不计被取消的）。2026-12 中旬 400 次运行里，单次失败后自行恢复 16 回、
 *   连续 2 次与 3 次各 1 回，其余是连续 12 次以上的真故障；取 3 次，偶发失败只提示。
 * - deployLagHours：最早一个还没进 deploy 的 main 提交已等待的小时数。12-17 至 12-22 的 100 次推送里，
 *   正常等待最长 5.7 小时（GitHub 排程迟到所致），取约两倍。
 */
export const RELEASE_THRESHOLDS = { pagesFailures: 3, deployLagHours: 12 }

export function judgePages(runs) {
  const base = { id: 'release.pages', group: '发布', label: 'GitHub Pages 检查与发布' }
  const done = runs.filter(r => r.status === 'completed' && r.conclusion !== 'cancelled').sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const passed = done.findIndex(r => !FAILED.has(r.conclusion))
  const failures = passed < 0 ? done.length : passed
  if (!failures) return { ...base, status: 'ok', ...(done[0] ? { observed: done[0].createdAt.slice(0, 10) } : { detail: '没有已完成的运行' }) }
  const lastGood = done[passed]?.createdAt
  return {
    ...base,
    status: failures >= RELEASE_THRESHOLDS.pagesFailures ? 'stale' : 'warn',
    observed: lastGood?.slice(0, 10),
    detail: `最近连续 ${passed < 0 ? '至少 ' : ''}${failures} 次失败，始于 ${done[failures - 1].createdAt}；上次成功 ${lastGood ?? '不在最近的记录里'}；最近一次 ${done[0].url}`,
  }
}

/** compare：GitHub compare/deploy...main 的结果，commits 第一个是最早的未发布提交 */
export function judgeDeployLag(compare, now) {
  const base = { id: 'release.deploy', group: '发布', label: 'Vercel 生产分支 deploy' }
  if (compare.status === 'identical') return { ...base, status: 'ok', detail: '与 main 相同' }
  if (compare.status !== 'ahead') return { ...base, status: 'error', detail: `deploy 不是 main 的祖先（${compare.status ?? '结果无法识别'}），无法快进，需要人工处理` }
  const oldest = compare.commits?.[0]?.commit?.committer?.date
  const hours = (now.getTime() - Date.parse(oldest)) / 3_600_000
  if (!Number.isFinite(hours)) return { ...base, status: 'warn', detail: '取不到最早未发布提交的时间' }
  return {
    ...base,
    status: hours > RELEASE_THRESHOLDS.deployLagHours ? 'stale' : 'ok',
    detail: `落后 main ${compare.ahead_by} 个提交，最早一个（${oldest}）已等待 ${hours.toFixed(1)} 小时，超过 ${RELEASE_THRESHOLDS.deployLagHours} 小时告警`,
  }
}

export function checkRelease(now, gh = defaultGh) {
  if (!gh) return []
  const query = (id, label, run) => {
    try { return run() } catch (error) { return { id, group: '发布', label, status: 'warn', detail: `gh 查询失败：${ghMessage(error)}` } }
  }
  return [
    query('release.pages', 'GitHub Pages 检查与发布', () =>
      judgePages(JSON.parse(gh(['run', 'list', '--workflow', 'pages.yml', '--branch', 'main', '--limit', '50', '--json', 'conclusion,createdAt,status,url'])))),
    query('release.deploy', 'Vercel 生产分支 deploy', () =>
      judgeDeployLag(JSON.parse(gh(['api', 'repos/{owner}/{repo}/compare/deploy...main?per_page=1'])), now)),
  ]
}

// ---------------------------------------------------------------- report

export function buildResult({ items, workflowResult, now }) {
  const all = [...items, ...workflowResult.workflows.map(w => ({ id: `workflow.${w.file}`, status: w.status }))]
  const alarmIds = all.filter(i => ALARM_STATUSES.has(i.status)).map(i => i.id).sort()
  const counts = {}
  for (const i of all) counts[i.status] = (counts[i.status] ?? 0) + 1
  return {
    schemaVersion: 1,
    checkedAt: now.toISOString(),
    alarm: alarmIds.length > 0,
    alarmIds,
    fingerprint: createHash('sha1').update(alarmIds.join('\n')).digest('hex').slice(0, 12),
    counts,
    thresholds: THRESHOLDS,
    items,
    workflows: workflowResult.workflows,
    workflowsSkipped: workflowResult.skipped,
  }
}

const STATUS_LABEL = { stale: '过期', error: '错误', warn: '提示', known: '已知停更', ok: '正常' }
const cell = v => (v === undefined || v === null || v === '' ? '—' : String(v).replace(/\|/g, '\\|').replace(/\n/g, ' '))
const lagText = i => (i.lag === undefined ? '—' : `${i.lag}${i.unit === 'trading' ? ' 交易日' : ' 天'}`)
const maxText = i => (i.max === undefined ? '—' : `>${i.max}${i.unit === 'trading' ? ' 交易日' : ' 天'}`)
const fmtMin = m => (m === null || m === undefined ? '—' : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}m`)

function itemTable(rows) {
  return ['| 状态 | 项目 | 观测日 | 应到 | 滞后 | 阈值 | 说明 |', '| --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map(i => `| ${STATUS_LABEL[i.status] ?? i.status} | ${cell(`${i.group} · ${i.label}`)} \`${i.id}\` | ${cell(i.observed)} | ${cell(i.expected)} | ${lagText(i)} | ${maxText(i)} | ${cell(i.detail)} |`)]
}

export function renderMarkdown(result) {
  const { items, workflows } = result
  const problems = items.filter(i => ALARM_STATUSES.has(i.status))
  const failedWf = workflows.filter(w => w.status === 'stale')
  const known = items.filter(i => i.status === 'known')
  const warns = items.filter(i => i.status === 'warn')
  const c = result.counts
  const lines = [
    `# 数据新鲜度巡检 ${result.checkedAt.slice(0, 16).replace('T', ' ')} UTC`, '',
    `**结论：${result.alarm ? '告警' : '正常'}** — 过期/错误 ${(c.stale ?? 0) + (c.error ?? 0)} 项（含工作流失败 ${failedWf.length}），已知停更 ${c.known ?? 0}，提示 ${c.warn ?? 0}，正常 ${c.ok ?? 0}。`,
    '', '判断依据是文件里的真实观测日期（不看文件时间、提交时间或 generatedAt）；规则见 `scripts/data-freshness-check.mjs` 顶部 THRESHOLDS 与 docs/data-maintenance.md。', '',
  ]
  if (problems.length) lines.push('## 需要处理', '', ...itemTable(problems), '')
  if (failedWf.length) lines.push('## 失败的定时任务', '', ...failedWf.map(w => `- **${w.name}**（\`${w.file}\`）：${cell(w.detail)} ${w.lastCompleted?.url ?? ''}`), '')
  if (known.length) {
    lines.push('## 已知停更（白名单，不告警）', '', '| 项目 | 观测日 | 原因 | 白名单到期 |', '| --- | --- | --- | --- |',
      ...known.map(i => `| ${cell(`${i.group} · ${i.label}`)} \`${i.id}\` | ${cell(i.observed)} | ${cell(i.ackReason)} | ${cell(i.ackUntil)} |`), '')
  }
  if (warns.length) lines.push('## 提示', '', ...itemTable(warns), '')
  lines.push('## 定时任务（最近结论与排程延迟）', '')
  if (result.workflowsSkipped) lines.push(`未查询：${result.workflowsSkipped}`, '')
  else {
    lines.push('| 状态 | 工作流 | cron (UTC) | 最近运行 | 最近完成结论 | 最近定时延迟 | 近 10 次延迟 中位/最大 | Vercel Cron 派发 · 近 10 次延迟 中位/最大 | 说明 |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
      ...workflows.map(w => `| ${STATUS_LABEL[w.status] ?? w.status} | ${cell(w.name)} \`${w.file}\` | ${cell(w.crons.join(' ; '))} | ${cell(w.lastRun ? `${w.lastRun.createdAt} ${w.lastRun.event}` : null)} | ${cell(w.lastCompleted?.conclusion)} | ${fmtMin(w.delay?.last)} | ${fmtMin(w.delay?.median)} / ${fmtMin(w.delay?.max)} | ${w.dispatchCrons?.length ? `${cell(w.dispatchCrons.join(' ; '))} · ${fmtMin(w.dispatchDelay?.median)} / ${fmtMin(w.dispatchDelay?.max)}` : '—'} | ${cell(w.detail)} |`), '')
  }
  lines.push('<details><summary>全部检查项</summary>', '', ...itemTable(items), '', '</details>', '', `<!-- freshness-fingerprint: ${result.fingerprint} -->`, '')
  let md = lines.join('\n')
  // GitHub issue 正文上限 65,536 字符
  if (md.length > 60_000) md = md.slice(0, 59_000) + `\n\n…（报告过长已截断，完整内容见工作流日志）\n\n<!-- freshness-fingerprint: ${result.fingerprint} -->\n`
  return md
}

// ---------------------------------------------------------------- CLI

export async function runFreshnessCheck({ root = REPO_ROOT, now = new Date(), gh, skipGh = false, allowlist = ALLOWLIST } = {}) {
  const raw = [...await runDataChecks(root, now, skipGh ? null : gh), ...checkRelease(now, skipGh ? null : gh)]
  const items = applyAllowlist(raw, allowlist, now)
  const workflowResult = checkWorkflows(root, now, { gh, skip: skipGh })
  return buildResult({ items, workflowResult, now })
}

function parseArgs(argv) {
  const args = { json: null, md: null, now: null, root: REPO_ROOT, noGh: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--json') args.json = argv[++i]
    else if (a === '--md') args.md = argv[++i]
    else if (a === '--now') args.now = argv[++i]
    else if (a === '--root') args.root = resolve(argv[++i])
    else if (a === '--no-gh') args.noGh = true
  }
  return args
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parseArgs(process.argv.slice(2))
  const now = args.now ? new Date(args.now) : new Date()
  let result
  try {
    result = await runFreshnessCheck({ root: args.root, now, skipGh: args.noGh })
  } catch (error) {
    // 巡检脚本自身出错也要变成告警，而不是静默退出
    const items = [{ id: 'monitor.crash', group: '巡检', label: '巡检脚本异常', status: 'error', detail: error.stack ?? error.message }]
    result = buildResult({ items, workflowResult: { skipped: '巡检异常', workflows: [] }, now })
  }
  const md = renderMarkdown(result)
  if (args.json) writeFileSync(args.json, JSON.stringify(result, null, 2) + '\n')
  if (args.md) writeFileSync(args.md, md)
  if (!args.json && !args.md) process.stdout.write(md)
  console.error(`数据新鲜度：${result.alarm ? '告警' : '正常'}（${JSON.stringify(result.counts)}）`)
}
