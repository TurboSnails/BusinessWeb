import assert from 'node:assert/strict'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BROAD_ETFS, BROAD_OUT, broadComplete, broadItem } from './research/etf-strategy-oos/broad.mjs'

// 造一段先跌后涨的日线：牛市里应出现金叉并持有；熊市（bull 全 false）不开仓
function bars(n = 200) {
  const out = []
  for (let i = 0; i < n; i++) {
    const d = new Date(Date.UTC(2026, 0, 1) + i * 864e5).toISOString().slice(0, 10)
    const close = i < 150 ? 10 - i * 0.02 : 7 + (i - 150) * 0.1
    out.push({ date: d, open: close, high: close, low: close, close })
  }
  return out
}

test('宽基 ETF：4 只固定名单；牛市里金叉后持有，熊市不开新仓', () => {
  assert.deepEqual(BROAD_ETFS.map((e) => e.code), ['510300', '510500', '512100', '159915'])
  const b = bars()
  const bull = new Map(b.map((x) => [x.date, true]))
  const bear = new Map(b.map((x) => [x.date, false]))
  const on = broadItem(BROAD_ETFS[1], b, bull)
  assert.equal(on.holding, true)
  assert.equal(on.lastSignal.side, 'buy')
  assert.equal(on.date, b.at(-1).date)
  assert.equal(on.index, '中证 500')
  const off = broadItem(BROAD_ETFS[1], b, bear)
  assert.equal(off.holding, false)
  assert.equal(off.lastSignal, null)
})

test('判断四宽基是否可跳过必须核对日期、名单、每只收盘、信号与完整性', () => {
  const day = '2026-12-30'
  const items = BROAD_ETFS.map(e => ({ ...e, date: day, close: 1, holding: false, pending: null }))
  const f = { asOf: day, status: 'complete', hs300Bull: false, items, missing: [] }
  assert.ok(broadComplete(f, day))
  for (const bad of [null, { ...f, asOf: '2026-12-29' }, { ...f, status: 'partial' },
    { ...f, missing: ['510300'] }, { ...f, items: items.slice(1) }, { ...f, items: [...items.slice(1), items[1]] }]) {
    assert.equal(broadComplete(bad, day), false)
  }
  for (const bad of [{ date: '2026-12-29' }, { close: 0 }, { pending: 'buy' }, { holding: null }]) {
    assert.equal(broadComplete({ ...f, items: [{ ...items[0], ...bad }, ...items.slice(1)] }, day), false)
  }
})

test('大名单已齐仍补四宽基，基准迟到或缺单只时失败且不覆盖旧文件，补齐后免取数', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'etf-snapshot-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const archive = join(cwd, 'data-raw/etf-timing-shadow')
  mkdirSync(archive, { recursive: true })
  mkdirSync(join(cwd, 'public/data'), { recursive: true })
  const output = join(cwd, BROAD_OUT)
  const day = '2026-12-30'
  const previous = JSON.stringify({ asOf: '2026-12-29' })
  writeFileSync(output, previous)
  writeFileSync(join(archive, day + '.json'), JSON.stringify({ asOf: day, missing: [] }))
  // 在隔离目录执行实际采集入口，模拟收盘后、跨午夜和同日重试。
  const setup = join(cwd, 'fixture.mjs')
  writeFileSync(setup, `
    const RealDate = Date
    const time = Date.parse(process.env.NOW)
    globalThis.Date = class extends RealDate {
      constructor(...a) { super(...(a.length ? a : [time])) }
      static now() { return time }
    }
    globalThis.setTimeout = fn => fn()
    globalThis.fetch = async url => {
      if (process.env.MODE === 'skip') process.exit(88)
      if (!url.includes('fqkline')) throw new Error('offline')
      const [sym,,from] = new URL(url).searchParams.get('param').split(',')
      const last = process.env.MODE === sym ? '2026-12-29' : '2026-12-30'
      const bars = from !== '2026-01-01' ? [] : Array.from({length:165}, (_,i) =>
        [new Date(Date.parse(last) - (164-i)*86400000).toISOString().slice(0,10), '2.000','2.000','2.000','2.000'])
      return Response.json({data:{[sym]:{day:bars,qfqday:bars}}})
    }
  `)
  const run = (mode, status, now = '2026-12-30T10:00Z') => {
    const script = fileURLToPath(new URL('./research/etf-strategy-oos/shadow.mjs', import.meta.url))
    const result = spawnSync(process.execPath, ['--import', setup, script], {
      cwd, encoding: 'utf8', timeout: 15000,
      env: { ...process.env, PATCH_SHADOW_ASOF: '', SKIP_IF_COMPLETE: '1', BROAD_ONLY: '', NOW: now, MODE: mode },
    })
    assert.equal(result.status, status, result.stdout + result.stderr)
  }
  run('sh510880', 3)
  assert.equal(readFileSync(output, 'utf8'), previous)
  run('sh510500', 3)
  assert.equal(readFileSync(output, 'utf8'), previous)
  run('complete', 0)
  assert.ok(broadComplete(JSON.parse(readFileSync(output, 'utf8')), day))
  run('skip', 0, '2026-12-30T18:00Z')
})
