import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, before, describe, it } from 'node:test'
import {
  buildDigest, loadMonitorModule, loadSourcesFromDir, plainText, runDigest, shouldRunScheduled, timeUntil, writeDigest,
} from './forward-digest.mjs'

// 北京时间 2026-12-10 12:00
const NOW = new Date('2026-12-10T04:00:00Z')

let mod
let dir

const put = (rel, body) => {
  const file = join(dir, 'public', rel)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, typeof body === 'string' ? body : JSON.stringify(body))
}

before(async () => {
  mod = await loadMonitorModule()
  dir = mkdtempSync(join(tmpdir(), 'forward-digest-test-'))
  // 波动率目标：当月读数停在 12-02，按日频阈值（3 个交易日）已滞后
  put('data/vol-target-shadow.json', { since: '2026-11', current: { date: '2026-12-02', scale: 0.5 }, rows: [] })
  // 跌停潮：读数是最新的，但 12-04 漏记
  put('data/limitdown-forward/l087.json', { readings: [['2026-12-08', 0.001, 0, 0, false], ['2026-12-09', 0.002, 0, 0, false]], missing: ['2026-12-04'], events: [], state: {} })
  // 可转债：文件损坏
  put('data/cbond-forward/l093.json', '{ not json')
  // 逐行留档：BTC 有两行，ERP 文件不存在（应当作空记录而不是读取失败）
  put('data/crypto-forward/l039.jsonl', '{"date":"2026-12-08","k1Signal":"btc","close":120,"ma200":100,"k1OnTime":true}\n{"date":"2026-12-09","k1Signal":"btc","close":120,"ma200":100,"k1OnTime":true}\n')
})

after(() => { rmSync(dir, { recursive: true, force: true }) })

const digestOf = () => {
  const keys = [...new Set(mod.MONITOR_RECORDS.flatMap(r => r.sources))]
  const loaded = loadSourcesFromDir(join(dir, 'public'), mod.SOURCES, keys)
  return buildDigest({ mod, loaded, now: NOW })
}
const find = (d, recordId, kind) => d.attention.filter(a => a.recordId === recordId && a.kind === kind)

describe('前推月度小结', () => {
  it('缺交易证据的判词不进入月报，保留到期提醒并单独标出异常', () => {
    const date = '2029-12-07'
    const data = {study:'L-140', status:'complete', asOf:date, since:'2026-12-07',
      decision:{kind:'first', date, verdict:'前推不成立'}}
    const digest = buildDigest({mod, loaded:{erpRsrs:{data}}, now:new Date(date + 'T12:00Z')})
    const row = digest.records.find(r => r.id === 'erp-rsrs-l140')
    assert.equal(row.status, 'broken')
    assert.deepEqual(row.gauges, [])
    assert.match(find(digest, row.id, 'broken')[0].text, /判定证据/)
    assert.equal(find(digest, row.id, 'review-due').length, 1)
  })

  it('按已核验的复核阶段过滤待办', () => {
    const record = mod.MONITOR_RECORDS.find(r => r.id === 'erp-rsrs-l140')
    const view = {...record, evaluate: () => ({
      status:'ok', checks:[], gauges:[], latest:'已核验', accumulated:'36 个月', decisions:{remaining:[]},
    })}
    const digest = buildDigest({mod:{...mod, MONITOR_RECORDS:[view]}, loaded:{}, now:new Date('2029-12-07T12:00Z')})
    assert.equal(digest.records[0].nextReview, null)
    assert.deepEqual(digest.attention, [])
  })

  it('读本地文件：json 缺失或损坏记为读取失败，逐行留档缺失当作空记录', () => {
    const loaded = loadSourcesFromDir(join(dir, 'public'), mod.SOURCES, ['vt3', 'cbond', 'macro', 'erp', 'crypto'])
    assert.equal(loaded.vt3.data.current.date, '2026-12-02')
    assert.equal(loaded.cbond.error, '格式异常')
    assert.equal(loaded.macro.error, '文件不存在')
    assert.deepEqual(loaded.erp, { text: '' })
    assert.match(loaded.crypto.text, /2026-12-09/)
  })

  it('隔离无法打开的文件、结构错误、坏留档和读数解析异常', async () => {
    const publicDir = join(dir, 'damaged-inputs')
    mkdirSync(join(publicDir, 'data/vol-target-shadow.json'), { recursive: true })
    mkdirSync(join(publicDir, 'data/crypto-forward'), { recursive: true })
    mkdirSync(join(publicDir, 'data/erp-forward'), { recursive: true })
    writeFileSync(join(publicDir, mod.SOURCES.macro.path), '{"current":{"asOf":"2026-12-09","final":{"tier":"lean-offense","equityShare":0.85}}}')
    writeFileSync(join(publicDir, mod.SOURCES.defensive.path), '{"current":{"missing":[{"toString":null,"valueOf":null}]}}')
    writeFileSync(join(publicDir, mod.SOURCES.style.path), 'null')
    writeFileSync(join(publicDir, mod.SOURCES.crypto.path), '{"date":"2026-12-09","k1Signal":"btc","close":120,"ma200":100,"k1OnTime":true}\n{坏行')
    writeFileSync(join(publicDir, mod.SOURCES.erp.path), '<!doctype html><html></html>')
    const loaded = loadSourcesFromDir(publicDir, mod.SOURCES, ['vt3', 'style', 'crypto', 'erp'])
    assert.match(loaded.vt3.error, /读取失败/)
    assert.match(loaded.style.error, /格式异常/)
    assert.match(loaded.crypto.error, /第 2 行/)
    assert.deepEqual(loaded.erp, { text: '' })

    const { digest } = await runDigest({ publicDir, outDir: join(dir, 'damaged-out'), now: NOW, mod })
    for (const id of ['vol-target', 'style-rotation', 'crypto-l039', 'macro-posture']) {
      assert.equal(digest.records.find(r => r.id === id).status, 'broken', id)
      assert.equal(find(digest, id, 'fetch-failed').length, 1, id)
    }
    assert.equal(digest.records.find(r => r.id === 'defensive-tilt').status, 'broken')
    assert.equal(find(digest, 'defensive-tilt', 'broken').length, 1)
    assert.match(digest.records.find(r => r.id === 'macro-posture').latest, /偏进攻/)
    assert.doesNotMatch(digest.records.find(r => r.id === 'crypto-l039').latest, /持有 BTC/)
    assert.equal(digest.records.find(r => r.id === 'factorlab-us').status, 'none')
  })

  it('结构：月份按北京时间，每条记录都有状态、读数、离判定；状态与监控页同一套 evaluate', () => {
    const d = digestOf()
    assert.equal(d.month, '2026-12')
    assert.equal(d.asOf, '2026-12-10')
    assert.equal(d.generatedAt, NOW.toISOString())
    assert.equal(d.records.length, mod.MONITOR_RECORDS.length)
    for (const r of d.records) {
      assert.ok(r.name && r.statusText && r.latest && r.reviewText, r.id)
      assert.ok(Array.isArray(r.gauges) && Array.isArray(r.checks), r.id)
      const ev = mod.MONITOR_RECORDS.find(x => x.id === r.id).evaluate(loadSourcesFromDir(join(dir, 'public'), mod.SOURCES, mod.MONITOR_RECORDS.find(x => x.id === r.id).sources), NOW)
      assert.equal(r.status, ev.status, r.id)
    }
    assert.equal(Object.values(d.counts).reduce((a, b) => a + b, 0), d.records.length)
    assert.equal(d.records.find(r => r.id === 'crypto-l039').status, 'ok')
  })

  it('需要注意：读数过期、漏记、接口失败、到达判定时点', () => {
    const d = digestOf()
    const stale = find(d, 'vol-target', 'stale')
    assert.equal(stale.length, 1)
    assert.equal(stale[0].level, 'warn')
    assert.match(stale[0].text, /当月读数已过期：最新读数 2026-12-02/)

    const missed = find(d, 'limitdown-l087', 'missed')
    assert.equal(missed.length, 1)
    assert.match(missed[0].text, /漏记交易日：2026-12-04/)
    assert.equal(find(d, 'limitdown-l087', 'stale').length + find(d, 'limitdown-l087', 'broken').length, 0)

    const failed = find(d, 'cbond-l093', 'fetch-failed')
    assert.equal(failed.length, 1)
    assert.equal(failed[0].level, 'alert')
    assert.match(failed[0].text, /格式异常/)
    assert.equal(find(d, 'macro-posture', 'fetch-failed').length, 1)
    // 读取失败的记录不再重复报「中断」
    assert.equal(find(d, 'cbond-l093', 'broken').length, 0)

    // 因子锁箱 2026-12 的判定已经做完（done）：不再催
    assert.equal(find(d, 'factorlab-cn', 'review-due').length, 0)
    assert.equal(find(d, 'factorlab-hk', 'review-due').length, 0)
    // 下个月没有写定的复核日；12 月以外的复核日不提醒
    assert.equal(d.attention.filter(a => a.kind === 'review-soon').length, 0)
    assert.equal(find(d, 'etf-timing', 'review-due').length, 0)

    // 排序：alert → warn → info
    const order = { alert: 0, warn: 1, info: 2 }
    assert.deepEqual(d.attention.map(a => order[a.level]), [...d.attention.map(a => order[a.level])].sort())
  })

  it('复核日：刚过去的具体日期算「已到」，下个月的算下月提醒', () => {
    const at = new Date('2027-04-20T04:00:00Z')
    const keys = [...new Set(mod.MONITOR_RECORDS.flatMap(r => r.sources))]
    const d = buildDigest({ mod, loaded: loadSourcesFromDir(join(dir, 'public'), mod.SOURCES, keys), now: at })
    const soon = find(d, 'etf-timing', 'review-soon')
    assert.equal(soon.length, 1)
    assert.equal(soon[0].level, 'info')
    assert.match(soon[0].text, /下个月（2027-05）/)
    assert.equal(d.records.find(r => r.id === 'etf-timing').reviewText, '下个月（2027-05）')

    const past = buildDigest({ mod, loaded: {}, now: new Date('2029-12-20T04:00:00Z') })
    assert.match(find(past, 'cbond-l093', 'review-due')[0].text, /2029-12-03 的判定时点已到/)
    // 只写到月份的复核日：当月就提醒
    const month = buildDigest({ mod, loaded: {}, now: new Date('2027-12-10T04:00:00Z') })
    assert.match(find(month, 'factorlab-cn', 'review-due')[0].text, /本月（2027-12）到达判定时点/)
  })

  it('写入幂等：同月重跑覆盖，index 去重并按月份倒序', async () => {
    const out = join(dir, 'out')
    await runDigest({ publicDir: join(dir, 'public'), outDir: out, now: NOW, mod })
    const first = readFileSync(join(out, '2026-12.json'), 'utf8')
    await runDigest({ publicDir: join(dir, 'public'), outDir: out, now: NOW, mod })
    assert.equal(readFileSync(join(out, '2026-12.json'), 'utf8'), first)
    writeDigest(out, { ...JSON.parse(first), month: '2026-11', generatedAt: '2026-11-30T10:00:00.000Z' })
    const index = JSON.parse(readFileSync(join(out, 'index.json'), 'utf8'))
    assert.equal(index.latest, '2026-12')
    assert.deepEqual(index.months.map(m => m.month), ['2026-12', '2026-11'])
    assert.equal(index.months[0].alerts, JSON.parse(first).attention.filter(a => a.level === 'alert').length)
    assert.deepEqual(readdirSync(out).sort(), ['2026-11.json', '2026-12.json', 'index.json'])

    // 定时模式：当月文件已存在就不再写
    assert.equal(await runDigest({ publicDir: join(dir, 'public'), outDir: out, now: NOW, mod, scheduled: true }), null)
  })

  it('定时生成日：1、2 日遇周末跳过，3 日一定生成，已有当月文件不生成', () => {
    assert.equal(shouldRunScheduled('2027-05-01', false), false) // 周六
    assert.equal(shouldRunScheduled('2027-05-02', false), false) // 周日
    assert.equal(shouldRunScheduled('2027-05-03', false), true) // 周一
    assert.equal(shouldRunScheduled('2026-12-01', false), true) // 周二
    assert.equal(shouldRunScheduled('2026-12-01', true), false)
    assert.equal(shouldRunScheduled('2027-01-03', false), true) // 周日，但已是 3 日
  })

  it('离判定的白话写法；去掉读者看不懂的判定代号', () => {
    assert.equal(timeUntil('2026-12', '2026-11-30'), '下个月')
    assert.equal(timeUntil('2026-11', '2026-11-30'), '本月')
    assert.equal(timeUntil('2027-05', '2026-11-30'), '约 6 个月后')
    assert.equal(timeUntil('2029-12', '2026-11-30'), '约 3.1 年后')
    assert.equal(timeUntil('2026-12-20', '2026-11-30'), '20 天后')
    assert.equal(timeUntil('2036-11-30', '2026-11-30'), '约 10 年后')
    assert.equal(plainText('双低 1.00%、中证转债 0.50%；O1 ✓ O2 ✗ O3 ✓（未到判定时点）'), '双低 1.00%、中证转债 0.50%')
    assert.equal(plainText('2026-11-27：偏进攻'), '2026-11-27：偏进攻')
  })
})
