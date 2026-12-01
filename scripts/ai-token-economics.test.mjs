import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mergeSnapshot, parseRampAiIndex } from '../server/ramp-ai-index.mjs'

const html = readFileSync(new URL('./fixtures/ramp-ai-index.html', import.meta.url), 'utf8')
const snap = parseRampAiIndex(html)

test('读取周期与总量变化', () => {
  assert.equal(snap.weekEnding, '2026-10-11')
  assert.equal(snap.comparedWeekEnding, '2026-09-13')
  assert.equal(snap.tokenUsage, 0.524)
  assert.equal(snap.tokenSpend, 0.23)
})

test('读取三组综合价格与支出份额', () => {
  assert.deepEqual(snap.price.combined, { now: 0.64, prev: 0.86, change: -0.254 })
  assert.deepEqual(snap.price.openai, { now: 0.48, prev: 0.73, change: -0.345 })
  assert.deepEqual(snap.price.anthropic, { now: 0.8, prev: 1, change: -0.192 })
  assert.deepEqual(snap.spendShare.anthropic, { now: 0.601, prev: 0.538 })
  assert.equal(snap.spendShare.openai.now, 0.364)
})

test('页面结构变化时抛错而不是返回残缺数据', () => {
  assert.throws(() => parseRampAiIndex('<html></html>'), /Tokenomics/)
  assert.throws(() => parseRampAiIndex(html.replace('Blended price per million tokens: OpenAI &amp; Anthropic', 'x')), /combined/)
  assert.throws(() => parseRampAiIndex(html.replace('Total token spending rose', 'Spending was')), /总支出/)
})

test('下降用词解析为负数', () => {
  assert.equal(parseRampAiIndex(html.replace('spending rose 23.0', 'spending fell 4.0')).tokenSpend, -0.04)
})

test('mergeSnapshot 按周去重并升序，同周以新值覆盖', () => {
  const a = { weekEnding: '2026-10-11', tokenUsage: 1 }, b = { weekEnding: '2026-09-13', tokenUsage: 2 }
  assert.deepEqual(mergeSnapshot([a], b).map(s => s.weekEnding), ['2026-09-13', '2026-10-11'])
  assert.deepEqual(mergeSnapshot([a], { ...a, tokenUsage: 9 }), [{ weekEnding: '2026-10-11', tokenUsage: 9 }])
})

// ---------- 时间序列数据源（server/ai-token-sources.mjs） ----------
import {
  completeWeeks, extractJsonArray, mergeByDate, nextFlightText, normalizeChart, parseCsv, parseEpochLowestPrice,
  parseOpenRouterRankingsHtml, parseRampMonthly, parseRampTokenDaily, weeklyTotals,
} from '../server/ai-token-sources.mjs'
import { mergeLiveSnapshot } from './ai-token-economics.mjs'

/** 仿 Next.js 页面：把载荷切成两块塞进 self.__next_f.push */
const flight = payload => {
  const mid = Math.floor(payload.length / 2)
  return `<html><script>self.__next_f.push([1,${JSON.stringify(payload.slice(0, mid))}])</script><script>self.__next_f.push([1,${JSON.stringify(payload.slice(mid))}])</script></html>`
}
const months = Array.from({ length: 26 }, (_, i) => `${2024 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}-01`)
const rampPayload = JSON.stringify({
  adoptionOverall: months.map((m, i) => ({ date_month: m, adoption_rate_pct: 30 + i, mom_change_pp: 1 })),
  adoptionVendor: months.flatMap((m, i) => [{ date_month: m, vendor: 'OpenAI', adoption_rate_pct: 25 + i * 0.1 }, { date_month: m, vendor: 'Anthropic', adoption_rate_pct: 5 + i }]),
  spendShareData: { overall: months.map((m, i) => ({ my_date: m, ai_share_of_tpv: 0.01 + i / 1000 })), sector: [] },
  spendPerEmployee: months.filter((_, i) => i !== 3).map((m, i) => ({ date_month: m, median_pepm: 3 + i, top_10_percent_median_pepm: '$undefined', top_1_percent_median_pepm: 500 })),
  tokenPrices: [
    { usage_date: '2025-01-01', token_type: 'all_tokens', model_maker: 'openai', token_cost_usd_7d: 10, token_count_7d: 2e7 },
    { usage_date: '2025-01-01', token_type: 'all_tokens', model_maker: 'anthropic', token_cost_usd_7d: 30, token_count_7d: 1e7 },
    { usage_date: '2025-01-01', token_type: 'output', model_maker: 'openai', token_cost_usd_7d: 5, token_count_7d: 1e6 },
    { usage_date: '2025-01-02', token_type: 'all_tokens', model_maker: 'openai', token_cost_usd_7d: 12, token_count_7d: 3e7 },
  ],
}).slice(1, -1)

test('RSC 载荷：跨块拼接、按键取出 JSON 数组（含字符串里的括号）', () => {
  const text = nextFlightText(flight(rampPayload))
  assert.equal(extractJsonArray(text, 'adoptionOverall').length, 26)
  assert.deepEqual(extractJsonArray('x"a":[{"s":"]["},1]y', 'a'), [{ s: '][' }, 1])
  assert.equal(extractJsonArray(text, 'missing'), null)
})

test('Ramp 月度：按月对齐，缺月为 null，$undefined 为 null，比例换成百分数', () => {
  const m = parseRampMonthly(flight(rampPayload))
  assert.equal(m.months.length, 26)
  assert.equal(m.adoption[25], 55)
  assert.equal(m.vendors.Anthropic[2], 7)
  assert.equal(m.vendors.xAI.every(v => v === null), true)
  assert.equal(m.aiShareOfSpend[0], 1)
  assert.equal(m.spendPerEmployee.median[3], null)
  assert.equal(m.spendPerEmployee.top10Median[0], null)
  assert.throws(() => parseRampMonthly('<html></html>'), /月度采用率/)
})

test('Ramp 逐日：只取全部 Token 类型，缺的那家那天为 null', () => {
  const d = parseRampTokenDaily(flight(rampPayload))
  assert.deepEqual(d.dates, ['2025-01-01', '2025-01-02'])
  assert.deepEqual(d.series.openai.tokens, [2e7, 3e7])
  assert.deepEqual(d.series.anthropic.cost, [30, null])
  assert.throws(() => parseRampTokenDaily(flight('"x":1')), /tokenPrices/)
})

const chart = weeks => weeks.map((x, i) => ({ x, ys: { 'a/m': 6 + i, 'b/n': 3, Others: 1 } }))

test('OpenRouter：去掉第一周与未走完的周；没有 others 的旧图不算总量', () => {
  const rows = normalizeChart(chart(['2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']))
  assert.deepEqual(completeWeeks(rows, '2026-12-01T06:00:00Z').map(r => r.week), ['2026-11-16', '2026-11-23'])
  assert.deepEqual(weeklyTotals(rows, '2026-12-01T06:00:00Z', 'api:2026-12-01').map(r => r.tokens), [11, 12])
  assert.deepEqual(completeWeeks(normalizeChart([{ x: '2026-11-02', ys: { a: 1 } }, { x: '2026-11-09', ys: { a: 1 } }]), '2026-12-01T00:00:00Z'), [])
  assert.throws(() => normalizeChart([{ y: 1 }]), /结构/)
})

test('OpenRouter 旧版页面：取第一张带 others 的模型图与开发商图', () => {
  const weeks = Array.from({ length: 45 }, (_, i) => new Date(Date.UTC(2025, 0, 6) + i * 7 * 864e5).toISOString().slice(0, 10))
  const payload = `"a":{"data":${JSON.stringify(chart(weeks).slice(0, 10))}},"b":{"data":${JSON.stringify(chart(weeks))}},"c":{"data":${JSON.stringify(weeks.map(x => ({ x, ys: { google: 5, others: 1 } })))}}`
  const { models, authors } = parseOpenRouterRankingsHtml(flight(payload))
  assert.equal(models.length, 45)
  assert.equal(authors[0].ys.google, 5)
})

test('合并周度：同周以新版覆盖，旧周保留（接口窗口滚动后不丢历史）', () => {
  const old = [{ week: '2025-01-06', tokens: 1 }, { week: '2025-01-13', tokens: 2 }]
  const merged = mergeByDate(old, [{ week: '2025-01-13', tokens: 3 }, { week: '2025-01-20', tokens: 4 }])
  assert.deepEqual(merged.map(r => r.tokens), [1, 3, 4])
})

test('Epoch CSV：引号内逗号、按基准与门槛分组、日期升序', () => {
  assert.deepEqual(parseCsv('a,"b,c",d\n1,"x""y",3\n'), [['a', 'b,c', 'd'], ['1', 'x"y', '3']])
  const head = 'Benchmark,Threshold model,Performance range,Model Name,Release Date,USD per 1M Tokens,Benchmark score'
  const rows = Array.from({ length: 6 }, (_, g) => [`B${g},T,"[1, 100]",M2,2024-05-01,1.5,70`, `B${g},T,"[1, 100]",M1,2023-03-14,37.5,86`]).flat()
  const groups = parseEpochLowestPrice([head, ...rows].join('\n'))
  assert.equal(groups.length, 6)
  assert.deepEqual(groups[0].points.map(p => p.price), [37.5, 1.5])
  assert.throws(() => parseEpochLowestPrice('x,y\n1,2'), /缺少列/)
})

test('自动更新 Tokenomics：数字没变保留旧记录（含存档出处），Ramp 修订时换新数并记修订日期', () => {
  const a = { ...snap, archive: 'https://web.archive.org/web/1/x' }
  assert.equal(mergeLiveSnapshot([a], snap)[0].archive, a.archive)
  const revised = { ...snap, tokenUsage: 0.6 }
  const out = mergeLiveSnapshot([a], revised, '2026-12-04')
  assert.equal(out[0].tokenUsage, 0.6)
  assert.equal(out[0].archive, undefined)
  assert.equal(out[0].revisedAt, '2026-12-04')
})
