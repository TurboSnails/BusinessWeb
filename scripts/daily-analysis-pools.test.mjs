// 每日分析读东财股池存档（TODO 3.5 验收尾巴）：存档里有且校验通过的池不再现取，缺的池才现取；
// 与 market-mood / ths-mood / 开盘啦页签读同一份 data-raw/em-pools/<日期>.json，同日涨停家数一致。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildDailyAnalysis, createPoolSource } from '../server/daily-analysis.mjs'
import { fetchPools } from '../server/daily-backfill.mjs'
import { createPoolLoader, poolUrl, readPoolArchive, writePoolArchive } from './lib/em-pools.mjs'
import { fixtureFetch, pool } from './fixtures/market-sentiment.mjs'

const now = new Date('2026-10-21T08:00:00Z') // 北京 16:00
const date = '2026-10-21'
const zt = [{ c: '600001', n: '股票1', lbc: 1 }, { c: '600002', n: '股票2', lbc: 2 }, { c: '600003', n: '股票3', lbc: 3 }]

async function withArchive(entries, run) {
  const root = mkdtempSync(join(tmpdir(), 'em-pools-da-'))
  try {
    writePoolArchive(date, Object.fromEntries(Object.entries(entries).map(([kind, body]) => [kind, { body }])), { root, now })
    return await run(readPoolArchive(date, { root }), root)
  } finally { rmSync(root, { recursive: true, force: true }) }
}
/** 记录每次股池请求的 fetch */
function countingFetch() {
  const base = fixtureFetch()
  const pools = []
  const fetchImpl = async (url, options) => { if (url.includes('push2ex')) pools.push(new URL(url).pathname.slice(1)); return base(url, options) }
  return { fetchImpl, pools }
}

test('股池地址与存档同一套（em-pools poolUrl）；未登记的接口或排序拒绝', () => {
  const src = createPoolSource(date, null)
  assert.equal(src.poolUrl('getTopicZTPool', 'fbt:asc'), poolUrl('zt', date))
  assert.equal(src.poolUrl('getYesterdayZTPool', 'zs:desc'), poolUrl('yzt', date))
  assert.throws(() => src.poolUrl('getTopicZTPool', 'zdp:desc'), /未登记/)
  assert.equal(src.archived(poolUrl('zt', date)), null)
  assert.equal(src.origins.get(poolUrl('zt', date)), 'live')
})

test('有当日存档时涨停 / 炸板 / 跌停 / 昨日涨停都读存档，不再请求 push2ex；家数等于存档条数并注明出处', () => withArchive({
  zt: pool(zt), zb: pool([{ c: '600000', n: '浦发银行' }]), dt: pool([]), yzt: pool([{ c: '600000', n: '浦发银行', lbc: 2 }]),
}, async (archive, root) => {
  const { fetchImpl, pools } = countingFetch()
  const result = await buildDailyAnalysis({ fetchImpl, now, history: [], poolArchive: archive })
  assert.deepEqual(pools, [])
  assert.equal(result.metrics.ztCount, 3)
  assert.equal(result.metrics.maxBoard, 3)
  assert.equal(result.metrics.ztOpen, 1)
  assert.equal(result.metrics.dtCount, 0)
  const limitUp = result.sources.find(s => s.id === 'limitUp')
  assert.equal(limitUp.status, 'ready')
  assert.equal(limitUp.url, poolUrl('zt', date))
  assert.match(limitUp.note, /data-raw\/em-pools\/2026-10-21\.json/)
  assert.match(result.sentiment.sources.find(s => s.id === 'sentimentYesterday').note, /股池存档/)
  assert.equal(result.sentiment.limitUp.status, 'ready')
  // 与页签脚本的读取器（createPoolLoader）同一份数据：同日涨停家数一致
  const loader = createPoolLoader({ date, root })
  assert.equal((await loader('zt')).data.tc, result.metrics.ztCount)
  assert.equal(loader.origins.zt, 'archive')
}))

test('存档缺的池才现取；日期不符的存档条目不用', () => withArchive({ zt: pool(zt) }, async archive => {
  const { fetchImpl, pools } = countingFetch()
  const result = await buildDailyAnalysis({ fetchImpl, now, history: [], poolArchive: archive })
  assert.deepEqual(pools.sort(), ['getTopicDTPool', 'getTopicZBPool', 'getYesterdayZTPool'])
  assert.equal(result.metrics.ztCount, 3)
  assert.equal(result.sources.find(s => s.id === 'brokenUp').note, '')
  // 存档条目的 qdate 不是今天 → 不用，全部现取
  const stale = pool(zt)
  stale.data.qdate = 20261020
  const other = { ...archive, pools: { zt: { body: stale } } }
  const live = countingFetch()
  const r2 = await buildDailyAnalysis({ fetchImpl: live.fetchImpl, now, history: [], poolArchive: other })
  assert.equal(live.pools.length, 4)
  assert.equal(r2.metrics.ztCount, 1) // 夹具现取的涨停池只有 1 只
}))

test('默认不读存档（Vercel 实时接口、单测照常现取）', async () => {
  const { fetchImpl, pools } = countingFetch()
  await buildDailyAnalysis({ fetchImpl, now, history: [] })
  assert.equal(pools.length, 4)
})

test('回补：有存档的日期读存档，缺的池现取', () => withArchive({ zt: pool(zt), zb: pool([]) }, async archive => {
  const calls = []
  const fetchImpl = async url => { calls.push(String(url)); return new Response(JSON.stringify(pool([]))) }
  const pools = await fetchPools(fetchImpl, date, archive)
  assert.equal(pools.up.length, 3)
  assert.deepEqual(pools.origins, { zt: 'archive', zb: 'archive', dt: 'live' })
  assert.deepEqual(calls, [poolUrl('dt', date)])
}))
