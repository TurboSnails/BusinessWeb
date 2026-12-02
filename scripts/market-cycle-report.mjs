// Node 24 strips types. Share the deterministic implementation with the browser.
import { evaluate, safeUrl, validDate } from '../src/features/market-cycle/engine.ts'
import { automaticRows, factUsable, parseAutomaticSnapshot, parseBreadthSnapshot, shadowState } from '../src/features/market-cycle/automation.ts'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { META_KEYS, isDatasetEnvelope } from './lib/dataset-envelope.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { writeBreadthHistory } from './market-cycle-breadth-history.mjs'

export function parseMacroInput(body) {
  if (!body || typeof body.series !== 'object' || !body.series || Array.isArray(body.series)) throw new Error('Missing macro series')
  for (const s of Object.values(body.series)) {
    if (!s || typeof s.latest?.date !== 'string' || !validDate(s.latest.date) || !Number.isFinite(s.latest?.value) || !Array.isArray(s.history)
      || s.history.some(p => !Array.isArray(p) || p.length !== 2 || typeof p[0] !== 'string' || !validDate(p[0]) || !Number.isFinite(p[1]))) throw new Error('Invalid macro series')
  }
  return body
}
export function parsePriceInput(body) {
  if (body?.schemaVersion !== 1 || !body.markets || typeof body.markets !== 'object' || !Array.isArray(body.warnings)) throw new Error('Invalid price snapshot')
  for (const market of ['csi300', 'hsi', 'hstech', 'spx', 'ndx']) {
    const price = body.markets[market]
    if (price && (!Array.isArray(price.week) || !Array.isArray(price.month) || !safeUrl(price.source) || !Number.isFinite(Date.parse(price.fetchedAt))
      || [...price.week, ...price.month].some(b => !b || typeof b.date !== 'string' || !validDate(b.date) || !Number.isFinite(b.close) || b.close <= 0 || !Number.isFinite(b.volume) || b.volume < 0))) throw new Error('Invalid market price')
  }
  return body
}

// 输入文件接入统一外壳（inline）后，外壳字段与原有键并列在顶层。外壳里 source 数组、asOf、frequency、units、status 等
// 都是按规则从载荷推出来的元数据，不是周报的输入；指纹只取载荷：去掉这些外壳字段，保留原本就在载荷里的
// schemaVersion 与 generatedAt。这样同一份数据接入外壳前后指纹不变（已留档记录的 inputHash 不重算、不校验，
// 只对新记录生效），外壳规则调整（单位说明、允许滞后、来源列表）也不会改动指纹。
const ENVELOPE_ONLY = META_KEYS.filter(key => key !== 'schemaVersion' && key !== 'generatedAt')
const payloadOnly = body => (isDatasetEnvelope(body) ? Object.fromEntries(Object.entries(body).filter(([key]) => !ENVELOPE_ONLY.includes(key))) : body)
export function inputHash(inputs) {
  const view = Object.fromEntries(Object.entries(inputs ?? {}).map(([key, body]) => [key, payloadOnly(body)]))
  return createHash('sha256').update(JSON.stringify(view)).digest('hex')
}

export function weekEnding(asOf) {
  const day = new Date(`${asOf}T00:00:00Z`)
  if (!Number.isFinite(day.getTime())) throw new Error('Invalid decision date')
  day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 1) % 7)
  return day.toISOString().slice(0, 10)
}
export function archivedShadow(rows, previousMarket) {
  const technicalDate = list => list?.find(r => r.id === 'technical' && r.available)?.date?.split(' / ')[0]
  const date = technicalDate(rows), previousDate = technicalDate(previousMarket?.rows)
  const previous = previousMarket?.shadow
  const barWeek = d => {
    const day = new Date(`${d}T00:00:00Z`)
    return day.getTime() + (6 - day.getUTCDay() + 7) % 7 * 86400000
  }
  // Compare calendar weeks, not raw closing dates: a holiday can end one week on Thursday.
  const gap = date && previousDate ? (barWeek(date) - barWeek(previousDate)) / 86400000 : NaN
  const state = shadowState(rows, gap === 7 ? previous : undefined)
  // A new job/week is not a new market observation. Failed price refreshes cannot confirm a trend twice.
  if (gap === 0 && previous && rows.find(r => r.id === 'technical')?.signal !== 'risk') {
    state.confirmations = previous.confirmations
    state.weakWeeks = previous.weakWeeks
    state.trendState = previous.trendState
  }
  return state
}
export function buildReport(inputs, previous = null, now = new Date().toISOString(), issues = []) {
  const asOf = now.slice(0, 10), week = weekEnding(asOf)
  const history = (previous?.schemaVersion === 1 && Array.isArray(previous.records) ? previous.records : [])
    .filter(r => r && typeof r.weekEnding === 'string' && r.weekEnding < week && validDate(r.weekEnding) && r.ruleVersion === 'cycle-shadow-v2' && r.markets)
    .sort((a, b) => b.weekEnding.localeCompare(a.weekEnding)).slice(0, 51)
  // Re-running within the same week replaces that week's snapshot; confirmations only advance across weeks.
  const last = history.find(r => (Date.parse(week) - Date.parse(r.weekEnding)) / 86400000 === 7)
  const record = { weekEnding: week, decisionAt: now, ruleVersion: 'cycle-shadow-v2',
    inputHash: inputHash(inputs), markets: {} }
  for (const market of ['csi300', 'hsi', 'hstech', 'spx', 'ndx']) {
    const price = inputs.price?.markets?.[market]
    const base = evaluate(market, price, {}, inputs.cn, inputs.us, asOf)
    const automatic = automaticRows(market, inputs.automatic, inputs.breadth, asOf, base.newHigh)
    const result = evaluate(market, price, {}, inputs.cn, inputs.us, asOf, automatic)
    record.markets[market] = { legacyState: result.summary.state, shadow: archivedShadow(result.rows, last?.markets?.[market]), rows: result.rows }
  }
  const qualityIssues = [...issues, ...(inputs.price?.warnings ?? []), ...(inputs.automatic?.issues ?? []), ...(inputs.breadth?.issues ?? [])]
  const latestFacts = new Map()
  for (const fact of inputs.automatic?.facts ?? []) {
    const key = `${fact.market}/${fact.metricId}`, old = latestFacts.get(key)
    if (!old || old.observationDate < fact.observationDate) latestFacts.set(key, fact)
  }
  for (const [key, fact] of latestFacts) if (!factUsable(fact, asOf)) qualityIssues.push(`${key}: 最新观测过期或尚不可得（${fact.observationDate}），不计票`)
  return { schemaVersion: 1, generatedAt: now, issues: [...new Set(qualityIssues)], records: [record, ...history] }
}
export async function writeReport(extraIssues = []) {
  const root = new URL('../public/data/', import.meta.url), issues = [...extraIssues]
  async function load(file, parse = x => x) {
    try { return parse(JSON.parse(await readFile(new URL(file, root), 'utf8'))) }
    catch { issues.push(`${file}: 未能读取合格输入，保留缺失`); return null }
  }
  const inputs = { price: await load('market-cycle.json', parsePriceInput), automatic: await load('market-cycle-auto.json', parseAutomaticSnapshot),
    breadth: await load('market-cycle-breadth.json', parseBreadthSnapshot), cn: await load('macro-cn.json', parseMacroInput), us: await load('macro-us.json', parseMacroInput) }
  // 宽度读数只追加留档（描述用，不进周报输入、不改指纹）；失败只记一条提示，不让周报变 partial
  try {
    const { appended } = writeBreadthHistory({ breadthFile: fileURLToPath(new URL('market-cycle-breadth.json', root)), historyFile: fileURLToPath(new URL('market-cycle-breadth-history.json', root)) })
    console.log(`宽度留档：本次追加${appended}条`)
  } catch (error) { issues.push(`宽度留档：${error instanceof Error ? error.message : String(error)}`) }
  let previous = null
  try { previous = JSON.parse(await readFile(new URL('market-cycle-report.json', root), 'utf8')) } catch { /* first archive */ }
  const report = buildReport(inputs, previous, new Date().toISOString(), issues)
  // 统一外壳（inline）：数据日取最新一条记录的 weekEnding；周报读不到合格输入或采集脚本整体失败时记 partial
  writeDatasetFile(fileURLToPath(new URL('market-cycle-report.json', root)), report)
  console.log(`周期周报：${report.records[0].weekEnding}，${report.records.length}周记录，${report.issues.length}项质量问题`)
  return report
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await writeReport()
