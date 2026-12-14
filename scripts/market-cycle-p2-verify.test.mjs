import test from 'node:test'
import assert from 'node:assert/strict'
import { SZSE_ETF_WHITELIST } from './market-cycle-auto.mjs'
import { hkSourceUrl } from './market-cycle-hk-universe.mjs'
import {
  consecutiveWeekGaps,
  breadthWeekEndings,
  verifyPublishedUniverses,
  verifySzseEtfFacts,
  verifyCsi300ContinuousWeeks,
  verifyP2FromDisk,
} from './market-cycle-p2-verify.mjs'

test('连续周：相邻 weekEnding 恰好差 7 天才算连续', () => {
  assert.deepEqual(consecutiveWeekGaps(['2026-10-17', '2026-10-24', '2026-10-31']).gaps, [])
  assert.deepEqual(consecutiveWeekGaps(['2026-10-17', '2026-10-31']).gaps, [{ from: '2026-10-17', to: '2026-10-31', days: 14 }])
  assert.deepEqual(consecutiveWeekGaps(['2026-10-31', '2026-10-17', '2026-10-24']).weeks, ['2026-10-17', '2026-10-24', '2026-10-31'])
})

test('名单核对：官方来源与成分数；恒科必须 50（2026-12-07 起）', () => {
  const good = {
    universes: {
      csi300: { status: 'ok', codes: Array.from({ length: 300 }, (_, i) => String(i).padStart(6, '0')), source: 'https://oss-ch.csindex.com.cn/static/html/csindex/public/uploads/file/autofile/cons/000300cons.xls' },
      hsi: { status: 'ok', codes: Array.from({ length: 95 }, (_, i) => String(i).padStart(5, '0')), source: hkSourceUrl('hsi') },
      hstech: { status: 'ok', codes: Array.from({ length: 50 }, (_, i) => String(i).padStart(5, '0')), source: hkSourceUrl('hstech') },
    },
  }
  assert.equal(verifyPublishedUniverses(good).ok, true)
  const badSrc = structuredClone(good)
  badSrc.universes.hsi.source = 'https://example.com/hsi.csv'
  assert.ok(verifyPublishedUniverses(badSrc).problems.some(p => p.includes('白名单')))
  const badTech = structuredClone(good)
  badTech.universes.hstech.codes = badTech.universes.hstech.codes.slice(0, 30)
  assert.ok(verifyPublishedUniverses(badTech).problems.some(p => p.includes('hstech')))
})

test('深市 ETF：白名单 5 只，缺一只即失败', () => {
  assert.equal(SZSE_ETF_WHITELIST.length, 5)
  const facts = SZSE_ETF_WHITELIST.map(w => ({
    metricId: `etf_shares_${w.code}`, market: w.market, value: 1, observationDate: '2026-11-30',
    source: 'https://www.szse.cn/api/report/ShowReport?SHOWTYPE=xlsx&CATALOGID=1945&TABKEY=tab1',
  }))
  assert.equal(verifySzseEtfFacts(facts).ok, true)
  assert.deepEqual(verifySzseEtfFacts(facts.slice(1)).missing, [SZSE_ETF_WHITELIST[0].code])
})

test('沪深300 连续周：至少 4 周 available 且无缺口', () => {
  const row = date => ({ id: 'breadth', available: true, date, values: { breadth: 25 } })
  const report = {
    records: [
      { weekEnding: '2026-10-17', markets: { csi300: { rows: [row('2026-10-16')] } } },
      { weekEnding: '2026-10-24', markets: { csi300: { rows: [row('2026-10-23')] } } },
      { weekEnding: '2026-10-31', markets: { csi300: { rows: [row('2026-10-26')] } } },
      { weekEnding: '2026-11-07', markets: { csi300: { rows: [row('2026-11-04')] } } },
      { weekEnding: '2026-11-14', markets: { csi300: { rows: [{ id: 'breadth', available: false, date: '2026-11-13' }] } } },
    ],
  }
  assert.deepEqual(breadthWeekEndings(report, 'csi300'), ['2026-10-17', '2026-10-24', '2026-10-31', '2026-11-07'])
  assert.equal(verifyCsi300ContinuousWeeks(report, { minWeeks: 4 }).ok, true)
  assert.equal(verifyCsi300ContinuousWeeks(report, { minWeeks: 5 }).ok, false)
})

test('落盘验收：universes / 深市 ETF / 沪深300 近四周连续周报宽度均通过', () => {
  const r = verifyP2FromDisk({ minWeeks: 4 })
  assert.equal(r.universe.ok, true, r.universe.problems.join('；'))
  assert.equal(r.szse.ok, true, `缺深市ETF ${r.szse.missing.join(',')}`)
  assert.equal(r.szse.whitelistSize, 5)
  assert.equal(r.weeks.ok, true, `连续周缺口 ${JSON.stringify(r.weeks.gaps)} weeks=${r.weeks.weeks}`)
  assert.ok(r.weeks.weekCount >= 4)
  assert.equal(r.universe.counts.csi300, 300)
  assert.equal(r.universe.counts.hstech, 50)
  assert.ok(r.universe.counts.hsi >= 80 && r.universe.counts.hsi <= 120)
  assert.equal(r.ok, true)
})
