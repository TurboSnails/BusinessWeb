// 市场周期、国家队、公司参考 / 证券主数据、指数 ETF 目录、评级复盘的外壳规则（scripts/lib/dataset-specs/cycle-reference.mjs）。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unwrapDataset } from './lib/dataset-envelope.mjs'
import { envelopeFor, serializeDataset, specFor } from './lib/dataset-specs.mjs'
import { inputHash } from './market-cycle-report.mjs'
import { writeAtomic } from './market-cycle-auto.mjs'

const NOW = '2026-11-30T18:51:03.625Z'

test('市场周期：数据日取载荷里的观测日，生产脚本自报的失败记 partial', () => {
  const price = { schemaVersion: 1, generatedAt: NOW, warnings: [], markets: {
    csi300: { week: [{ date: '2026-11-27', close: 1, volume: 1 }], month: [], source: 'https://web.ifzq.gtimg.cn/x', fetchedAt: NOW },
    spx: { week: [{ date: '2026-11-28', close: 1, volume: 1 }], month: [], source: 'https://query1.finance.yahoo.com/y', fetchedAt: NOW },
  } }
  const env = envelopeFor('market-cycle.json', price)
  assert.equal(env.asOf, '2026-11-28')
  assert.equal(env.generatedAt, NOW)
  assert.equal(env.status, 'complete')
  assert.deepEqual(env.source.map(s => s.id), ['csi300', 'spx'])
  assert.equal(envelopeFor('market-cycle.json', { ...price, warnings: ['hsi: 取数失败，保留旧快照及原日期'] }).status, 'partial')

  const auto = { schemaVersion: 1, generatedAt: NOW, issues: ['margin: fetch failed'], facts: [
    { observationDate: '2026-11-26', source: 'https://a.example/x', fetchedAt: NOW },
    { observationDate: '2026-11-27', source: 'https://a.example/y', fetchedAt: '2026-11-29T00:00:00Z' },
  ] }
  const autoEnv = envelopeFor('market-cycle-auto.json', auto)
  assert.equal(autoEnv.asOf, '2026-11-27')
  assert.equal(autoEnv.status, 'partial')
  assert.deepEqual(autoEnv.source, [{ id: 'a.example', url: 'https://a.example', fetchedAt: NOW }])

  // 周报：输入自带的问题不算周报本身 partial；读不到输入、采集脚本整体失败才算
  const report = { schemaVersion: 1, generatedAt: NOW, issues: ['spx/fwd_pe: 最新观测过期或尚不可得（2026-08-05），不计票'], records: [{ weekEnding: '2026-11-28' }, { weekEnding: '2026-11-21' }] }
  assert.equal(envelopeFor('market-cycle-report.json', report).asOf, '2026-11-28')
  assert.equal(envelopeFor('market-cycle-report.json', report).status, 'complete')
  assert.equal(envelopeFor('market-cycle-report.json', { ...report, issues: ['market-cycle.json: 未能读取合格输入，保留缺失'] }).status, 'partial')
  assert.equal(envelopeFor('market-cycle-report.json', { ...report, issues: ['market-cycle-snapshot.mjs: 退出 1'] }).status, 'partial')

  const universes = { schemaVersion: 1, generatedAt: NOW, universes: { csi300: { date: '2026-11-25', status: 'ok', source: 'https://x', fetchedAt: NOW }, hsi: { status: 'missing' } } }
  assert.equal(envelopeFor('market-cycle-universes.json', universes).asOf, '2026-11-25')
  assert.equal(envelopeFor('market-cycle-universes.json', universes).status, 'partial')
  // 宽度逐期留档：数据日取各指数最后一条观测日，只追加、不判 partial
  const history = { schemaVersion: 1, generatedAt: NOW, startedAt: '2026-10-23', markets: { csi300: [{ observationDate: '2026-11-20' }, { observationDate: '2026-11-26' }], hsi: [{ observationDate: '2026-11-24' }] } }
  const historyEnv = envelopeFor('market-cycle-breadth-history.json', history)
  assert.equal(historyEnv.asOf, '2026-11-26')
  assert.equal(historyEnv.status, 'complete')
  assert.equal(historyEnv.expectedLagDays, 14)
  // 恒生官方月末 PE 归档是冻结种子
  assert.equal(specFor('market-cycle-hk-pe-history.json').frequency, 'static')
})

test('周报输入指纹只取载荷：输入接入外壳前后同一份数据指纹不变', () => {
  const price = { schemaVersion: 1, generatedAt: NOW, markets: { csi300: { week: [{ date: '2026-11-27', close: 1, volume: 1 }], month: [], source: 'https://x', fetchedAt: NOW } }, warnings: [] }
  const legacy = { price, automatic: null, breadth: null, cn: null, us: null }
  const enveloped = { ...legacy, price: envelopeFor('market-cycle.json', price) }
  assert.notDeepEqual(enveloped.price, price)
  assert.equal(inputHash(enveloped), inputHash(legacy))
  // 载荷变了指纹就变
  assert.notEqual(inputHash({ ...legacy, price: { ...price, warnings: ['x'] } }), inputHash(legacy))
})

test('market-cycle-auto 写到任意路径也按发布文件名加外壳，保留一格缩进', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cycle-ref-'))
  try {
    const file = join(dir, 'out.json')
    await writeAtomic(file, { schemaVersion: 1, generatedAt: NOW, facts: [{ observationDate: '2026-11-27', source: 'https://a.example/x', fetchedAt: NOW }], issues: [] })
    const text = readFileSync(file, 'utf8')
    assert.match(text, /^\{\n "schemaVersion": 1,\n "source": \[/)
    const { meta, data } = unwrapDataset(JSON.parse(text))
    assert.equal(meta.asOf, '2026-11-27')
    assert.equal(data.facts.length, 1)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('国家队：映射与数组用 wrapped，对象文件 inline，数据日为报告期', () => {
  for (const f of ['stocks', 'industries', 'top10', 'history']) assert.equal(specFor(`public/data/national-team/${f}.json`).shape, 'wrapped', f)
  for (const f of ['meta', 'changes', 'series', 'etf']) assert.equal(specFor(`public/data/national-team/${f}.json`).shape, 'inline', f)
  // 代码 → 记录的映射包进 data，不会把外壳键混进代码表
  const top10 = envelopeFor('national-team/top10.json', { 600519: [{ rank: 1 }] }, { asOf: '2026-09-30' })
  assert.deepEqual(top10.data, { 600519: [{ rank: 1 }] })
  assert.equal(top10.asOf, '2026-09-30')
  // meta.json 自带北京时间 generatedAt，外壳沿用（页面按北京时间显示）
  const meta = envelopeFor('national-team/meta.json', { generatedAt: '2026-11-30T20:01:55.728+08:00', reportDate: '2026-09-30', periods: [] })
  assert.equal(meta.generatedAt, '2026-11-30T20:01:55.728+08:00')
  assert.equal(meta.asOf, '2026-09-30')
  assert.equal(envelopeFor('national-team/series.json', { periods: ['2026-06-30', '2026-09-30'] }).asOf, '2026-09-30')
  assert.equal(envelopeFor('national-team/etf.json', { meta: { latestDate: '2025-12-31' }, etfs: [] }).asOf, '2025-12-31')
})

test('公司参考数据与证券主数据：数据日取所依据的行情日，排版保持一行一条', () => {
  const refs = { version: 1, items: { 'us:AAA': { n: 'A', q: { price: 1, priceDate: '2026-11-27' } }, 'cn:000001': { n: 'B' } } }
  const env = envelopeFor('company-refs.json', refs)
  assert.equal(env.asOf, '2026-11-27')
  const text = serializeDataset('company-refs.json', env)
  assert.match(text, /"items":\{\n"us:AAA":\{.*\},\n"cn:000001":\{"n":"B"\}\n\}\}\n$/)
  assert.deepEqual(JSON.parse(text), env)

  const master = { schemaVersion: 1, description: 'd', sources: ['public/research/data-refresh-2026-11-29/tencent-quotes.json'], counts: {}, unresolved: {}, records: [{ id: 'A' }, { id: 'B' }] }
  const masterEnv = envelopeFor('security-master.json', master)
  assert.equal(masterEnv.asOf, '2026-11-29')
  assert.match(serializeDataset('security-master.json', masterEnv), /"records":\[\n\{"id":"A"\},\n\{"id":"B"\}\n\]\}\n$/)

  const catalog = { schemaVersion: 1, scope: 's', relations: [{ verifiedAt: '2026-11-16', evidenceUrl: 'https://www.sse.com.cn/a' }, { verifiedAt: '2026-10-01', evidenceUrl: 'https://www.sse.com.cn/b' }] }
  const catalogEnv = envelopeFor('index-etf-catalog.json', catalog)
  assert.equal(catalogEnv.asOf, '2026-11-16')
  assert.deepEqual(catalogEnv.source.map(s => s.id), ['www.sse.com.cn'])
})
