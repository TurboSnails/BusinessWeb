// SEC 共用模块与选股器契约（BW-MKT-03 SCR-1）。全部离线：录制响应在 src/features/screener/__fixtures__/。
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  SecStopError, companyFactsUrl, createSecFetcher, dailyFormIndexUrl, filingFolderUrl, isShellSic, padCik, retryAfterMs, secUserAgent, submissionsUrl,
} from './sec-facts.mjs'
import * as dcf from '../dcf-prefill.mjs'
import { FLAG, MVP_FIELDS, MVP_METRIC_KEYS, SCHEMA, SIC_SECTORS, VALUATION_METRIC_KEYS, compareFactPriority, isReportForm, issuerMarketCapUsd, sicSector, valuationMetrics } from './screener/fields.mjs'
import { envelopeFor, specFor } from './dataset-specs.mjs'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const FIX = join(ROOT, 'src/features/screener/__fixtures__')

// ---------------------------------------------------------------- DCF 预填库输出不变（录制响应）

test('dcf-prefill 改为 import 共用模块后，对录制的 SEC 响应输出与抽取前逐字节相同', () => {
  const golden = JSON.parse(readFileSync(join(FIX, 'dcf-prefill-us-golden.json'), 'utf8'))
  const files = readdirSync(join(FIX, 'sec-companyfacts')).filter(f => f.endsWith('.json')).sort()
  assert.equal(files.length, 7)
  const out = {}
  for (const file of files) {
    const cik = file.replace('.json', '')
    const raw = JSON.parse(readFileSync(join(FIX, 'sec-companyfacts', file), 'utf8'))
    out[cik] = {}
    for (const asOf of ['2026-12-19', '2025-06-30']) {
      try { out[cik][asOf] = dcf.collectUsFacts(raw, asOf) } catch (e) { out[cik][asOf] = { error: e.message } }
    }
    out[cik].shares = dcf.secShares(raw.facts.dei)
  }
  out.sic = [7372, 6022, 6211, 6311, 6712, 3674, 9999, null].map(s => [dcf.sicIndustry(s, 'desc'), dcf.sicFinancialKind(s)])
  const order = Object.keys(golden.output)
  const ordered = Object.fromEntries(order.map(k => [k, out[k]]))
  assert.equal(JSON.stringify(ordered), JSON.stringify(golden.output))
})

// ---------------------------------------------------------------- SEC 请求约定

test('SEC User-Agent 只从环境变量读取，缺省报错；网址拼接', () => {
  assert.throws(() => secUserAgent({}), /SEC_USER_AGENT/)
  assert.throws(() => secUserAgent({ SEC_USER_AGENT: '   ' }), /SEC_USER_AGENT/)
  assert.equal(secUserAgent({ SEC_USER_AGENT: 'Bot x@y.invalid' }), 'Bot x@y.invalid')
  assert.equal(padCik(320193), '0000320193')
  assert.equal(padCik('CIK0000320193'), '0000320193')
  assert.equal(companyFactsUrl('320193'), 'https://data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json')
  assert.equal(submissionsUrl(1652044), 'https://data.sec.gov/submissions/CIK0001652044.json')
  assert.equal(dailyFormIndexUrl('2026-12-17'), 'https://www.sec.gov/Archives/edgar/daily-index/2026/QTR4/form.20261217.idx')
  assert.equal(dailyFormIndexUrl('2026-03-31'), 'https://www.sec.gov/Archives/edgar/daily-index/2026/QTR1/form.20260331.idx')
  assert.equal(filingFolderUrl('0000320193', '0000320193-26-000010'), 'https://www.sec.gov/Archives/edgar/data/320193/000032019326000010')
  assert.equal(isShellSic(6770), true)
  assert.equal(isShellSic('6770'), true)
  assert.equal(isShellSic(6798), false)
})

/** 假时钟 + 假 fetch：responses 为 [{ status, body, headers }] 队列（按 URL） */
function harness(script, { frozenClock = false } = {}) {
  let clock = 0
  const calls = [], sleeps = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, at: clock, ua: init.headers['User-Agent'] })
    const queue = script[url] ?? []
    const r = queue.length > 1 ? queue.shift() : queue[0] ?? { status: 404, body: '' }
    return new Response(r.body ?? '', { status: r.status, headers: r.headers ?? {} })
  }
  const sleepImpl = async ms => { sleeps.push(ms); if (!frozenClock) clock += ms }
  const sec = createSecFetcher({ userAgent: 'Bot x@y.invalid', fetchImpl, sleepImpl, now: () => clock })
  return { sec, calls, sleeps, clock: () => clock }
}

test('SEC 请求器：全局 5 次/秒节流（并发调用也排队），只允许 SEC 域名', async () => {
  const urls = Array.from({ length: 6 }, (_, i) => `https://data.sec.gov/x${i}.json`)
  // 并发发起：时钟不动时，第 n 个调用排到 n × 200 ms 之后
  const { sec, calls, sleeps } = harness(Object.fromEntries(urls.map(u => [u, [{ status: 200, body: '{"ok":1}' }]])), { frozenClock: true })
  const res = await Promise.all(urls.map(u => sec.json(u)))
  assert.deepEqual(res.map(r => r.ok), [1, 1, 1, 1, 1, 1])
  assert.deepEqual(sleeps, [200, 400, 600, 800, 1000])
  // 依次发起：时钟随等待前进，两次请求间隔 200 ms
  const seq = harness(Object.fromEntries(urls.map(u => [u, [{ status: 200, body: '{}' }]])))
  for (const u of urls) await seq.sec.json(u)
  assert.deepEqual(seq.calls.map(c => c.at), [0, 200, 400, 600, 800, 1000])
  assert.equal(calls[0].ua, 'Bot x@y.invalid')
  assert.equal(sec.stats.requests, 6)
  await assert.rejects(sec.json('https://query1.finance.yahoo.com/v8/x'), /只允许请求 SEC 官方域名/)
  assert.throws(() => createSecFetcher({}), /userAgent/)
})

test('SEC 请求器：429 按 Retry-After 退避，没有就 2、4、8 秒；单 URL 最多重试 3 次', async () => {
  const u = 'https://data.sec.gov/a.json'
  const h1 = harness({ [u]: [{ status: 429, headers: { 'Retry-After': '7' } }, { status: 200, body: '{"v":2}' }] })
  assert.deepEqual(await h1.sec.json(u), { v: 2 })
  assert.ok(h1.sleeps.includes(7000))
  assert.equal(h1.sec.stats.status429, 1)

  const h2 = harness({ [u]: [{ status: 429 }, { status: 429 }, { status: 429 }, { status: 429 }] })
  await assert.rejects(h2.sec.json(u), err => err.status === 429)
  assert.equal(h2.calls.length, 4)
  assert.deepEqual(h2.sleeps.filter(ms => ms >= 2000), [2000, 4000, 8000])
  assert.equal(retryAfterMs('Thu, 01 Jan 1970 00:00:05 GMT', 0), 5000)
  assert.equal(retryAfterMs('bogus'), null)
})

test('SEC 请求器：403 立即停止，之后的请求不再发出；404 可按需返回 null', async () => {
  const a = 'https://www.sec.gov/a.idx', b = 'https://www.sec.gov/b.idx', c = 'https://www.sec.gov/c.idx'
  const h = harness({ [a]: [{ status: 404 }], [b]: [{ status: 403 }], [c]: [{ status: 200, body: 'x' }] })
  assert.equal(await h.sec.text(a, { allow404: true }), null)
  await assert.rejects(h.sec.text(a), err => err.status === 404)
  await assert.rejects(h.sec.text(b), SecStopError)
  await assert.rejects(h.sec.text(c), SecStopError)
  assert.equal(h.calls.filter(x => x.url === c).length, 0)
  assert.ok(h.sec.stopped instanceof SecStopError)
})

test('SEC 请求器：missing403 的 403 不闩死，后续请求还能发', async () => {
  const missing = 'https://www.sec.gov/missing.idx', next = 'https://www.sec.gov/next.idx'
  const h = harness({ [missing]: [{ status: 403 }], [next]: [{ status: 200, body: 'ok' }] })
  await assert.rejects(h.sec.text(missing, { allow404: true, missing403: true }), err => err.status === 403)
  assert.equal(h.sec.stopped, null)
  assert.equal(await h.sec.text(next), 'ok')
})

test('SEC 请求器：超时覆盖到读完响应体——响应体卡住按超时重试，不会无限挂起', async () => {
  const url = 'https://data.sec.gov/api/xbrl/companyfacts/CIK0000000001.json'
  let calls = 0
  const fetchImpl = async (_u, init) => {
    calls++
    if (calls === 1) {
      // 响应头已到、响应体永远不来，直到请求被中止
      const body = new ReadableStream({ start(ctrl) { init.signal.addEventListener('abort', () => ctrl.error(new DOMException('aborted', 'AbortError'))) } })
      return new Response(body, { status: 200 })
    }
    return new Response('{"ok":true}', { status: 200 })
  }
  const sleeps = []
  const sec = createSecFetcher({ userAgent: 'test', fetchImpl, sleepImpl: async ms => { sleeps.push(ms) }, now: () => 0, timeoutMs: 50 })
  assert.deepEqual(await sec.json(url), { ok: true })
  assert.equal(calls, 2)
  assert.equal(sec.stats.retries, 1)
})

// ---------------------------------------------------------------- 契约：types.ts 与 fields.mjs 键名一致

const typesSource = readFileSync(join(ROOT, 'src/features/screener/types.ts'), 'utf8')
const tsArray = name => {
  const body = typesSource.match(new RegExp(`export const ${name} = \\[([\\s\\S]*?)\\] as const`))?.[1]
  assert.ok(body, `types.ts 里找不到 ${name}`)
  return [...body.matchAll(/'([A-Za-z0-9]+)'/g)].map(m => m[1])
}

test('契约：types.ts 与 fields.mjs 的指标键、旗标位、schema 一致', () => {
  assert.deepEqual(tsArray('MVP_METRIC_KEYS'), [...MVP_METRIC_KEYS])
  assert.deepEqual(tsArray('VALUATION_METRIC_KEYS'), [...VALUATION_METRIC_KEYS])
  const flagBody = typesSource.match(/export const SCREENER_FLAG = \{([\s\S]*?)\} as const/)[1]
  const tsFlags = Object.fromEntries([...flagBody.matchAll(/([A-Z_]+):\s*(\d+)/g)].map(m => [m[1], Number(m[2])]))
  assert.deepEqual(tsFlags, { ...FLAG })
  for (const s of Object.values(SCHEMA)) assert.ok(typesSource.includes(`'${s}'`), `types.ts 缺 schema ${s}`)
  assert.equal(new Set([...MVP_METRIC_KEYS, ...VALUATION_METRIC_KEYS]).size, MVP_METRIC_KEYS.length + VALUATION_METRIC_KEYS.length)
  // 估值列以美元计：不另设 mcapUsd
  assert.equal(VALUATION_METRIC_KEYS.includes('mcapUsd'), false)
  // 冻结表每项都写明公式、报告日、汇率日、缺项行为
  for (const f of MVP_FIELDS) for (const k of ['label', 'unit', 'kind', 'formula', 'reportDate', 'fxDate', 'missing']) assert.ok(f[k], `${f.key} 缺 ${k}`)
})

test('口径：同一期间多条事实的取值顺序（filed 最新 → /A 优先 → accession 降序 → 先出现）', () => {
  const rows = [
    { val: 1, filed: '2026-05-01', form: '10-Q', accn: '0000000001-26-000001' },
    { val: 2, filed: '2026-05-02', form: '10-Q', accn: '0000000001-26-000002' },
    { val: 3, filed: '2026-05-02', form: '10-Q/A', accn: '0000000001-26-000001' },
    { val: 4, filed: '2026-05-02', form: '10-Q/A', accn: '0000000001-26-000003' },
    { val: 5, filed: '2026-05-02', form: '10-Q/A', accn: '0000000001-26-000003' },
  ]
  assert.deepEqual([...rows].sort(compareFactPriority).map(r => r.val), [4, 5, 3, 2, 1])
  assert.equal(isReportForm('10-Q/A'), true)
  assert.equal(isReportForm('10-KT'), true)
  assert.equal(isReportForm('8-K'), false)
  assert.equal(SIC_SECTORS[sicSector(7372)], '信息技术')
  assert.equal(SIC_SECTORS[sicSector(6022)], '金融')
  assert.equal(SIC_SECTORS[sicSector(2834)], '医疗健康')
  assert.equal(SIC_SECTORS[sicSector(6798)], '房地产')
  assert.equal(SIC_SECTORS[sicSector(6770)], '其他与未分类')
  assert.equal(SIC_SECTORS[sicSector(null)], '其他与未分类')
})

// ---------------------------------------------------------------- 估值参考实现（异币种数值夹具）

const close = (a, b, label) => {
  if (a == null || b == null) return assert.equal(a, b, label)
  assert.ok(Math.abs(a - b) <= Math.abs(b) * 1e-12, `${label}: ${a} ≠ ${b}`)
}

test('估值夹具：发行人市值规则 1～6 与倍数（美元口径、只换算一次、与主证券无关）', () => {
  const fixture = JSON.parse(readFileSync(join(FIX, 'valuation-cases.json'), 'utf8'))
  for (const c of fixture.cases) {
    const fx = { ...fixture.fxUsd }
    for (const k of c.fxOmit ?? []) delete fx[k]
    const fxUsd = ccy => fx[ccy] ?? null
    const quotes = new Map(Object.entries(c.quotes))
    const run = securities => issuerMarketCapUsd(securities, quotes, fxUsd, c.quoteDate)
    const base = run(c.securities)
    close(base.value, c.expect.mcap, `${c.name} mcap`)
    assert.equal(base.reason, c.expect.reason, `${c.name} reason`)
    for (const variant of c.variants ?? []) {
      const flipped = c.securities.map(s => ({ ...s, primary: s.id === variant.primary }))
      close(run(flipped).value, c.expect.mcap, `${c.name} 主证券换成 ${variant.primary}`)
    }
    if (c.expect.metrics) {
      const m = valuationMetrics(c.fundamentals, base.value, fxUsd, c.primaryQuote ? c.quotes[c.primaryQuote] : null)
      for (const [k, want] of Object.entries(c.expect.metrics)) close(m[k], want, `${c.name} ${k}`)
      for (const [k, wrong] of Object.entries(c.expect.notEqual ?? {})) assert.ok(Math.abs(m[k] - wrong) > 1, `${c.name} ${k} 不应等于重复换算或未换算的 ${wrong}`)
    }
  }
})

// ---------------------------------------------------------------- 外壳登记

test('外壳：screener/us-fundamentals.json 的 asOf 取 edgarCutoff，覆盖率不足记 partial', () => {
  const spec = specFor('public/data/screener/us-fundamentals.json')
  assert.equal(spec.frequency, 'daily')
  assert.equal(spec.expectedLagDays, 4)
  const body = { schema: SCHEMA.fundamentals, market: 'us', edgarCutoff: '2026-12-17', universe: { total: 10, withFinancials: 9, rules: [], coverageLabel: 'full' }, coverage: {}, sectors: [], sectorScheme: 'sic-major', rows: {} }
  const env = envelopeFor('screener/us-fundamentals.json', body, { generatedAt: '2026-12-18T09:00:00.000Z' })
  assert.equal(env.asOf, '2026-12-17')
  assert.equal(env.status, 'complete')
  assert.equal(env.schema, SCHEMA.fundamentals)
  assert.equal(envelopeFor('screener/us-fundamentals.json', { ...body, universe: { ...body.universe, withFinancials: 8 } }).status, 'partial')
  assert.equal(envelopeFor('screener/us-securities.json', { schema: SCHEMA.securities, edgarCutoff: '2026-12-17', rows: {} }).asOf, '2026-12-17')
})
