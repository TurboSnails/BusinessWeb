import assert from 'node:assert/strict'
import test from 'node:test'
import { fetchHkexResults, parseHkexResults, RESULT_CODES, resultsUrl } from './lib/hkex-results.mjs'
import { fetchSecResults, latestResultDate } from './lib/sec-results.mjs'
import { cnDisclosedPeriods, latestReportDays } from './earnings-calendar.mjs'

const body = (rows, over = {}) => JSON.stringify({ result: JSON.stringify(rows), hasNextRow: false, recordCnt: rows.length, ...over })
const row = (STOCK_CODE, DATE_TIME, TITLE = '2026 INTERIM RESULTS') => ({ STOCK_CODE, DATE_TIME, TITLE })

test('披露易业绩公告：日期换成年月日，双柜台两个代码都收，代子公司发的不收', () => {
  assert.deepEqual(parseHkexResults(body([
    row('00762', '29/10/2026 17:09'),
    row('09988<br/>89988', '19/11/2026 18:16'),
    row('00001', '30/10/2026 09:00', 'THIRD QUARTER RESULTS OF A LISTED SUBSIDIARY'),
  ])), [
    { code: '00762', date: '2026-10-29' }, { code: '09988', date: '2026-11-19' }, { code: '89988', date: '2026-11-19' },
  ])
  assert.deepEqual(parseHkexResults(JSON.stringify({ result: 'null', hasNextRow: false, recordCnt: 0 })), [])
})

test('没有取全就报错，不拿半截名单当全部', () => {
  assert.throws(() => parseHkexResults(body([row('00762', '29/10/2026 17:09')], { hasNextRow: true })), /没有取全/)
  assert.throws(() => parseHkexResults(body([row('00762', '29/10/2026 17:09')], { recordCnt: 9 })), /没有取全/)
})

test('三类业绩各请求一次；全空视为格式变化', async () => {
  const urls = []
  const rows = await fetchHkexResults({ from: '2026-12-01', to: '2026-12-24', fetchText: async url => { urls.push(url); return body([row('00700', '18/11/2026 16:30')]) } })
  assert.equal(rows.length, 3)
  assert.deepEqual(urls, RESULT_CODES.map(c => resultsUrl(c, '2026-12-01', '2026-12-24')))
  assert.match(urls[0], /fromDate=20261201&toDate=20261224/)
  await assert.rejects(fetchHkexResults({ from: '2026-12-01', to: '2026-12-24', fetchText: async () => body([]) }), /为空或格式变化/)
})

test('每家只留最近一次，日期不倒退、不收未来；没查到的沿用上次，出库的去掉', () => {
  assert.deepEqual(latestReportDays({
    codes: ['00762', '00700', '00005', '00016'], today: '2026-12-24', previous: { '00700': '2026-11-18', '00005': '2026-10-27', '09999': '2026-11-19' },
    rows: [{ code: '00762', date: '2026-08-18' }, { code: '00762', date: '2026-10-29' }, { code: '00700', date: '2026-08-12' }, { code: '00762', date: '2027-03-18' }, { code: '01234', date: '2026-10-01' }],
  }), { '00005': '2026-10-27', '00700': '2026-11-18', '00762': '2026-10-29' })
})

test('A 股取最近两个已结束的报告期，跨年也对', () => {
  assert.deepEqual(cnDisclosedPeriods('2026-12-24'), ['2026-09-30', '2026-06-30'])
  assert.deepEqual(cnDisclosedPeriods('2027-01-05'), ['2026-12-31', '2026-09-30'])
  assert.deepEqual(cnDisclosedPeriods('2027-04-20'), ['2027-03-31', '2026-12-31'])
})

const filings = rows => ({ filings: { recent: { form: rows.map(r => r[0]), filingDate: rows.map(r => r[1]), items: rows.map(r => r[2] ?? '') } } })

test('证监会 8-K 2.02：对准最近一份季报之前的那次；下一季业绩已出就用新的；没有分项的外国公司返回空', () => {
  const q3 = [['10-Q', '2026-11-05'], ['8-K', '2026-10-15', '2.02,9.01'], ['8-K', '2026-07-16', '2.02,9.01']]
  assert.equal(latestResultDate(filings(q3), '2026-12-24'), '2026-10-15')
  // 每月经营数据也走 2.02：不当成新业绩
  assert.equal(latestResultDate(filings([['8-K', '2026-12-08', '2.02'], ...q3]), '2026-12-24'), '2026-10-15')
  assert.equal(latestResultDate(filings([['8-K', '2027-01-20', '2.02,9.01'], ...q3]), '2027-01-25'), '2027-01-20')
  assert.equal(latestResultDate(filings([['8-K', '2027-01-20', '2.02,9.01'], ...q3]), '2027-01-10'), '2026-10-15')
  assert.equal(latestResultDate(filings([['10-Q', '2026-11-05'], ['8-K', '2026-10-15', '5.02']]), '2026-12-24'), '2026-11-05')
  assert.equal(latestResultDate(filings([['6-K', '2026-10-30'], ['20-F', '2026-03-01']]), '2026-12-24'), null)
})

test('证监会逐家查：单家失败跳过，全部失败才报错', async () => {
  const opts = bad => ({ today: '2026-12-24', sleep: async () => {}, companies: [{ code: 'A', cik: 1 }, { code: 'B', cik: 2 }],
    fetchJson: async url => { if (bad.some(b => url.endsWith(`${b}.json`))) throw new Error('403'); return filings([['8-K', '2026-10-15', '2.02']]) } })
  assert.deepEqual(await fetchSecResults(opts([1])), { rows: [{ code: 'B', date: '2026-10-15' }], failed: 1 })
  await assert.rejects(fetchSecResults(opts([1, 2])), /403/)
})
