import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { validateCatalog } from './index-etf-catalog.mjs'
import { assertIndexSnapshot } from './lib/index-snapshot-validation.mjs'
const data = JSON.parse(await readFile(new URL('../public/data/index-etf-catalog.json', import.meta.url)))
test('核验目录每条关系都有公开官方证据且不混淆行业指数', () => {
  assert.deepEqual(validateCatalog(data), [])
  assert.equal(data.relations.find(r => r.indexKey === 'csiMedicine').code, '159938')
  const bad = structuredClone(data); bad.relations[0].benchmarkCode = '999999'
  assert.match(validateCatalog(bad).join(','), /不匹配/)
  bad.relations[0].evidenceUrl = 'https://example.com/'
  assert.match(validateCatalog(bad).join(','), /官方/)
  assert.match(validateCatalog({ schemaVersion: 1, relations: [null] }).join(','), /条目无效/)
  const spoof = structuredClone(data); Object.assign(spoof.relations[0], { indexCode: '399001', benchmarkCode: '399001', indexProvider: 'SZSE' }); assert.match(validateCatalog(spoof).join(','), /注册身份/)
  const blankNote = structuredClone(data); Object.assign(blankNote.relations[0], { relationship: 'related_theme', benchmarkCode: '000905', relationNote: '   ' }); assert.match(validateCatalog(blankNote).join(','), /跟踪关系/)
})
const ix = { latest: { date: '2020-02-28', value: 2 }, monthly: [['2020-01-31', 1], ['2020-02-28', 2]], fpe: [] }
test('发布门禁拒绝指数消失、历史缩水和最新日回退', () => {
  const old = { indexes: { x: ix } }
  assert.doesNotThrow(() => assertIndexSnapshot(structuredClone(old), old))
  assert.throws(() => assertIndexSnapshot({ indexes: { y: ix } }, old), /消失/)
  assert.throws(() => assertIndexSnapshot({ indexes: { x: { ...ix, monthly: ix.monthly.slice(1) } } }, old), /退化/)
  assert.throws(() => assertIndexSnapshot({ indexes: { x: { ...ix, latest: { date: '2019-01-01', value: 2 } } } }, old), /回退/)
})
test('发布门禁拒绝无效、重复乱序价格与非有限值', () => {
  assert.throws(() => assertIndexSnapshot({ indexes: { x: { ...ix, monthly: [['2020-01-31', NaN]] } } }), /无效/)
  assert.throws(() => assertIndexSnapshot({ indexes: { x: { ...ix, monthly: [...ix.monthly].reverse() } } }), /无效/)
})

test('门禁拒绝非法日历日与截止日之后观测', () => {
  assert.throws(() => assertIndexSnapshot({ indexes: { x: { ...ix, monthly: [['2020-02-30', 1]] } } }, null, '2020-03-01'), /无效/)
  assert.throws(() => assertIndexSnapshot({ indexes: { x: ix } }, null, '2020-02-20'), /无效/)
})


test('自动更新拒绝中间历史改写，人工导入可明确修订但仍受日期门禁', () => {
  const threeMonths = { latest: { date: '2020-03-31', value: 3 }, monthly: [['2020-01-31', 1], ['2020-02-28', 2], ['2020-03-31', 3]], fpe: [] }
  const old = { generatedAt: '2020-03-31', indexes: { x: threeMonths } }
  const changed = { generatedAt: '2020-03-31', indexes: { x: { ...threeMonths, monthly: [['2020-01-31', 1], ['2020-02-15', 99], ['2020-03-31', 3]] } } }
  assert.throws(() => assertIndexSnapshot(changed, old, '2020-04-01'), /改写/)
  assert.doesNotThrow(() => assertIndexSnapshot(changed, old, '2020-04-01', { allowHistoryRewrite: true }))
  assert.throws(() => assertIndexSnapshot({ generatedAt: '2020-03-31', indexes: { x: { ...threeMonths, fpe: [['2020-04-01', 20]] } } }, old, '2020-03-20', { allowHistoryRewrite: true }), /无效/)
})

test('当月未收盘 K 线与末尾最新价可被自动更新替换，已收盘月份仍受保护', () => {
  const mk = (monthly, last) => ({ generatedAt: last, indexes: { x: { latest: { date: last, value: monthly.at(-1)[1] }, monthly, fpe: [] } } })
  // 雅虎港股月线：11 月 K 线标成 10-31，末尾追加 11-17 最新价；次日两者都变
  const old = mk([['2026-09-30', 1], ['2026-10-31', 23637.6], ['2026-11-17', 23571.61]], '2026-11-17')
  const next = mk([['2026-09-30', 1], ['2026-10-31', 23753.84], ['2026-11-18', 23250.76]], '2026-11-18')
  assert.doesNotThrow(() => assertIndexSnapshot(next, old, '2026-11-18'))
  // 已收盘的 9 月被改写仍拒绝
  const bad = mk([['2026-09-30', 2], ['2026-10-31', 23753.84], ['2026-11-18', 23250.76]], '2026-11-18')
  assert.throws(() => assertIndexSnapshot(bad, old, '2026-11-18'), /改写/)
  // 末尾日期不能回退
  assert.throws(() => assertIndexSnapshot(mk([['2026-09-30', 1], ['2026-10-31', 23753.84]], '2026-10-31'), old, '2026-11-18'), /退化/)
})

test('按周取点的参考 PE 末尾点可滚动替换，更早的点仍受保护', () => {
  const mk = (points, last) => ({ generatedAt: last, indexes: { x: { latest: { date: last, value: 1 }, monthly: [['2026-10-30', 1], [last, 1]], fpe: [], ref: { source: 's', points } } } })
  const old = mk([['2026-11-13', 13.07], ['2026-11-16', 13.05]], '2026-11-16')
  assert.doesNotThrow(() => assertIndexSnapshot(mk([['2026-11-13', 13.07], ['2026-11-17', 13.05]], '2026-11-17'), old, '2026-11-17'))
  assert.throws(() => assertIndexSnapshot(mk([['2026-11-13', 13.5], ['2026-11-17', 13.05]], '2026-11-17'), old, '2026-11-17'), /改写/)
})

test('发布目录与原始证据逐项一致，每个已登记指数都能查到直接跟踪产品', async () => {
  const raw = JSON.parse(await readFile(new URL('../data-raw/index-catalog/etf-evidence.json', import.meta.url)))
  const registry = JSON.parse(await readFile(new URL('../src/features/index-catalog/registry.json', import.meta.url)))
  assert.deepEqual(data.relations, raw.relations.sort((a, b) => a.code.localeCompare(b.code)))
  assert.equal(data.scope, raw.scope)
  const direct = data.relations.filter(r => r.relationship === 'tracks')
  assert.deepEqual(new Set(direct.map(r => r.indexKey)), new Set(Object.keys(registry)))
  for (const code of ['510210', '510760']) {
    assert.ok(direct.some(r => r.code === code && r.indexKey === 'sse' && r.indexCode === '000001' && r.indexProvider === 'SSE'))
  }
})

test('同一产品不能同时直接跟踪两个指数，关联主题须另行说明', () => {
  const first = data.relations.find(r => r.indexKey === 'csi300')
  const other = { ...data.relations.find(r => r.indexKey === 'csi500'), code: first.code, exchange: first.exchange }
  assert.match(validateCatalog({ ...data, relations: [first, other] }).join(','), /重复/)
  const theme = { ...other, relationship: 'related_theme', benchmarkCode: first.indexCode, benchmarkName: first.indexName, relationNote: '同属宽基，样本不同' }
  assert.deepEqual(validateCatalog({ ...data, relations: [first, theme] }), [])
})
