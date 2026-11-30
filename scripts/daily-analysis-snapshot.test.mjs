import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { updateDailyArchive } from './daily-analysis-snapshot.mjs'
import { latestPath, syncLatest } from './lib/daily-analysis-archive.mjs'

const now = new Date('2026-10-12T08:00:00Z')
const snapshot = (date, extra = {}) => ({ schemaVersion: 1, dataDate: date, fetchedAt: `${date}T08:00:00.000Z`, session: 'closed', sources: [{ id: 'limitUp', status: 'ready' }], upStocks: [{ code: '000001' }], ...extra })

test('收盘快照按真实交易日保存，重复运行不增加重复日期', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'daily-archive-'))
  const file = join(dir, 'daily-analysis.json')
  try {
    await writeFile(file, JSON.stringify({ schemaVersion: 1, snapshots: [snapshot('2026-10-09')] }))
    let previous
    const build = async options => { previous = options.history; return snapshot('2026-10-12') }
    assert.equal((await updateDailyArchive({ file, now, build })).saved, true)
    await updateDailyArchive({ file, now, build })
    const body = JSON.parse(await readFile(file, 'utf8'))
    assert.deepEqual(body.snapshots.map(row => row.dataDate), ['2026-10-12', '2026-10-09'])
    assert.equal(previous.length, 2)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('休市旧日期和盘中数据不伪装为当日收盘快照', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'daily-archive-'))
  const file = join(dir, 'daily-analysis.json')
  try {
    for (const data of [snapshot('2026-10-09'), snapshot('2026-10-12', { session: 'intraday' })]) {
      assert.equal((await updateDailyArchive({ file, now, build: async () => data })).saved, false)
    }
    await assert.rejects(readFile(file), { code: 'ENOENT' })
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('当天较完整的归档不会被后续失败的数据源覆盖', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'daily-archive-'))
  const file = join(dir, 'daily-analysis.json')
  try {
    await writeFile(file, JSON.stringify({ schemaVersion: 1, snapshots: [snapshot('2026-10-12')] }))
    const result = await updateDailyArchive({ file, now, build: async () => snapshot('2026-10-12', { sources: [{ id: 'limitUp', status: 'unavailable' }], upStocks: [] }) })
    assert.equal(result.saved, false)
    const body = JSON.parse(await readFile(file, 'utf8'))
    assert.equal(body.snapshots[0].upStocks.length, 1)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('其他来源恢复也不能覆盖已经取得的涨停股池', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'daily-archive-'))
  const file = join(dir, 'daily-analysis.json')
  try {
    const previous = snapshot('2026-10-12', { sources: [{ id: 'limitUp', status: 'ready' }, { id: 'amountRank', status: 'unavailable' }, { id: 'turnoverRank', status: 'unavailable' }] })
    await writeFile(file, JSON.stringify({ schemaVersion: 1, snapshots: [previous] }))
    const next = snapshot('2026-10-12', { fetchedAt: '2026-10-12T09:10:00.000Z', sources: [{ id: 'limitUp', status: 'unavailable' }, { id: 'amountRank', status: 'ready' }, { id: 'turnoverRank', status: 'ready' }], upStocks: [] })
    assert.equal((await updateDailyArchive({ file, now, build: async () => next })).saved, false)
    assert.equal(JSON.parse(await readFile(file, 'utf8')).snapshots[0].upStocks.length, 1)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('可选情绪数据兼容旧快照，已成功的情绪块不能被失败块覆盖', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'daily-sentiment-'))
  const file = join(dir, 'daily-analysis.json')
  const first = snapshot('2026-10-12')
  const sentiment = { asOf: '2026-10-12', breadth: { status: 'ready', total: 5000 } }
  try {
    await writeFile(file, JSON.stringify({ schemaVersion: 1, snapshots: [first] }))
    const next = { ...first, fetchedAt: '2026-10-12T09:00:00Z', sentiment }
    assert.equal((await updateDailyArchive({ file, now, build: async () => next })).saved, true)
    for (const degraded of [undefined, { ...sentiment, breadth: { status: 'error', reason: 'offline' } }, { ...sentiment, breadth: { status: 'incomplete', reason: 'short' } }]) {
      assert.equal((await updateDailyArchive({ file, now, build: async () => ({ ...next, fetchedAt: '2026-10-12T10:00:00Z', sentiment: degraded }) })).saved, false)
    }
    assert.equal(JSON.parse(await readFile(file, 'utf8')).snapshots[0].sentiment.breadth.total, 5000)
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('保存归档时同时写只含最新快照的 -latest.json，格式与归档相同', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'daily-archive-'))
  const file = join(dir, 'daily-analysis.json')
  try {
    assert.equal(latestPath(file), join(dir, 'daily-analysis-latest.json'))
    await writeFile(file, JSON.stringify({ schemaVersion: 1, snapshots: [snapshot('2026-10-09'), snapshot('2026-10-08')] }))
    assert.equal(await syncLatest(file), '2026-10-09')
    const synced = JSON.parse(await readFile(latestPath(file), 'utf8'))
    assert.deepEqual({ schemaVersion: synced.schemaVersion, snapshots: synced.snapshots }, { schemaVersion: 1, snapshots: [snapshot('2026-10-09')] })
    // 统一外壳与 snapshots 并列：数据日为最新快照日，按 A 股交易日历判断过期
    assert.equal(synced.asOf, '2026-10-09')
    assert.equal(synced.calendar, 'cn')
    assert.equal(synced.frequency, 'daily')
    await updateDailyArchive({ file, now, build: async () => snapshot('2026-10-12') })
    const latest = JSON.parse(await readFile(latestPath(file), 'utf8'))
    assert.equal(latest.schemaVersion, 1)
    assert.deepEqual(latest.snapshots.map(row => row.dataDate), ['2026-10-12'])
    assert.deepEqual(latest.snapshots[0], JSON.parse(await readFile(file, 'utf8')).snapshots[0])
  } finally { await rm(dir, { recursive: true, force: true }) }
})
