#!/usr/bin/env node
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { collectCore } from '../../../scripts/macro-posture.mjs'
import { buildDaily, dailyTactical, priorNine } from '../../../scripts/lib/macro-posture/daily.mjs'
import { evaluate, TIERS } from '../../../scripts/lib/macro-posture/model.mjs'
import { makePanel, monthEnd, panelAt } from '../../../scripts/lib/macro-posture/panel.mjs'
import { panelAtVintage, vintageKey } from '../../../scripts/lib/macro-posture/vintages.mjs'

const here = p => fileURLToPath(new URL(p, import.meta.url))
const root = here('../../../')
const INPUT = './count-input.json'
const OUTPUT = './count-results.json'
const CSV = './count.csv'
const MAIN = { id: 'main', start: '1959-09-01', end: '1972-12-31' }
const VETO = { id: 'veto', start: '1973-01-01', end: '2026-10-31' }
const FULL = { id: 'full', start: MAIN.start, end: VETO.end }
const EQUITY = TIERS.map(t => t.equityShare)
const CAP = 0.8
const round = (x, n = 6) => Number.isFinite(x) ? Number(x.toFixed(n)) : null
const read = p => JSON.parse(readFileSync(p, 'utf8'))
const sha = p => createHash('sha256').update(readFileSync(p)).digest('hex')
const curl = url => new Promise((resolve, reject) => {
  execFile('curl', ['-sS', '-L', '--http1.1', '-m', '90', '-w', '\n%{http_code}', String(url)],
    { encoding: 'buffer', maxBuffer: 512 * 1024 * 1024 }, (error, stdout) => {
      if (error) return reject(new Error('fetch failed'))
      const index = stdout.lastIndexOf(10)
      const body = stdout.subarray(0, index)
      const status = Number(stdout.subarray(index + 1).toString())
      resolve({ ok: status >= 200 && status < 300, status, text: async () => body.toString('utf8') })
    })
})

if (process.argv.includes('--refresh') || !existsSync(here(INPUT))) {
  if (!process.argv.includes('--refresh')) {
    throw new Error(`缺少 ${INPUT}；先运行 node count.mjs --refresh（只访问公开 FRED / Multpl 数据）`)
  }
  const generatedAt = new Date().toISOString()
  const core = await collectCore(generatedAt.slice(0, 10), curl, { warn: () => {} })
  writeFileSync(here(INPUT), JSON.stringify({ generatedAt, core }) + '\n')
}

const input = read(here(INPUT))
const panel = makePanel(input.core)
const holdout = read(`${root}docs/research/tier-switch-tilt-2026-11-28/inputs/tiers.json`)
const macro = read(`${root}public/data/macro-posture.json`)
const timeline = [
  ...holdout.holdout.map(([d, final]) => ({ d, final, rec: 0 })),
  ...macro.backtest.timeline.map(row => ({ d: row.d, final: row.final, rec: row.rec })),
]
const history = Object.fromEntries(['PAYEMS', 'INDPRO', 'PCEPILFE', 'IC4WSA', 'AWHMAN'].map(id => [
  id, read(`${root}data-raw/macro-posture-vintage-history/${id}.json`),
]))
const closeFile = read(`${root}data-raw/macro-posture-daily/spx-daily.json`)
const closes = closeFile.rows.filter(([d]) => d >= '1959-08-01' && d <= VETO.end)
const { file: dailyFile, stats: dailyStats } = buildDaily({
  closes, panel, timeline, history, start: '1959-08-01',
  generatedAt: input.generatedAt, ruleVersion: 'v2.2',
})
const closeByDate = new Map(closes)
const dailyByDate = new Map(dailyFile.rows.map(row => [row[0], row]))
const mtd = new Map()
let monthKey = null
let sum = 0
let count = 0
for (const [date, close] of closes) {
  const month = date.slice(0, 7)
  if (month !== monthKey) {
    monthKey = month
    sum = 0
    count = 0
  }
  sum += close
  count += 1
  mtd.set(date, { average: sum / count, prior9: priorNine(panel, date) })
}

const weekKey = date => {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7)
  return d.toISOString().slice(0, 10)
}
const weeklyDates = []
for (const [date] of closes) {
  const key = weekKey(date)
  if (weeklyDates.at(-1)?.week !== key) weeklyDates.push({ week: key, date })
  else weeklyDates[weeklyDates.length - 1].date = date
}

const panelCache = new Map()
const frameAt = (date, official) => {
  const asOf = official ? monthEnd(date) : date
  const key = vintageKey(history, asOf)
  const cacheKey = key.includes('revised') ? `${key}@${asOf}` : key
  let vintagePanel = panelCache.get(cacheKey)
  if (!vintagePanel) {
    vintagePanel = panelAtVintage(panel, history, asOf)
    panelCache.set(cacheKey, vintagePanel)
  }
  return panelAt(vintagePanel, asOf, null)
}

const samples = []
const officialRows = dailyFile.rows.filter(row => row[4] === 1)
let nextOfficial = 0
let baseline = null
let baselineComponents = null
let k2 = null
let previousMonth = null
for (const { date, week } of weeklyDates) {
  const row = dailyByDate.get(date)
  if (!row || !closeByDate.has(date)) continue
  while (nextOfficial < officialRows.length && officialRows[nextOfficial][0] <= date) {
    const officialRow = officialRows[nextOfficial]
    baseline = officialRow[3]
    baselineComponents = frameAt(officialRow[0], true).components
    nextOfficial += 1
  }
  const official = row[4] === 1
  const k1 = row[3]
  const trend = mtd.get(date)
  const below = dailyTactical(trend.average, trend.prior9).below
  const month = date.slice(0, 7)
  if (official) {
    k2 = k1
  } else if (baseline != null && baselineComponents) {
    if (month !== previousMonth) k2 = baseline
    const candidate = evaluate({ components: baselineComponents, tactical: { below } }).final.tier
    const candidateCode = TIERS.findIndex(t => t.id === candidate)
    if (candidateCode >= 0) k2 = Math.max(k2, candidateCode, baseline)
  }
  samples.push({ date, week, month, official, k1, k2, below })
  previousMonth = month
}

const monthly = dailyFile.rows.filter(row => row[4] === 1).map(row => ({
  date: row[0], month: row[0].slice(0, 7), tier: row[3],
}))
const actualByMonth = new Map([
  ...holdout.holdout,
  ...macro.backtest.timeline.map(row => [row.d, row.final]),
].map(([month, id]) => [month, TIERS.findIndex(t => t.id === id)]))
const monthlyDates = new Map(monthly.map(row => [row.month, row.date]))
const actual = [...actualByMonth].filter(([, tier]) => tier >= 0).map(([month, tier]) => ({
  date: monthlyDates.get(month) ?? monthEnd(month), month, tier,
})).sort((a, b) => a.date.localeCompare(b.date))
const series = {
  K1: samples.map(row => ({ date: row.date, month: row.month, tier: row.k1 })),
  K2: samples.map(row => ({ date: row.date, month: row.month, tier: row.k2 })),
  Mprime: monthly,
  M: actual,
}

const stats = (rows, start, end) => {
  let decisions = 0
  let changes = 0
  let down = 0
  let up = 0
  let turnover = 0
  let missing = 0
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]
    if (row.date < start || row.date > end) continue
    decisions += 1
    if (!Number.isInteger(row.tier) || row.tier < 0 || row.tier >= EQUITY.length) {
      if (process.argv.includes('--debug')) throw new Error(`无效档位 ${JSON.stringify(row)}`)
      missing += 1
      continue
    }
    const previous = rows[i - 1]
    if (!previous || !Number.isInteger(previous.tier) || previous.tier < 0 || previous.tier >= EQUITY.length || previous.tier === row.tier) continue
    changes += 1
    if (row.tier > previous.tier) down += 1
    else up += 1
    turnover += Math.abs(EQUITY[row.tier] - EQUITY[previous.tier])
  }
  return { decisions, changes, down, up, missing, turnover, turnover80: turnover * CAP }
}
const years = (start, end) => (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`) + 86_400_000) / (365.2425 * 86_400_000)
const decorate = (raw, start, end) => {
  const n = years(start, end)
  return {
    ...raw,
    changesPerYear: round(raw.changes / n),
    turnoverPerYear: round(raw.turnover / n),
    turnover80PerYear: round(raw.turnover80 / n),
    costBudget80At10bpPerYear: round(raw.turnover80 / n * 0.001),
    costBudget80At20bpPerYear: round(raw.turnover80 / n * 0.002),
  }
}
const windowStats = (start, end) => Object.fromEntries(Object.entries(series).map(([id, rows]) => [
  id, decorate(stats(rows, start, end), start, end),
]))
const difference = (a, b) => ({
  extraChanges: a.changes - b.changes,
  extraDown: a.down - b.down,
  extraUp: a.up - b.up,
  extraTurnover: round(a.turnover - b.turnover),
  extraTurnover80: round(a.turnover80 - b.turnover80),
  extraChangesPerYear: round(a.changesPerYear - b.changesPerYear),
  extraTurnoverPerYear: round(a.turnoverPerYear - b.turnoverPerYear),
  extraTurnover80PerYear: round(a.turnover80PerYear - b.turnover80PerYear),
})
const summarizeWindow = ({ start, end }) => {
  const strategies = windowStats(start, end)
  return {
    start, end, years: round(years(start, end), 4), strategies,
    K1_vs_Mprime: difference(strategies.K1, strategies.Mprime),
    K2_vs_Mprime: difference(strategies.K2, strategies.Mprime),
  }
}
const windows = Object.fromEntries([MAIN, VETO, FULL].map(w => [w.id, summarizeWindow(w)]))
const yearly = {}
for (const year of Array.from({ length: 2026 - 1959 + 1 }, (_, i) => String(1959 + i))) {
  const start = year === '1959' ? MAIN.start : `${year}-01-01`
  const end = year === '2026' ? VETO.end : `${year}-12-31`
  const strategies = windowStats(start, end)
  if (Object.values(strategies).every(row => row.decisions === 0)) continue
  yearly[year] = {
    strategies,
    K1_vs_Mprime: difference(strategies.K1, strategies.Mprime),
    K2_vs_Mprime: difference(strategies.K2, strategies.Mprime),
  }
}
const mismatches = Object.fromEntries([MAIN, VETO].map(({ id, start, end }) => [id, monthly.filter(row =>
  row.date >= start && row.date <= end && actualByMonth.get(row.month) >= 0 && row.tier !== actualByMonth.get(row.month),
).map(row => row.month)]))
const releaseCoverage = Object.fromEntries(Object.entries(history).map(([id, rows]) => {
  const dates = Object.keys(rows).sort()
  const early = dates.filter(d => d >= '1959-01-01' && d <= '1972-12-31')
  return [id, { first: dates[0], last: dates.at(-1), releases1959to1972: early.length }]
}))
for (const w of [MAIN, VETO]) {
  for (const id of ['K1', 'K2', 'Mprime', 'M']) {
    if (windows[w.id].strategies[id].missing) throw new Error(`${w.id} ${id} 有 ${windows[w.id].strategies[id].missing} 个缺档位决策点`)
  }
}

const result = {
  note: '只数定档变化与目标仓位换手；不含任何收益、回撤、波动、夏普或信号后绩效。K1 每周重算全部输入；K2 月度宏观输入冻结，周中只允许因价格战术条件降档，下月重置。Mprime 为同一日度引擎的月末档，M 为现行月度时间线。',
  generatedAt: new Date().toISOString(),
  inputGeneratedAt: input.generatedAt,
  equityShares: EQUITY,
  equityCapForCostBudget: CAP,
  definitions: {
    week: 'ISO 自然周（周一至周日）的最后一个交易日收盘',
    changes: '相邻决策点的最终档位不同；首个窗口决策点与窗口前最近一次决策比较',
    turnover: '相邻目标档位的股票占比绝对差之和，不含建仓、价格漂移及维持权重再平衡',
    turnover80: 'turnover × 0.8 股票上限；成本预算再乘单边成本，不是收益或绩效',
    K2: '月末以 K1 正式档重置；月内宏观组件冻结，只用最新月内价格趋势重估，目标档只能更防守；下一自然月先回月基线再判断',
  },
  dataCoverage: {
    spxFirst: closes[0]?.[0], spxLast: closes.at(-1)?.[0], spxRows: closes.length,
    weeklySamples: samples.length,
    releases: releaseCoverage,
    monthEndMismatchesVsM: mismatches,
    monthEndMismatchCauses: dailyStats.mismatches.map(row => ({ month: row.d, cause: row.cause })),
    limitations: [
      'PCEPILFE 与 IC4WSA 在 1959–1972 年没有当时版本，沿用修订值和固定发布滞后。',
      'NFCI 与 NFCICREDIT 在 2011-05 前为事后回推值；不是完全实时证据。',
      'AWHMAN 当时版本自 1961-11 起；此前沿用修订值。版本存在时仍按观测月次月月末可得。',
    ],
  },
  windows,
  yearly,
  inputs: Object.fromEntries([
    ['core', here(INPUT)],
    ['spx', `${root}data-raw/macro-posture-daily/spx-daily.json`],
    ['model', `${root}scripts/lib/macro-posture/model.mjs`],
    ['daily', `${root}scripts/lib/macro-posture/daily.mjs`],
    ['panel', `${root}scripts/lib/macro-posture/panel.mjs`],
    ['vintages', `${root}scripts/lib/macro-posture/vintages.mjs`],
    ['holdoutTiers', `${root}docs/research/tier-switch-tilt-2026-11-28/inputs/tiers.json`],
    ['macroTimeline', `${root}public/data/macro-posture.json`],
    ...Object.keys(history).map(id => [`history-${id}`, `${root}data-raw/macro-posture-vintage-history/${id}.json`]),
  ].map(([id, path]) => [id, { path: path.replace(root, ''), sha256: sha(path) }])),
}
writeFileSync(here(OUTPUT), JSON.stringify(result, null, 2) + '\n')
const header = ['window', 'year', 'strategy', 'decisions', 'changes', 'down', 'up', 'turnover', 'turnover80', 'changesPerYear', 'turnoverPerYear', 'turnover80PerYear']
const lines = [header.join(',')]
for (const [id, w] of Object.entries(windows)) {
  for (const [strategy, row] of Object.entries(w.strategies)) {
    lines.push([id, 'ALL', strategy, row.decisions, row.changes, row.down, row.up, row.turnover, row.turnover80, row.changesPerYear, row.turnoverPerYear, row.turnover80PerYear].join(','))
  }
}
for (const [year, w] of Object.entries(yearly)) {
  for (const [strategy, row] of Object.entries(w.strategies)) {
    lines.push(['year', year, strategy, row.decisions, row.changes, row.down, row.up, row.turnover, row.turnover80, row.changesPerYear, row.turnoverPerYear, row.turnover80PerYear].join(','))
  }
}
writeFileSync(here(CSV), lines.join('\n') + '\n')
console.log(JSON.stringify({ windows, monthEndMismatchesVsM: mismatches, releases: releaseCoverage }, null, 2))
console.log(`写入 ${OUTPUT} 与 ${CSV}；未计算任何策略绩效。`)
