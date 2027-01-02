import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { addDays } from './lib/trading-calendar.mjs'
import { capture, audit, compareCoverage, readSnapshot, southboundSession, tick } from './southbound-archive.mjs'

const day = '2027-01-04'
const noon = day + 'T04:00:00.000Z'
const evening = day + 'T12:00:00.000Z'
test('两边数量相等仍查换股，区分沪市 ETF、深市独有代码和缺行，日期不同不拼接', () => {
  const holdings = { asOf: day, rows: [{ code: '00001' }, { code: '00002' }, { code: '00004' }] }
  const sh = { asOf: day, rows: ['00001', '00003', '00005', '03001'].map(code => ({ code, securityType: code === '03001' ? 'ETF' : '股票' })) }
  const sz = { asOf: day, rows: [{ code: '00001' }, { code: '00002' }] }
  assert.deepEqual(compareCoverage(holdings, { sh, sz }), {
    status: 'compared', shStocks: 3, shEtfs: 1, shStocksWithoutHoldingsRow: 2,
    holdingsOutsideShStocks: 2, holdingsOutsideBoth: 1, szOnlyUnclassified: 1,
  })
  assert.equal(compareCoverage(holdings, { sh, sz: { ...sz, asOf: '2026-12-31' } }).status, 'different-dates')
  assert.equal(compareCoverage(holdings, null).status, 'no-lists')
})

const options = (t, at = evening) => {
  const root = mkdtempSync(join(tmpdir(), 'f2-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const api = {
    dir: join(root, 'private'), now: at, clock: () => new Date(api.now), calls: 0, shares: 42,
    fetchImpl: async url => {
      api.calls++
      const date = api.reportDate ?? api.now.slice(0, 10)
      const page = Number(new URL(url).searchParams.get('pageNumber'))
      if (api.fail && page === 2) throw new Error('网络中断')
      const data = Array.from({ length: page === 1 ? 200 : 120 }, (_, i) => ({
        MUTUAL_TYPE: '002', INTERVAL_TYPE: '1', SECURITY_CODE: String(200 * (page - 1) + i + 1).padStart(5, '0'),
        HOLD_DATE: date, TRADE_DATE: date, HOLD_SHARES: api.shares, HOLD_SHARES_RATIO: i ? 2.3 : null,
      }))
      if (page === 2 && api.finishAt) api.now = api.finishAt
      return Response.json({ success: true, result: { count: 320, pages: 2, data } })
    },
  }
  return api
}

test('休市、收盘前和日历未覆盖时不取数，半日市收盘后可存档', async t => {
  const api = options(t, '2027-01-01T15:59:59.999Z')
  assert.equal((await capture('holdings', api)).status, 'closed')
  api.now = noon
  assert.equal((await capture('holdings', api)).status, 'early')
  api.now = '2028-01-04T12:00:00.000Z'
  await assert.rejects(capture('holdings', api), /日历/)
  assert.equal(api.calls, 0)
  api.now = '2027-02-05T04:20:00.000Z'
  assert.equal((await capture('holdings', api)).status, 'closed')
  api.now = '2027-12-24T04:20:00.000Z'
  assert.equal((await capture('holdings', api)).status, 'written')
})

test('同日只认首次完整记录，重复执行幂等，上游修订不替换原件', async t => {
  const api = options(t)
  const first = await capture('holdings', api)
  assert.equal(first.status, 'written')
  assert.equal(first.count, 320)
  const record = readSnapshot(api.dir, 'holdings', day)
  assert.equal(record.writtenAt, evening)
  assert.equal(record.data.rows[0].shares, 42)
  assert.equal(record.data.rows[0].ratioPct, null)
  assert.equal(record.data.responses.length, 2)
  api.now = day + 'T15:59:59.999Z'
  assert.equal((await capture('holdings', api)).status, 'unchanged')
  api.shares = 43
  await assert.rejects(capture('holdings', api), /修订/)
  assert.deepEqual(readSnapshot(api.dir, 'holdings', day), record)
  assert.equal(statSync(api.dir).mode & 0o077, 0)
  assert.equal(statSync(join(api.dir, readdirSync(api.dir)[0])).mode & 0o077, 0)
})

test('失败、跨港时午夜、旧日期均不产生当日记录，同日可重试', async t => {
  const api = options(t)
  api.fail = true
  await assert.rejects(capture('holdings', api), /中断/)
  api.fail = false
  api.reportDate = '2026-12-31'
  await assert.rejects(capture('holdings', api), /日期/)
  api.reportDate = day
  api.finishAt = day + 'T16:00:00.000Z'
  await assert.rejects(capture('holdings', api), /跨日/)
  assert.equal(audit(api.dir, api.clock()).firstHoldingsAt, null)
  api.finishAt = null
  api.now = evening
  assert.equal((await capture('holdings', api)).status, 'written')
})

test('并发只接受一份，校验异常时停止追加且不修复原文件', async t => {
  const api = options(t)
  const results = await Promise.all([capture('holdings', api), capture('holdings', api)])
  assert.deepEqual(results.map(r => r.status).sort(), ['unchanged', 'written'])
  const path = join(api.dir, readdirSync(api.dir)[0], 'source.json.gz')
  const original = readFileSync(path)
  writeFileSync(path, original.subarray(1))
  assert.throws(() => audit(api.dir, api.clock()), /存档/)
  api.now = '2027-01-05T12:00:00Z'
  await assert.rejects(capture('holdings', api), /存档/)
  assert.deepEqual(readFileSync(path), original.subarray(1))
})

test('禁止仓库路径、软链接绕入公开目录或利用命令参数回填', async t => {
  const api = options(t)
  symlinkSync(resolve('public'), api.dir, 'dir')
  await assert.rejects(capture('holdings', api), /目录/)
  api.dir = resolve('public')
  await assert.rejects(capture('holdings', api), /目录/)
  await assert.rejects(capture('2026-12-31', api), /类型/)
  assert.equal(api.calls, 0)
})

test('按真实写入报告资料覆盖，仅检查港股通开放日缺口', async t => {
  const api = options(t)
  await capture('holdings', api)
  api.now = '2027-01-06T12:00:00.000Z'
  await capture('holdings', api)
  const report = audit(api.dir, api.clock())
  assert.equal(report.firstHoldingsAt, evening)
  assert.deepEqual(report.sessionsToReview, ['2027-01-05'])
  assert.equal(report.holdingsDays, 2)
  assert.equal(report.months[0].eligibilityObservation, null)
  assert.equal(report.months[0].universeVerified, false)
  assert.doesNotMatch(JSON.stringify(report), /bodyBase64|HOLD_SHARES|00001/)
})

function lists(api, update) {
  api.fetchImpl = async url => {
    if (new URL(url).hostname === 'query.sse.com.cn') return Response.json({
      sqlId: 'COMMON_SSE_JYFW_HGT_XXPL_BDZQQD_L',
      pageHelp: { total: 1, pageCount: 1, pageSize: 1000, pageNo: 1 },
      result: [{ UPDATE_DATE: update, TRADE_FLAG: '1', SECURITY_CODE: '00201', SECURITY_TYPE: '股票' }],
    })
    return Response.json([{
      metadata: { catalogid: 'SGT_GGTBDQD', tabkey: 'tab1', subname: update, pageno: 1, pagecount: 1, pagesize: 1,
        recordcount: 1, cols: { zqdm: '证券代码' } },
      data: [{ zqdm: '00301' }],
    }])
  }
  return api
}

test('名单有独立的观察日、源日期和两地差集，休市只采名单不启动持股记录', async t => {
  const api = lists(options(t, '2027-01-01T13:02:18Z'), '2026-12-31')
  const report = await capture('eligibility', api)
  assert.equal(report.shOnly, 1)
  assert.equal(report.szOnly, 1)
  const result = audit(api.dir, api.clock())
  assert.equal(result.firstHoldingsAt, null)
  assert.equal(result.months[0].eligibilityObservation.shAsOf, '2026-12-31')
  assert.equal(result.months[0].eligibilityObservation.day, '2027-01-01')
  assert.equal(result.months[0].universeVerified, false)
  assert.equal(result.months[0].firstConnectSession, '2027-01-04')
})

test('月初首次开市后才看到的清单不补成月初可用，未来或缺少日期不能写', async t => {
  const api = options(t, '2027-01-04T01:00:00Z')
  await assert.rejects(capture('eligibility', lists(api, '2027-01-05')), /日期/)
  await assert.rejects(capture('eligibility', lists(api, '')), /日期/)
  await capture('eligibility', lists(api, '2026-12-31'))
  const result = audit(api.dir, api.clock())
  assert.equal(result.eligibilityDays, 1)
  assert.equal(result.months[0].eligibilityObservation, null)
})

test('任一通道失败时不封存半份名单，不把错误正文写入日志', async t => {
  const api = lists(options(t), day)
  const request = api.fetchImpl
  api.fetchImpl = url => new URL(url).hostname === 'www.szse.cn' ? new Response('private', { status: 503 }) : request(url)
  await assert.rejects(capture('eligibility', api), /HTTP 503/)
  assert.equal(audit(api.dir, api.clock()).eligibilityDays, 0)
})

test('同日名单多次更新保留各版，月初观察只引用港时九点前最后一版', async t => {
  const api = lists(options(t, day + 'T00:01:00Z'), '2026-12-31')
  assert.equal((await capture('eligibility', api)).revision, 1)
  assert.equal((await capture('eligibility', api)).status, 'unchanged')
  api.now = day + 'T00:59:59Z'
  assert.equal((await capture('eligibility', lists(api, day))).revision, 2)
  api.now = day + 'T01:00:00Z'
  assert.equal((await capture('eligibility', lists(api, '2026-12-31'))).revision, 3)
  const report = audit(api.dir, api.clock())
  assert.equal(report.eligibilityDays, 1)
  assert.equal(report.eligibilityVersions, 3)
  assert.equal(report.months[0].eligibilityObservation.revision, 2)
  assert.equal(readSnapshot(api.dir, 'eligibility', day, 1).data.sh.asOf, '2026-12-31')
  rmSync(join(api.dir, 'eligibility-' + day + '-00002'), { recursive: true })
  assert.throws(() => audit(api.dir, api.clock()), /断裂/)
})

test('逐个工作日核对 2027 两所港股通公告，春节和国庆后恢复日期准确', () => {
  const closed = []
  for (let d = '2027-01-01'; d <= '2027-12-31'; d = addDays(d, 1)) {
    if ([0, 6].includes(new Date(d).getUTCDay())) assert.equal(southboundSession(d), false)
    else if (!southboundSession(d)) closed.push(d.slice(5))
  }
  assert.deepEqual(closed, [
    '01-01', '02-05', '02-08', '02-09', '02-10', '02-11', '02-12', '03-26', '03-29', '04-05',
    '05-03', '05-04', '05-05', '05-13', '06-09', '07-01', '09-15', '09-16',
    '10-01', '10-04', '10-05', '10-06', '10-07', '10-08', '12-27',
  ])
})

test('本机任务按港时运行，缺少源数据允许同日晚些时候再试，成功后不反复请求', async t => {
  const api = options(t, day + 'T10:29:59Z')
  assert.equal((await tick(api)).status, 'idle')
  api.now = day + 'T10:30:00Z'
  api.fail = true
  await assert.rejects(tick(api), /网络中断/)
  api.fail = false
  assert.equal((await tick(api)).status, 'written')
  const calls = api.calls
  assert.equal((await tick(api)).status, 'recorded')
  assert.equal(api.calls, calls)
})

test('首个港股通交易日采集早间名单，遗漏当天持股也应提示，不回填起点', async t => {
  const api = lists(options(t, '2027-05-06T00:06:00Z'), '2027-04-30')
  assert.equal((await tick(api)).kind, 'eligibility')
  api.now = '2027-05-06T00:50:00Z'
  assert.equal((await tick(lists(api, '2027-05-06'))).revision, 2)
  api.now = '2027-05-07T00:05:00Z'
  assert.equal((await tick(api)).status, 'idle')
  const report = audit(api.dir, api.clock())
  assert.deepEqual(report.sessionsToReview, ['2027-05-06'])
  assert.equal(report.firstHoldingsAt, null)
  assert.equal(report.holdingsStatus, 'not-started')
})
