// 短线题材页「今天的读数」：只读站内已提交的数据（不联网），输出 public/data/short-term-theme.json。
// 输入：data-raw/kpl-review/closes/<日期>.csv（全市场日线，最近约 130 个交易日）、data-raw/kpl-review/meta.json（名称与行业）、
// public/data/market-mood.json（成交额；并核对涨停家数）、public/data/daily-analysis.json（成交额 / 换手率前五）。
// 综合分的逐日原始读数存 data-raw/short-term-mood/readings.json。在 .github/workflows/kpl-tabs.yml 里排在复盘脚本之后。
// 用法：node scripts/short-term-theme.mjs
import fs from 'node:fs'
import { parseCloses } from './kpl-review-lib.mjs'
import { writeDatasetFile } from './lib/dataset-specs.mjs'
import { composite, dailyCounts, mergeReadings } from './short-term-mood-lib.mjs'
import { buildReading } from './short-term-theme-lib.mjs'

const CLOSES = 'data-raw/kpl-review/closes'
const days = fs.readdirSync(CLOSES).filter((f) => /^\d{4}-\d{2}-\d{2}\.csv$/.test(f)).sort().map((f) => {
  const { meta, rows } = parseCloses(fs.readFileSync(`${CLOSES}/${f}`, 'utf8'))
  return { date: f.slice(0, 10), source: meta.source, rows }
})
if (days.length < 90) throw new Error(`日线快照只有 ${days.length} 天，不够算`)
const list = JSON.parse(fs.readFileSync('data-raw/kpl-review/meta.json', 'utf8')).list
const meta = new Map(list.map((r) => [r.code, { name: r.name, industry: r.industry }]))

const reading = buildReading(days, meta)

// 与短线情绪页的涨停家数核对（东财口径），差得太多说明本脚本的涨停判断出了问题
const official = new Map(JSON.parse(fs.readFileSync('public/data/market-mood.json', 'utf8')).history.map((r) => [r.date, r.ztReal]))
const pairs = reading.limitUpByDay.filter(([d]) => official.get(d) > 0)
const diff = pairs.map(([d, n]) => Math.abs(n - official.get(d)) / official.get(d)).sort((a, b) => a - b)
const median = diff.length ? diff[Math.floor(diff.length / 2)] : null
if (median !== null && median > 0.15) throw new Error(`涨停家数与短线情绪页相差过大（中位数 ${(median * 100).toFixed(0)}%）`)
const { limitUpByDay: _, ...out } = reading

// 情绪综合分：原始读数逐日存档，历史不随日线快照滚动丢失
const ARCHIVE = 'data-raw/short-term-mood/readings.json'
const old = fs.existsSync(ARCHIVE) ? JSON.parse(fs.readFileSync(ARCHIVE, 'utf8')) : []
const amounts = JSON.parse(fs.readFileSync('public/data/market-mood.json', 'utf8')).amountHistory.filter((r) => r.date <= out.asOf)
const snaps = JSON.parse(fs.readFileSync('public/data/daily-analysis.json', 'utf8')).snapshots
const tops = new Map(snaps.filter((x) => x.rankings && x.dataDate <= out.asOf).map((x) => [x.dataDate, x.rankings]))
const readings = mergeReadings(dailyCounts(days, meta), amounts, tops, old)
const score = composite(readings)
const snap = score && snaps.find((x) => x.dataDate === score.asOf)
fs.mkdirSync('data-raw/short-term-mood', { recursive: true })
fs.writeFileSync(ARCHIVE, `[\n${readings.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`)

writeDatasetFile('public/data/short-term-theme.json', {
  version: 1,
  ...out,
  composite: score && { ...score, metrics: snap?.metrics ?? null, top5: snap?.rankings ? { amount: snap.rankings.amount.map((r) => [r.name, r.change]), turnover: snap.rankings.turnover.map((r) => [r.name, r.change]) } : null },
  check: { comparedDays: pairs.length, medianLimitUpGapPct: median === null ? null : Math.round(median * 1000) / 10 },
  generatedAt: new Date().toISOString(),
  note: '盘后统计，不是买卖建议。',
  sources: [
    { id: 'closes', label: '站内全市场日线快照（东财日 K 回补、新浪收盘行情）', url: 'https://quote.eastmoney.com/' },
    { id: 'industry', label: '东方财富行业分类（当前）', url: 'https://quote.eastmoney.com/center/boardlist.html' },
  ],
})
console.log(JSON.stringify({ asOf: out.asOf, days: out.coverage.days, mood: { ...out.mood, history: undefined }, leaders: out.leaders.length, newThemes: out.newThemes.length, stirring: out.stirring.total, gap: median, composite: score && [score.score, score.stage] }))
