// 前推记录接口原始响应留档（scripts/lib/raw-archive.mjs）：离线测试，不联网。
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { gunzipSync } from 'node:zlib'
import {
  cbondArchivePlan, createRawLog, digestEntry, limitdownArchivePlan, rawArchivePath, rawArchiveText, readRawArchive, writeRawArchive,
} from './lib/raw-archive.mjs'

const withDir = fn => {
  const dir = mkdtempSync(join(tmpdir(), 'raw-archive-'))
  try { return fn(dir) } finally { rmSync(dir, { recursive: true, force: true }) }
}
const clock = () => '2026-12-01T08:00:00.000Z'

test('响应记录：原样返回 body，抓到时立刻序列化（之后对象被改动不影响留档）', () => {
  const log = createRawLog(clock)
  const body = { rc: 0, data: { total: 2, diff: [{ f12: '000001', f2: 10.5 }, { f12: '000002', f2: '-' }] } }
  assert.equal(log.add('snapshot', 'https://x/1', body), body)
  body.data.diff[0].f2 = 999
  const [entry] = log.pick(tag => tag === 'snapshot')
  assert.deepEqual(JSON.parse(entry.json).data.diff[0], { f12: '000001', f2: 10.5 })
  assert.equal(entry.fetchedAt, '2026-12-01T08:00:00.000Z')
  assert.equal(log.pick(tag => tag === 'other').length, 0)
})

test('留档文件：gzip 压缩的 JSON，body 与收到的解析结果逐值相同', () => withDir(dir => {
  const log = createRawLog(clock)
  const a = { result: { data: [{ DATE: '2026-12-01', zcode: '113051', close: 110.865, premium: 26.4851546392 }] } }
  const b = ['2026-11-28,1', '2026-12-01,2']
  log.add('daily:2026-12-01', 'https://datacenter/a', a)
  log.add('calendar', 'https://kline/b', b)
  const res = writeRawArchive({ dir, ledger: 'L-093', date: '2026-12-01', fetchedAt: clock(), responses: log.entries })
  assert.equal(res.status, 'written')
  assert.equal(res.file, rawArchivePath(dir, '2026-12-01'))
  assert.ok(res.file.endsWith('2026-12-01.json.gz'))
  const back = readRawArchive(res.file)
  assert.deepEqual(back, {
    ledger: 'L-093', date: '2026-12-01', fetchedAt: clock(),
    responses: [{ url: 'https://datacenter/a', fetchedAt: clock(), body: a }, { url: 'https://kline/b', fetchedAt: clock(), body: b }],
  })
  assert.equal(res.bytes, readFileSync(res.file).length)
  // 文本本身是合法 JSON（拼接 body 时没有破坏结构）
  assert.doesNotThrow(() => JSON.parse(gunzipSync(readFileSync(res.file)).toString('utf8')))
  // 临时文件不残留
  assert.deepEqual(readdirSync(dir), ['2026-12-01.json.gz'])
}))

test('先到先得：当天已有留档时保留；当天读数第一次写入时覆盖', () => withDir(dir => {
  const one = createRawLog(clock)
  one.add('csindex', 'https://csindex/1', { data: [1] })
  assert.equal(writeRawArchive({ dir, ledger: 'L-087', date: '2026-12-01', fetchedAt: clock(), responses: one.entries }).status, 'written')
  const two = createRawLog(clock)
  two.add('csindex', 'https://csindex/2', { data: [2] })
  assert.equal(writeRawArchive({ dir, ledger: 'L-087', date: '2026-12-01', fetchedAt: clock(), responses: two.entries }).status, 'kept')
  assert.equal(readRawArchive(rawArchivePath(dir, '2026-12-01')).responses[0].url, 'https://csindex/1')
  assert.equal(writeRawArchive({ dir, ledger: 'L-087', date: '2026-12-01', fetchedAt: clock(), responses: two.entries, replace: true }).status, 'written')
  assert.equal(readRawArchive(rawArchivePath(dir, '2026-12-01')).responses[0].url, 'https://csindex/2')
}))

test('没有响应不写；写不进去时返回 failed、不抛错', () => withDir(dir => {
  assert.equal(writeRawArchive({ dir, ledger: 'L-087', date: '2026-12-01', fetchedAt: clock(), responses: [] }).status, 'skipped')
  assert.equal(existsSync(rawArchivePath(dir, '2026-12-01')), false)
  // 目标目录的位置被一个普通文件占住：mkdir 失败
  const blocked = join(dir, 'blocked')
  writeFileSync(blocked, 'x')
  const log = createRawLog(clock)
  log.add('calendar', 'https://kline', [1])
  const res = writeRawArchive({ dir: join(blocked, 'raw'), ledger: 'L-087', date: '2026-12-01', fetchedAt: clock(), responses: log.entries })
  assert.equal(res.status, 'failed')
  assert.match(res.error, /\S/)
  // 只读目录：写临时文件失败，也不抛错
  if (process.platform !== 'win32' && process.getuid?.() !== 0) {
    const ro = join(dir, 'ro')
    mkdirSync(ro)
    chmodSync(ro, 0o500)
    try {
      assert.equal(writeRawArchive({ dir: ro, ledger: 'L-087', date: '2026-12-01', fetchedAt: clock(), responses: log.entries }).status, 'failed')
    } finally { chmodSync(ro, 0o700) }
  }
}))

test('omitted：大体积、只作完整性核对的响应只留 SHA-256 与字节数', () => withDir(dir => {
  const log = createRawLog(clock)
  log.add('list', 'https://datacenter/list?p=1', { result: { pages: 1, data: [{ SECURITY_CODE: '113051' }] } })
  const omitted = log.pick(tag => tag === 'list').map(e => digestEntry(e, '只用于完整性核对'))
  assert.match(omitted[0].sha256, /^[0-9a-f]{64}$/)
  assert.equal(omitted[0].bytes, log.entries[0].json.length)
  const keep = createRawLog(clock)
  keep.add('calendar', 'https://kline', [1])
  const res = writeRawArchive({ dir, ledger: 'L-093', date: '2026-12-02', fetchedAt: clock(), responses: keep.entries, omitted })
  const back = readRawArchive(res.file)
  assert.equal(back.responses.length, 1)
  assert.deepEqual(back.omitted, omitted)
  assert.ok(!rawArchiveText({ ledger: 'L-093', date: 'x', fetchedAt: null, responses: keep.entries }).includes('omitted'))
}))

test('体积：全市场快照（约 5,900 行 × 8 字段，60 页）压缩后在 400 KB 以内', () => withDir(dir => {
  // 按东财 clist 实际返回的结构与字段造数（名称用常见汉字组合）；真实一页约 10.8 KB，压缩约 3.3 KB
  const log = createRawLog(clock)
  const CHARS = '中国平安银行科技股份电子能源医药新材料智能控制华东南北光伏汽车精密机械'
  let seed = 7
  const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647 }
  const total = 5931
  for (let pn = 1; pn <= Math.ceil(total / 100); pn++) {
    const diff = []
    for (let i = (pn - 1) * 100; i < Math.min(total, pn * 100); i++) {
      const close = Math.round((3 + rnd() * 80) * 100) / 100
      diff.push({
        f2: close, f6: Math.round(rnd() * 3e9 * 100) / 100, f12: String(600000 + i * 7).slice(-6), f13: i % 2,
        f14: Array.from({ length: 4 }, () => CHARS[Math.floor(rnd() * CHARS.length)]).join(''),
        f18: Math.round(close * (1 + (rnd() - 0.5) / 10) * 100) / 100, f26: 19900101 + Math.floor(rnd() * 350000), f124: 1764572400 + Math.floor(rnd() * 60),
      })
    }
    log.add('snapshot', `https://push2delay.eastmoney.com/api/qt/clist/get?pn=${pn}`, { rc: 0, rt: 6, svr: 181669, lt: 1, full: 1, dlmkts: '', data: { total, diff } })
  }
  const res = writeRawArchive({ dir, ledger: 'L-087', date: '2026-12-01', fetchedAt: clock(), responses: log.entries })
  assert.equal(res.status, 'written')
  assert.ok(res.bytes < 400 * 1024, `压缩后 ${res.bytes} 字节`)
  assert.equal(readRawArchive(res.file).responses.reduce((n, r) => n + r.body.data.diff.length, 0), total)
}))

test('L-087 何时留档：新写入读数或指数收盘；当天读数第一次写入才覆盖', () => {
  const previous = { readings: [['2026-12-01', 0.001, 5, 5000, 0, 4]], closes: [['2026-12-01', 5000]], missing: [] }
  const same = structuredClone(previous)
  assert.deepEqual(limitdownArchivePlan({ previous, record: same, closedDay: '2026-12-01' }), { archive: false, replace: false })
  const withReading = { ...same, readings: [...same.readings, ['2026-12-02', 0.002, 10, 5000, 0, 9]] }
  assert.deepEqual(limitdownArchivePlan({ previous, record: withReading, closedDay: '2026-12-02' }), { archive: true, replace: true })
  const closesOnly = { ...same, closes: [...same.closes, ['2026-12-02', 5010]] }
  assert.deepEqual(limitdownArchivePlan({ previous, record: closesOnly, closedDay: '2026-12-02' }), { archive: true, replace: false })
  // 只多了漏记日：没有数据可留
  assert.deepEqual(limitdownArchivePlan({ previous, record: { ...same, missing: ['2026-12-02'] }, closedDay: '2026-12-02' }), { archive: false, replace: false })
  // 第一笔读数（previous 为 null）
  assert.equal(limitdownArchivePlan({ previous: null, record: withReading, closedDay: '2026-12-02' }).replace, true)
})

test('L-093 何时留档：名单 / 逐日收盘 / 指数 / 退出 / 终值 / 债券信息有新增才留；清单正文只在写名单或退出、终值时留', () => {
  const previous = { rankings: [{ rankDate: '2026-11-30' }], missedRankings: [], bonds: { 113051: {} }, prices: [], index: [], ended: [], recoveries: [] }
  const same = structuredClone(previous)
  assert.equal(cbondArchivePlan({ previous, record: same, closedDay: '2026-12-01' }).archive, false)
  const day = { ...same, prices: [['2026-12-01', { 113051: 110 }]], index: [['2026-12-01', 400]] }
  assert.deepEqual(cbondArchivePlan({ previous, record: day, closedDay: '2026-12-01' }), { archive: true, replace: true, fullList: false, events: false, prices: ['2026-12-01'] })
  // 补前一天的收盘（当天的还没齐）：留档但不覆盖当天已有的
  const catchUp = { ...same, prices: [['2026-11-30', {}]] }
  assert.equal(cbondArchivePlan({ previous, record: catchUp, closedDay: '2026-12-01' }).replace, false)
  const ranking = { ...same, rankings: [...same.rankings, { rankDate: '2026-12-31' }], bonds: { ...same.bonds, 113052: {} } }
  const plan = cbondArchivePlan({ previous, record: ranking, closedDay: '2026-12-31' })
  assert.equal(plan.fullList, true)
  assert.equal(plan.replace, true)
  const ended = { ...same, ended: [['113051', '2027-01-05', 'redeem', '2027-01-06']] }
  assert.deepEqual(cbondArchivePlan({ previous, record: ended, closedDay: '2027-01-06' }).events, true)
  // 只多了漏记月份：没有数据可留
  assert.equal(cbondArchivePlan({ previous, record: { ...same, missedRankings: ['2026-12-31'] }, closedDay: '2027-01-04' }).archive, false)
})
