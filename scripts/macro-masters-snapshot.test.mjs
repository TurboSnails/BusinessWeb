import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { appendSnapshot, extractReadings, foldRows, updateSnapshot } from './macro-masters-snapshot.mjs'

const files = {
  pub: {
    series: {
      hyDaily: { history: [['2026-11-27', 368], ['2026-11-30', 360], ['2026-12-31', 1]] },
      tenYearDaily: { history: [['2026-11-27', 4.94]] },
      vixDaily: { history: [['2026-11-30', 20], ['2026-12-01', 19.26]] },
      spxFactSetFpe: { history: [['2026-11-13', 18.3], ['2026-11-20', 17.1]] },
      copperGold: { history: [['2026-12-01', 0.001517], ['bad', 1]] },
    },
  },
  macro: {
    series: {
      hy: { latest: { date: '2026-11-28', value: 365 }, history: [] },
      tenYear: { latest: { date: '2026-11-30', value: 4.93 }, history: [] },
      vix: { latest: { date: '2026-12-01', value: 21 }, history: [] },
      corePce: { latest: { date: '2026-10-01', value: 3.26 }, history: [['2026-09-01', 3.14]] },
    },
  },
  slices: { slices: [{ id: 'spx', history: [['2026-11-30', 7344.73], ['2026-12-01', 7404.2]] }] },
  rates: { real: [['2026-11-13', 2.91], ['2026-11-20', 2.77]], latestReal: { date: '2026-11-30', value: 2.78 } },
  posture: { current: { pillars: [{ components: [{ id: 'indpro', value: 1.1896727666, observedOn: '2026-10-01' }, { id: 'curve', value: 0.85, observedOn: '2026-11-01' }] }] } },
}

test('取值与页面同口径：两个来源取观测日更新的，日期相同取美股市场读数；过滤未来日与坏日期', () => {
  const out = extractReadings(files, '2026-12-01')
  assert.deepEqual(out.hySpread, ['2026-11-30', 360])
  assert.deepEqual(out.tenYear, ['2026-11-30', 4.93])
  assert.deepEqual(out.vix, ['2026-12-01', 19.26])
  assert.deepEqual(out.spx, ['2026-12-01', 7404.2])
  assert.deepEqual(out.copperGold, ['2026-12-01', 0.001517])
  assert.deepEqual(out.realYield10, ['2026-11-30', 2.78])
  // 100 / 17.1 − 2.77（按 11-20 向前配对的 TIPS）
  assert.deepEqual(out.erpProxy, ['2026-11-20', 3.08])
  assert.deepEqual(out.indpro6m, ['2026-10-01', 1.19])
  assert.deepEqual(out.curve10y3m, ['2026-11-01', 0.85])
  assert.deepEqual(out.corePce, ['2026-10-01', 3.26])
  assert.equal('wti' in out, false)
})

test('只记变化项；同一天重跑替换当天一行；没有变化不加行；旧行不动', () => {
  const day1 = appendSnapshot(undefined, { a: ['2026-11-01', 1], b: ['2026-11-30', 2] }, '2026-12-01')
  assert.equal(day1.startedOn, '2026-12-01')
  assert.deepEqual(day1.rows, [['2026-12-01', { a: ['2026-11-01', 1], b: ['2026-11-30', 2] }]])

  const day2 = appendSnapshot(day1, { a: ['2026-11-01', 1.1], b: ['2026-12-01', 3] }, '2026-12-02')
  assert.deepEqual(day2.rows[0], day1.rows[0])
  assert.deepEqual(day2.rows[1], ['2026-12-02', { a: ['2026-11-01', 1.1], b: ['2026-12-01', 3] }])

  const rerun = appendSnapshot(day2, { a: ['2026-11-01', 1.1], b: ['2026-12-02', 4] }, '2026-12-02')
  assert.equal(rerun.rows.length, 2)
  assert.deepEqual(rerun.rows[1], ['2026-12-02', { a: ['2026-11-01', 1.1], b: ['2026-12-02', 4] }])

  const quiet = appendSnapshot(rerun, foldRows(rerun.rows), '2026-12-03')
  assert.equal(quiet.rows.length, 2)
  assert.deepEqual(foldRows(quiet.rows), { a: ['2026-11-01', 1.1], b: ['2026-12-02', 4] })
  assert.throws(() => appendSnapshot(quiet, { a: ['2026-11-01', 2] }, '2026-11-30'), /晚于今天/)
})

test('写文件带统一外壳，数据日取最新观测日，每行快照一行', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'macro-masters-history-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const dataDir = `${dir}/`
  await writeFile(join(dir, 'us-market-data.json'), JSON.stringify(files.pub))
  await writeFile(join(dir, 'macro-us.json'), JSON.stringify(files.macro))
  await writeFile(join(dir, 'us-market-slices.json'), JSON.stringify(files.slices))
  await writeFile(join(dir, 'us-equity-bond-spread.json'), JSON.stringify(files.rates))
  await writeFile(join(dir, 'macro-posture.json'), JSON.stringify(files.posture))
  const first = updateSnapshot({ dataDir, today: '2026-12-01' })
  assert.equal(first.written, true)
  const text = await readFile(join(dir, 'macro-masters-history.json'), 'utf8')
  const body = JSON.parse(text)
  assert.equal(body.schemaVersion, 1)
  assert.equal(body.asOf, '2026-12-01')
  assert.equal(body.frequency, 'daily')
  assert.equal(body.rows.length, 1)
  assert.match(text, /\n {4}\["2026-12-01",\{/)
  const again = updateSnapshot({ dataDir, today: '2026-12-01' })
  assert.equal(again.written, false)
})
