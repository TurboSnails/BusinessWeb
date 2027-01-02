import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { checkChinaEtfNotices, checkChinaQuotes, matchChinaEtfEvents, prepareChinaEtfNotices } from './rebalance-cn.mjs'

const research = fileURLToPath(new URL('../../docs/research/', import.meta.url))
const calendar = JSON.parse(gunzipSync(readFileSync(join(
  research, 'short-term-bond-end-2026-12-25/data/calendar.json.gz',
))))
const cnDays = calendar.days.XSHG.filter(day => day >= '2019-12-31' && day <= '2026-11-27')

test('核对拆分与实际报价日期，保留四宽基各自的缺价日', () => {
  assert.deepEqual(checkChinaQuotes(research, cnDays), {
    start: '2019-12-31',
    end: '2026-11-27',
    missing: ['2021-10-22'],
    broadMissing: {
      '159915': ['2021-02-08'],
      '510300': [],
      '510500': [],
      '512100': ['2022-09-02'],
    },
    broadQuoteNeighbors: {
      '159915': { previousQuote: '2021-02-05', nextQuote: '2021-02-09' },
      '512100': { previousQuote: '2022-09-01', nextQuote: '2022-09-05' },
    },
    consolidation: { date: '2022-09-02', ratio: '1:0.3656', type: '份额折算' },
    split: {
      date: '2021-10-22',
      ratio: '1:2.0000',
      type: '份额分拆',
      previousQuote: '2021-10-21',
      nextQuote: '2021-10-25',
    },
  })
})

test('原始报价四位精度不得替换公告比例，复牌不等于券商份额已经可用', () => {
  const quotes = checkChinaQuotes(research, cnDays)
  const events = matchChinaEtfEvents(quotes)
  assert.equal(events['512100'].unitsPerOldUnit, 0.36555)
  assert.equal(events['512100'].roundFractionalUnitsUp, true)
  assert.equal(events['512100'].brokerUnitsAvailableAt, null)
  assert.equal(events['512890'].brokerUnitsAvailableAt, null)
  assert.equal(events['159915'].nextQuoteOn, '2021-02-09')
  quotes.consolidation.ratio = '1:0.3655'
  assert.throws(() => matchChinaEtfEvents(quotes), /512100.*比例/)
  quotes.consolidation.ratio = '1:0.3656'
  quotes.broadQuoteNeighbors['159915'].nextQuote = '2021-02-08'
  assert.throws(() => matchChinaEtfEvents(quotes), /159915.*日期/)
  quotes.split.previousQuote = '2021-10-20'
  assert.throws(() => matchChinaEtfEvents(quotes), /512890.*日期/)
})

test('拒绝缺失、伪装或版本不符的公告，并保留已有本地文件', async t => {
  const local = mkdtempSync(join(tmpdir(), 'rebalance-cn-notices-'))
  t.after(() => rmSync(local, { recursive: true, force: true }))
  const path = join(local, '512890-split-plan.pdf')
  const quotes = checkChinaQuotes(research, cnDays)
  assert.throws(() => checkChinaEtfNotices(local, quotes), { code: 'ENOENT' })
  for (const body of ['<p>HTTP 200</p>', '%PDF-1.7\nother document']) {
    await assert.rejects(prepareChinaEtfNotices(local, async () => new Response(body)), /公告版本/)
    assert.throws(() => readFileSync(path), { code: 'ENOENT' })
  }
  writeFileSync(path, '%PDF-1.7\nexisting unverified document')
  await assert.rejects(prepareChinaEtfNotices(local, async () => assert.fail('不得替换本地文件')), /公告版本/)
  assert.equal(readFileSync(path, 'utf8'), '%PDF-1.7\nexisting unverified document')
})

test('拒绝不完整、漏交易日或把休市日标为开市的日历', () => {
  assert.throws(() => checkChinaQuotes(research, cnDays.slice(0, -1)), /范围不足/)
  assert.throws(() => checkChinaQuotes(research, cnDays.filter(day => day !== '2021-10-21')), /非交易日/)
  assert.throws(() => checkChinaQuotes(research, [...cnDays, '2021-10-23'].sort()), /报价缺口/)
})

test('拒绝同名但未核对版本的原始报价档案', t => {
  const alternative = mkdtempSync(join(tmpdir(), 'rebalance-cn-'))
  t.after(() => rmSync(alternative, { recursive: true, force: true }))
  const dir = join(alternative, 'etf-adjust-audit-2026-11-30')
  mkdirSync(dir)
  writeFileSync(join(dir, 'inputs-raw.json.gz'), '其他版本')
  assert.throws(() => checkChinaQuotes(alternative, cnDays), /版本与记录不符/)
})
