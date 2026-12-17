import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { bondAlert, buildAlerts, lastTradeDateFor, monitorCodes, normalizeRow, upcomingPeriods } from './lib/cbond-guide-alerts.mjs'
import { unwrapDataset } from './lib/dataset-envelope.mjs'
import { envelopeFor } from './lib/dataset-specs.mjs'

const AS_OF = '2026-12-07'

test('核对过的兑付日期和原件覆盖推算值，投资者到账日与登记日分开', () => {
  const overrides = JSON.parse(readFileSync(new URL('../data-raw/cbond-guide/overrides.json', import.meta.url), 'utf8'))
  for (const [code, payment, id] of [['113042', '2027-01-25', '1225721518'], ['123091', '2026-12-23', '1225730523'], ['127110', '2027-01-06', '1225729288']]) {
    const row = normalizeRow({ ...guanghe, SECURITY_CODE: code, EXECUTE_REASON_SH: code === '127110' ? '4' : '5' })
    const result = bondAlert(row, '', overrides[code], '2026-12-17')
    assert.equal(result.dateSource, 'override')
    assert.ok(result.officialUrl.endsWith('/' + id + '.PDF'))
    assert.equal(result.paymentDate, payment)
    assert.ok(result.lastTradeDate < result.lastConvertDate && result.recordDate < payment)
  }
})
const CHECKED = '2026-12-06T16:40:00.000Z'
const guanghe = {
  SECURITY_CODE: '127110', SECURITY_NAME_ABBR: '广核转债',
  EXECUTE_REASON_SH: '4', NOTICE_DATE_SH: '2026-12-02 00:00:00', RECORD_DATE_SH: '2026-12-28 00:00:00',
  EXECUTE_PRICE_SH: '100.19', TRANSFER_END_DATE: '2026-12-28 00:00:00', EXPIRE_DATE: '2026-12-29 00:00:00',
}
const changhai = {
  SECURITY_CODE: '123091', SECURITY_NAME_ABBR: '长海转债',
  EXECUTE_REASON_SH: 5, NOTICE_DATE_SH: '2026-11-18 00:00:00', RECORD_DATE_SH: '2026-12-22 00:00:00',
  EXECUTE_PRICE_SH: 111, TRANSFER_END_DATE: '2026-12-22 00:00:00', EXPIRE_DATE: '2026-12-23 00:00:00',
}
const dinglong = {
  SECURITY_CODE: '123255', SECURITY_NAME_ABBR: '鼎龙转债',
  EXECUTE_REASON_SH: '6', NOTICE_DATE_SH: '2026-11-19 00:00:00',
  TRANSFER_END_DATE: '2031-04-01 00:00:00', EXPIRE_DATE: '2031-04-02 00:00:00',
}
const classify = (row, override) => bondAlert(normalizeRow(row), row.SECURITY_CODE, override, AS_OF)

test('广核强赎与长海到期均从登记日往前数三个交易日', () => {
  const redeem = classify(guanghe)
  assert.equal(redeem.status, 'alert')
  assert.equal(redeem.kind, 'redeem')
  assert.equal(redeem.noticeDate, '2026-12-02')
  assert.equal(redeem.lastTradeDate, '2026-12-23')
  assert.equal(redeem.lastConvertDate, '2026-12-28')
  assert.equal(redeem.dateSource, 'rule')
  assert.equal(redeem.redeemPrice, 100.19)
  assert.equal(redeem.officialUrl, 'https://www.cninfo.com.cn/new/fulltextSearch?keyWord=%E5%B9%BF%E6%A0%B8%E8%BD%AC%E5%80%BA%20%E8%B5%8E%E5%9B%9E')

  const maturity = classify(changhai)
  assert.equal(maturity.status, 'alert')
  assert.equal(maturity.kind, 'maturity')
  assert.equal(maturity.recordDate, '2026-12-22')
  assert.equal(maturity.lastTradeDate, '2026-12-17')
  assert.equal(maturity.redeemPrice, 111)
})

test('已人工核查的最后交易日及公告优先，源清单仍提供缺省字段', () => {
  const officialUrl = 'https://static.cninfo.com.cn/finalpage/2026-12-02/1225700495.PDF'
  const actual = classify(guanghe, {
    verifiedAt: '2026-12-07', officialUrl, lastTradeDate: '2026-12-23',
    lastConvertDate: '2026-12-28', redeemPrice: 100.19, note: '赎回价含息含税',
  })
  assert.equal(actual.dateSource, 'override')
  assert.equal(actual.officialUrl, officialUrl)
  assert.equal(actual.lastTradeDate, '2026-12-23')
  assert.equal(actual.recordDate, '2026-12-28')
  assert.equal(actual.note, '赎回价含息含税')
  assert.equal(classify(guanghe, { lastTradeDate: '2026-12-22' }).lastTradeDate, '2026-12-22')
})

test('原因 6 及字段为空的已查券 clear，摘牌没有可靠的交易截止时 unknown', () => {
  const clear = classify(dinglong)
  assert.equal(clear.status, 'clear')
  assert.match(clear.note, /不提前赎回/)
  const blank = { SECURITY_CODE: '113042', SECURITY_NAME_ABBR: '上银转债', EXECUTE_REASON_SH: null, RECORD_DATE_SH: '', NOTICE_DATE_SH: null }
  assert.deepEqual(classify(blank), { name: '上银转债', status: 'clear' })
  const delist = classify({ ...blank, DELIST_DATE: '2026-12-29' })
  assert.equal(delist.kind, 'delist')
  assert.equal(delist.status, 'unknown')
})

test('登记日缺失、无效或跨出覆盖均不给最后交易日', () => {
  for (const value of [null, '2026-02-31', '2028-01-05', '2026-01-05']) {
    const alert = classify({ ...changhai, RECORD_DATE_SH: value })
    assert.equal(alert.status, 'unknown')
    assert.equal(alert.lastTradeDate, undefined)
  }
  assert.equal(lastTradeDateFor('2027-01-06'), '2026-12-31')
})

test('监控范围是持仓、最新名单、最近两期及 sleeves 的并集，排除已结束', () => {
  const ledger = {
    holdings: [{ code: '127110' }, { code: '123091' }],
    latestRanking: { picks: [['123091'], ['113042']] },
    rankings: [{ picks: [['111000']] }, { picks: [['127061'], ['127110']] }, { picks: [['110081']] }],
    sleeves: ['127056', '127061'],
    ended: [['127061', '2026-12-02', 'redeem', '2026-12-07']],
  }
  assert.deepEqual(monitorCodes(ledger), ['110081', '113042', '123091', '127056', '127110'])
})

test('查不到的代码进入 failed 并保持 unknown，载荷与巡检外壳各自保留 calendar', () => {
  const ledger = {
    holdings: [{ code: '123255' }, { code: '127110' }],
    latestRanking: { rankDate: '2026-11-30', picks: [] },
    rankings: [], sleeves: [], ended: [], bonds: { '127110': { name: '广核转债' } },
  }
  const payload = buildAlerts({ ledger, rows: [dinglong], overrides: {}, asOf: AS_OF, checkedAt: CHECKED, generatedAt: CHECKED })
  assert.deepEqual(payload.coverage, { rankDate: '2026-11-30', codes: ['123255', '127110'], failed: ['127110'] })
  assert.equal(payload.bonds['127110'].status, 'unknown')
  const { meta, data } = unwrapDataset(envelopeFor('public/data/cbond-guide/alerts.json', payload))
  assert.equal(meta.calendar, 'cn')
  assert.equal(meta.asOf, AS_OF)
  assert.equal(meta.source[0].fetchedAt, CHECKED)
  assert.equal(meta.status, 'partial')
  assert.deepEqual(data, payload)
})

test('给出最多 12 个完整周期，成交日不跨出日历覆盖', () => {
  const upcoming = upcomingPeriods(AS_OF)
  assert.equal(upcoming.length, 12)
  assert.deepEqual(upcoming[0], { rankDate: '2026-12-31', execDate: '2027-01-04' })
  assert.deepEqual(upcoming.at(-1), { rankDate: '2027-11-30', execDate: '2027-12-01' })
  assert.deepEqual(upcomingPeriods('2027-12-01'), [])
  assert.equal(upcomingPeriods('2026-05-31').length, 12)
})
