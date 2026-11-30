import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ALL_KINDS, archiveFile, checkPoolBody, createPoolLoader, poolUrl, readPoolArchive, writePoolArchive } from './lib/em-pools.mjs'
import { archivePools } from './em-pools-archive.mjs'
import { EM_PUSH2EX_UT } from './lib/eastmoney.mjs'

const DATE = '2026-11-30'
const body = (rows = [{ c: '600000', n: '浦发银行' }], qdate = 20261130) => ({ rc: 0, data: { tc: rows.length, qdate, pool: rows } })
const tmp = () => mkdtempSync(join(tmpdir(), 'em-pools-'))

test('poolUrl：固定 ut 来自 eastmoney.mjs，各池用自己的排序列', () => {
  const zt = new URL(poolUrl('zt', DATE))
  assert.equal(zt.pathname, '/getTopicZTPool')
  assert.equal(zt.searchParams.get('ut'), EM_PUSH2EX_UT)
  assert.equal(zt.searchParams.get('date'), '20261130')
  assert.equal(new URL(poolUrl('yzt', DATE)).searchParams.get('sort'), 'zs:desc')
  assert.equal(new URL(poolUrl('cx', DATE)).searchParams.get('sort'), 'ods:asc')
  assert.throws(() => poolUrl('xx', DATE), /未知股池/)
})

test('checkPoolBody：rc、日期、条数三项校验', () => {
  assert.doesNotThrow(() => checkPoolBody(body(), DATE))
  assert.doesNotThrow(() => checkPoolBody(body([]), DATE)) // 跌停池可以为空
  assert.throws(() => checkPoolBody({ rc: 102, data: null }, DATE, 'zt'), /涨停池返回异常/)
  assert.throws(() => checkPoolBody(body(undefined, 20261127), DATE), /日期不符/)
  // 排序列不对时东财返回空池但 tc 仍有值
  assert.throws(() => checkPoolBody({ rc: 0, data: { tc: 417, qdate: 20261130, pool: [] } }, DATE, 'yzt'), /昨日涨停池条数不符/)
})

test('存档：合并写入，五个池齐了才算 complete', () => {
  const root = tmp()
  let a = writePoolArchive(DATE, { zt: { body: body() } }, { root })
  assert.equal(a.complete, false)
  assert.deepEqual(Object.keys(a.pools), ['zt'])
  a = writePoolArchive(DATE, Object.fromEntries(ALL_KINDS.filter(k => k !== 'zt').map(k => [k, { body: body([]) }])), { root })
  assert.equal(a.complete, true)
  assert.deepEqual(Object.keys(a.pools), ALL_KINDS)
  assert.equal(readPoolArchive(DATE, { root }).pools.zt.body.data.pool[0].c, '600000')
  assert.equal(readPoolArchive('2026-11-27', { root }), null)
})

test('createPoolLoader：先读存档，缺的现取并补写；同一池只请求一次', async () => {
  const root = tmp()
  writePoolArchive(DATE, { zt: { body: body() } }, { root })
  const calls = []
  const get = async (url) => { calls.push(new URL(url).pathname); return body([{ c: '000001', n: '平安银行' }]) }
  const load = createPoolLoader({ date: DATE, get, root })
  assert.equal((await load('zt')).data.pool[0].c, '600000')
  assert.equal((await load('zb')).data.pool[0].c, '000001')
  assert.equal((await load('zb')).data.pool[0].c, '000001')
  assert.deepEqual(calls, ['/getTopicZBPool'])
  assert.deepEqual(load.origins, { zt: 'archive', zb: 'live' })
  assert.ok(JSON.parse(readFileSync(archiveFile(DATE, root), 'utf8')).pools.zb)
})

test('createPoolLoader：现取的数据校验不过时抛错且不写存档', async () => {
  const root = tmp()
  const load = createPoolLoader({ date: DATE, get: async () => body(undefined, 20261127), root })
  await assert.rejects(load('zt'), /日期不符/)
  assert.equal(readPoolArchive(DATE, { root }), null)
  await assert.rejects(createPoolLoader({ date: DATE, root })('zt'), /没有 2026-11-30 的存档/)
})

test('archivePools：只补缺的池，失败的池单列', async () => {
  const root = tmp()
  writePoolArchive(DATE, { zt: { body: body() } }, { root })
  const get = async (url) => (url.includes('getTopicCXPool') ? { rc: 0, data: { tc: 3, qdate: 20261130, pool: [] } } : body([]))
  const r = await archivePools({ date: DATE, root, get })
  assert.deepEqual(r.fetched, ['zb', 'dt', 'yzt'])
  assert.deepEqual(r.failed.map(f => f.kind), ['cx'])
  assert.equal(r.complete, false)
})
