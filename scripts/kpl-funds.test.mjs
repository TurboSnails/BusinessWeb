// 虚构响应验证字段、日期与发布门禁，不把测试数据当公开快照。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { checkKplFundsAvailability } from './check-workflow-outputs.mjs'
import { buildSnapshot, collectionWindow, numberOrNull, parseHistory, parseRanking, validDate } from './kpl-funds-lib.mjs'
const date = '2026-11-17'
const history = { rc: 0, data: { klines: ['2026-11-16,0,,,0,0,999', `${date},-300,100,200,-100,-200,999`] } }
const rank = (n, sign, industry = false) => ({ rc: 0, data: { total: 5000, diff: Array.from({ length: n }, (_, i) => ({ f12: industry ? `BK${String(i).padStart(4, '0')}` : String(i + 1).padStart(6, '0'), f14: '样本', f62: sign * (n - i) * 1e8, f3: '', f184: null, f66: '-100', f72: '200', f6: '-', f100: null })) } })
const raw = () => ({ history: structuredClone(history), stockIn: rank(30, 1), stockOut: rank(30, -1), industryIn: rank(15, 1, true), industryOut: rank(15, -1, true) })
test('缺值不是零，零仍保留', () => {
  for (const x of [null, undefined, '', ' ', '-', '--', false, [], Infinity]) assert.equal(numberOrNull(x), null)
  assert.equal(numberOrNull('0'), 0)
})
test('日期合法性与北京交易日 15:10 门禁', () => {
  for (const d of ['2026-02-30', '2026-13-01', '', null]) assert.equal(validDate(d), false)
  assert.equal(collectionWindow(new Date('2026-11-17T07:09:59Z')).ready, false)
  assert.equal(collectionWindow(new Date('2026-11-17T07:10:00Z')).ready, true)
  assert.equal(collectionWindow(new Date('2026-11-17T16:00:00Z')).date, date)
  assert.equal(collectionWindow(new Date('2026-11-21T08:00:00Z')).ready, false)
  assert.equal(collectionWindow(new Date('2026-10-01T08:00:00Z')).ready, false)
})
test('fflow 按字段顺序映射，金额为元，f57 不参与计算', () => {
  const rows = parseHistory(history, date)
  assert.deepEqual(rows[1], { date, main: -300, small: 100, medium: 200, large: -100, superLarge: -200 })
  assert.equal(rows[0].small, null)
  assert.throws(() => parseHistory(history, '2026-11-18'))
  assert.throws(() => parseHistory({ rc: 0, data: { klines: [`${date},-301,100,200,-1,-2`] } }, date))
  for (const d of ['2026-02-30', '2026-11-21', date]) {
    const body = structuredClone(history)
    body.data.klines.unshift(`${d},0,0,0,0,0`)
    assert.throws(() => parseHistory(body, date))
  }
})
test('clist 字段映射；方向、排序、重复、缺条、缺主力一律拒绝', () => {
  const body = rank(30, 1)
  const r = parseRanking(body, 'stock', 'inflow')[0]
  assert.deepEqual(r, { code: '000001', name: '样本', main: 30e8, pct: null, mainRatio: null, superLarge: -100, large: 200, amount: null, industry: null })
  for (const mutate of [b => b.data.diff.pop(), b => { b.data.diff[1].f12 = '000001' }, b => { b.data.diff[1].f62 = '' }, b => { b.data.diff[1].f62 = 99e8 }, b => { b.data.diff[0].f62 = -1 }]) {
    const b = structuredClone(body); mutate(b)
    assert.throws(() => parseRanking(b, 'stock', 'inflow'))
  }
  assert.equal(parseRanking(rank(15, -1, true), 'industry', 'outflow').length, 15)

})
test('完整快照不可缺少任意一端排行', () => {
  assert.equal(buildSnapshot(raw(), date, '2026-11-17T08:00:00Z').history.length, 2)
  for (const key of Object.keys(raw())) {
    const r = raw(); delete r[key]
    assert.throws(() => buildSnapshot(r, date, '2026-11-17T08:00:00Z'))
  }
})

function runScript({ force = false, fail = false, midnight = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kpl-funds-'))
  fs.mkdirSync(path.join(dir, 'public/data'), { recursive: true })
  const output = path.join(dir, 'public/data/kpl-funds.json')
  fs.writeFileSync(output, '上一份数据')
  const preload = `const NativeDate=Date;globalThis.Date=class extends NativeDate {constructor(...args){super(...(args.length?args:['${midnight ? '2026-11-17T16:01:00Z' : '2026-11-17T08:00:00Z'}']))}};globalThis.fetch=async url=>{if(new URL(url).hostname!=='push2his.eastmoney.com')throw new Error('额外的行情请求');return {ok:true,json:async()=>(${fail ? '{}' : JSON.stringify(history)})}}`
  const result = spawnSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(preload)}`, path.resolve('scripts/kpl-funds.mjs')], { cwd: dir, env: { ...process.env, FORCE: force ? '1' : '0' }, encoding: 'utf8' })
  return { dir, output, result }
}
test('历史单独发布并保留旧排行；历史失败或 FORCE 或午夜均不落盘', () => {
  for (const options of [{}, { fail: true }, { force: true }, { midnight: true }]) {
    const { dir, output, result } = runScript(options)
    try {
      const published = path.join(dir, 'public/data/kpl-funds-history.json')
      if (Object.keys(options).length) {
        assert.equal(fs.existsSync(published), false)
        assert.equal(fs.readFileSync(output, 'utf8'), '上一份数据', result.stderr)
        assert.equal(fs.existsSync(path.join(dir, 'data-raw')), false)
        assert.equal(result.status, options.fail ? 1 : 0)
      } else {
        assert.equal(result.status, 0, result.stderr)
        assert.equal(fs.readFileSync(output, 'utf8'), '上一份数据')
        const historyOnly = path.join(dir, 'data-raw/kpl-funds/history-only/kpl-funds.json')
        const snapshot = JSON.parse(fs.readFileSync(historyOnly))
        const live = JSON.parse(fs.readFileSync(published))
        assert.deepEqual(live.history, snapshot.history)
        assert.equal(live.asOf, date)
        assert.equal(live.status, 'complete')
        assert.deepEqual(live.source, snapshot.source)
        assert.equal(snapshot.asOf, date)
        assert.equal(snapshot.history.length, 2)
        assert.deepEqual(snapshot.stocks, { inflow: [], outflow: [] })
        assert.deepEqual(snapshot.industries, { inflow: [], outflow: [] })
        assert.match(snapshot.unavailable.rankings, /暂不可用/)
        assert.equal(snapshot.source[0].id, 'eastmoney-market-funds')
        const report = { expected: date, failed: true, items: [{ file: 'public/data/kpl-funds.json', status: 'stale', observed: '2026-11-16' }] }
        const now = new Date('2026-11-17T12:00:00Z')
        const ignored = structuredClone(report)
        checkKplFundsAvailability(ignored, dir, now, new Map([['scripts/kpl-funds.mjs', '1']]))
        assert.equal(ignored.failed, true)
        const fresh = structuredClone(report)
        checkKplFundsAvailability(fresh, dir, now, new Map())
        assert.equal(fresh.failed, false)
        assert.equal(fresh.items[0].status, 'warn')
        assert.match(fresh.items[0].detail, /2026-11-17/)
        live.history.at(-1).main++
        fs.writeFileSync(published, JSON.stringify(live))
        const corrupted = structuredClone(report)
        checkKplFundsAvailability(corrupted, dir, now, new Map())
        assert.equal(corrupted.failed, true)
        live.history.at(-1).main--
        fs.writeFileSync(published, JSON.stringify(live))
        snapshot.history.at(-1).main++
        fs.writeFileSync(historyOnly, JSON.stringify(snapshot))
        checkKplFundsAvailability(report, dir, now, new Map())
        assert.equal(report.failed, true)
        assert.ok(fs.existsSync(path.join(dir, `data-raw/kpl-funds/days/${date}.json`)))
        assert.ok(fs.existsSync(path.join(dir, 'data-raw/kpl-funds/history.json')))
      }
      assert.equal(fs.existsSync(`${output}.tmp`), false)
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  }
})

test('新浪口径排行：个股前 30 / 后 30、申万二级行业前 15 / 后 15；日期不符或条数不足不发布', async () => {
  const { sinaRankings } = await import('./kpl-funds-lib.mjs')
  const date = '2026-12-21'
  const rows = new Map(Array.from({ length: 80 }, (_, i) => {
    const code = String(600000 + i)
    return [code, { code, name: `股${i}`, price: 10, pct: 1, amount: 1e9, net: 0, main: (i - 40) * 1e7 || null, mainRatio: 1, industry: '银行Ⅱ' }]
  }))
  const plates = { asOf: date, industry: Array.from({ length: 40 }, (_, i) => ({ code: `sw2_${String(480000 + i)}`, name: `行业${i}`, pct: 0.5, amount: 100, mainNet: i - 20 || null, mainNetPct: 1 })) }
  const out = sinaRankings({ date, rows }, plates, date)
  assert.equal(out.stocks.inflow.length, 30)
  assert.equal(out.stocks.inflow[0].main, 39e7)
  assert.equal(out.stocks.outflow[0].main, -40e7)
  assert.equal(out.stocks.inflow[0].superLarge, null)
  assert.equal(out.stocks.inflow[0].industry, '银行Ⅱ')
  assert.equal(out.industries.inflow[0].main, 19e8)
  assert.equal(out.industries.outflow[0].main, -20e8)
  assert.equal(out.industries.inflow[0].amount, 100e8)
  assert.throws(() => sinaRankings({ date: '2026-12-18', rows }, plates, date), /不是 2026-12-21/)
  assert.throws(() => sinaRankings({ date, rows }, { ...plates, industry: plates.industry.slice(0, 20) }, date), /条数不足/)
})
