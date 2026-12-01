// Cboe 看跌看涨比长历史：存档 CSV 解析、NYSE 交易日、拼接与重叠核对、逐日追加（scripts/lib/cboe-putcall.mjs、scripts/cboe-putcall-daily.mjs）。
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { parseCboeDaily } from '../server/usDataCenter.mjs'
import { applyUpdate, buildPayload, datesToFetch, fetchDay, fetchDays } from './cboe-putcall-daily.mjs'
import {
  appendRows, compareOverlap, coverage, isNyseTradingDay, mergeSegments, missingTradingDays, nyseHolidays, nyseTradingDays,
  parseRatioArchiveCsv, parseVolumeCsv, rowFromDaily, rowsFromVolumeTables, serializeDailyFile,
} from './lib/cboe-putcall.mjs'
import { isDatasetEnvelope, unwrapDataset } from './lib/dataset-envelope.mjs'
import { envelopeFor, serializeDataset, writeDatasetFile } from './lib/dataset-specs.mjs'
import { MARKETS } from './lib/trading-calendar.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

const TOTAL_CSV = [
  'Volume and Put/Call Ratio data is compiled for the convenience of site visitors',
  ', PRODUCT: TOTAL,,EXCHANGE: Cboe,',
  'DATE,CALLS,PUTS,TOTAL,P/C Ratio',
  '11/1/2006,1401036,1271445,2672481,0.91',
  '11/2/2006,1348240,1218592,2566832,0.9',
  '11/3/2006,100,50,999,0.5', // 合计不等于看涨 + 看跌
  '11/6/2006,100,50,150,0.9', // 比率对不上
  '10/04/2019, 2175006, 2289715, 4464721, 1.05',
].join('\r\n')

test('带成交量的存档 CSV：表头写法不同也能读，合计或比率对不上的行剔除并计数', () => {
  const { rows, rejected } = parseVolumeCsv(TOTAL_CSV)
  assert.equal(rows.size, 3)
  assert.deepEqual(rows.get('2006-11-01'), { ratio: 0.91, put: 1271445, call: 1401036 })
  assert.deepEqual(rows.get('2019-10-04'), { ratio: 1.05, put: 2289715, call: 2175006 })
  assert.equal(rejected, 2)
  assert.equal(parseVolumeCsv('Trade_date,Call,Put,Total,P/C Ratio\n10/17/2003,134785,270102,404887,2\n').rows.get('2003-10-17').ratio, 2)
})

test('早期比率存档：只有总量的行与带股票 / 指数列的行都能读', () => {
  const text = 'DATE,TOTAL VOLUME P/C RATIO,INDEX P/C RATIO,EQUITY P/C RATIO,"note\n"\n9/27/1995,0.79,,,\n10/21/2003,0.7,1.27,0.59\n2/30/1999,0.5,,,\n'
  const { rows, rejected } = parseRatioArchiveCsv(text)
  assert.deepEqual(rows.get('1995-09-27'), { total: 0.79, index: null, equity: null })
  assert.deepEqual(rows.get('2003-10-21'), { total: 0.7, index: 1.27, equity: 0.59 })
  assert.equal(rejected, 1)
})

test('NYSE 交易日：规则假日、补休、特殊休市，与 trading-calendar.mjs 已录入的 2026–2027 一致', () => {
  for (const year of [2026, 2027]) {
    const listed = MARKETS.us.closed.map(([d]) => d).filter(d => d.startsWith(`${year}-`)).sort()
    assert.deepEqual([...nyseHolidays(year)].sort(), listed, String(year))
  }
  assert.equal(isNyseTradingDay('2021-12-31'), true) // 2022 元旦落在周六，不提前补休
  assert.equal(isNyseTradingDay('2021-12-24'), false) // 圣诞节周六 → 周五休
  assert.equal(isNyseTradingDay('2022-06-20'), false) // 六月节周日 → 周一休
  assert.equal(isNyseTradingDay('2021-06-18'), true) // 六月节 2022 年才成为休市日
  assert.equal(isNyseTradingDay('2019-04-19'), false) // 耶稣受难日
  assert.equal(isNyseTradingDay('2025-01-09'), false) // 卡特国葬
  assert.equal(isNyseTradingDay('2012-10-30'), false) // 飓风桑迪
  assert.equal(isNyseTradingDay('2026-11-27'), true) // 感恩节次日半日市仍交易
  assert.deepEqual(nyseTradingDays('2026-11-25', '2026-11-30'), ['2026-11-25', '2026-11-27', '2026-11-30'])
})

const dailyFixture = (date, total = 0.83) => ({
  date,
  total: { ratio: total, callVolume: 5541673, putVolume: 4625479 },
  equity: { ratio: 0.58, callVolume: 1987376, putVolume: 1161329 },
  index: { ratio: 1.08, callVolume: 2206844, putVolume: 2376254 },
})

test('日页面：没有数据的日子（optionsData:null）返回 null；解析结果转成紧凑行', () => {
  assert.equal(parseCboeDaily('{\\"data\\":{\\"optionsData\\":null,\\"selectedDate\\":\\"2026-11-26\\",\\"minDate\\":\\"2019-10-07\\"}}'), null)
  assert.deepEqual(rowFromDaily(dailyFixture('2026-11-27')), ['2026-11-27', 0.83, 0.58, 1.08, 4625479, 5541673, 1161329, 1987376, 2376254, 2206844])
})

test('拼接：新来源覆盖旧来源，记录每段实际采用的范围；重叠核对数出不一致与平均差', () => {
  const old = new Map([['2006-10-31', ['2006-10-31', 0.8]], ['2006-11-01', ['2006-11-01', 0.92, 0.65, 1.53, 1, 2, 3, 4, 5, 6]]])
  const vol = { total: parseVolumeCsv(TOTAL_CSV).rows }
  const newer = rowsFromVolumeTables(vol)
  assert.deepEqual(newer.get('2006-11-01'), ['2006-11-01', 0.91, null, null, 1271445, 1401036])
  const { rows, ranges } = mergeSegments([{ id: 'old', rows: old }, { id: 'new', rows: newer }])
  assert.equal(rows.find(r => r[0] === '2006-11-01')[1], 0.91)
  assert.deepEqual(ranges.map(r => [r.source, r.from, r.to, r.rows]), [['old', '2006-10-31', '2006-10-31', 1], ['new', '2006-11-01', '2019-10-04', 3]])
  const check = compareOverlap(old, newer, { label: 't' })
  assert.equal(check.days, 1)
  assert.equal(check.ratioDiff.total, 1)
  assert.equal(check.volumeDiff.total, 1)
  assert.equal(check.meanDiff.total, -0.01)
  assert.deepEqual(check.examples[0], { date: '2006-11-01', series: 'total', a: 0.92, b: 0.91 })
})

test('缺失交易日只数交易日，不把周末和假日算进去', () => {
  const rows = [['2026-11-24', 1], ['2026-11-27', 1]]
  assert.deepEqual(missingTradingDays(rows, '2026-11-24', '2026-11-30'), ['2026-11-25', '2026-11-30'])
})

test('逐日追加：新行覆盖同日旧行；没数据的交易日登记缺失，补到后删除；还没发布的不算缺失', () => {
  const existing = [['2026-11-24', 0.9], ['2026-11-25', 0.95]]
  const out = appendRows(existing, [['2026-11-25', 0.96], ['2026-11-27', 0.83]], { missing: ['2026-11-20', '2026-11-27'], empty: ['2026-11-23'], pending: ['2026-11-30'] })
  assert.deepEqual(out.rows.map(r => r.join(':')), ['2026-11-24:0.9', '2026-11-25:0.96', '2026-11-27:0.83'])
  assert.deepEqual(out.missing, ['2026-11-20', '2026-11-23'])
  // 只有指数比、缺总量比的行仍登记为缺失
  assert.deepEqual(appendRows([['2003-10-20', null, null, 1.09]], [], { missing: ['2003-10-20'] }).missing, ['2003-10-20'])
})

test('日常取数：最后一行之后的交易日 + 近 20 天登记缺失的日子；结果并进载荷，最后一段延长', () => {
  const payload = {
    rows: [['2026-11-20', 0.9], ['2026-11-24', 0.9]],
    missing: ['2026-10-01', '2026-11-23'],
    segments: [{ source: 'daily-page', from: '2019-10-07', to: '2026-11-24', rows: 2 }],
  }
  assert.deepEqual(datesToFetch(payload, '2026-11-30'), ['2026-11-23', '2026-11-25', '2026-11-27', '2026-11-30'])
  const results = new Map([
    ['2026-11-23', { status: 'ok', row: ['2026-11-23', 0.88] }],
    ['2026-11-25', { status: 'empty' }],
    ['2026-11-27', { status: 'ok', row: rowFromDaily(dailyFixture('2026-11-27')) }],
    ['2026-11-30', { status: 'empty' }],
  ])
  const next = applyUpdate(payload, results, [], '2026-11-30')
  assert.deepEqual(next.rows.map(r => r[0]), ['2026-11-20', '2026-11-23', '2026-11-24', '2026-11-27'])
  // 11-25 确认没有数据登记缺失；11-30 是最近一个交易日，可能还没发布，不登记
  assert.deepEqual(next.missing, ['2026-10-01', '2026-11-25'])
  assert.deepEqual(next.segments.at(-1), { source: 'daily-page', from: '2019-10-07', to: '2026-11-27', rows: 4 })
  assert.equal(next.coverage.equity.rows, 1)
})

test('取一天：网络错误重试后成功；比率对不上不重试；页面回落到别的日期算没有数据', async () => {
  let calls = 0
  const flaky = async date => { calls++; if (calls < 3) throw new Error('HTTP 503'); return dailyFixture(date) }
  const ok = await fetchDay('2026-11-27', { fetcher: flaky, wait: async () => {} })
  assert.equal(ok.status, 'ok')
  assert.equal(calls, 3)
  let invalidCalls = 0
  await assert.rejects(fetchDay('2026-11-27', { fetcher: async () => { invalidCalls++; throw new Error('Cboe total data is invalid') }, wait: async () => {} }), /invalid/)
  assert.equal(invalidCalls, 1)
  assert.deepEqual(await fetchDay('2026-11-26', { fetcher: async () => dailyFixture('2026-11-27'), wait: async () => {} }), { status: 'empty' })
  const { results, errors } = await fetchDays(['2026-11-25', '2026-11-27'], { fetcher: async date => (date === '2026-11-25' ? null : dailyFixture(date)), wait: async () => {}, pause: 0 })
  assert.equal(results.get('2026-11-25').status, 'empty')
  assert.equal(results.get('2026-11-27').status, 'ok')
  assert.deepEqual(errors, [])
})

test('外壳：登记规则生成合规外壳，逐行排版可解析，内容不变不重写', () => {
  const rows = [['2026-11-24', 0.9, 0.6, 1.2, 9, 10, 6, 10, 12, 10], ['2026-11-27', 0.83, 0.58, 1.08, 4625479, 5541673, 1161329, 1987376, 2376254, 2206844]]
  const payload = buildPayload({ rows, ranges: [{ source: 'daily-page', from: '2026-11-24', to: '2026-11-27', rows: 2 }], overlap: [], junction: null, missing: ['2026-11-25'], rejected: {} })
  const envelope = envelopeFor('cboe-putcall-daily.json', payload)
  assert.ok(isDatasetEnvelope(envelope))
  const { meta } = unwrapDataset(envelope)
  assert.equal(meta.asOf, '2026-11-27')
  assert.equal(meta.calendar, 'us')
  // 最近 5 行范围内有缺失日 → partial
  assert.equal(meta.status, 'partial')
  const text = serializeDataset('cboe-putcall-daily.json', envelope)
  assert.equal(text, serializeDailyFile(envelope))
  assert.deepEqual(JSON.parse(text), envelope)
  assert.equal(text.split('\n').filter(line => line.startsWith('["2026-')).length, 2)
  const dir = mkdtempSync(join(tmpdir(), 'cboe-pc-'))
  const file = join(dir, 'cboe-putcall-daily.json')
  assert.equal(writeDatasetFile(file, payload), true)
  assert.equal(writeDatasetFile(file, payload), false)
})

test('已提交的长历史文件：外壳合规、日期升序且不重复、覆盖 2006-11 以来三条比值', { skip: !existsSync(join(ROOT, 'public/data/cboe-putcall-daily.json')) }, () => {
  const body = JSON.parse(readFileSync(join(ROOT, 'public/data/cboe-putcall-daily.json'), 'utf8'))
  const { meta, data } = unwrapDataset(body)
  assert.ok(meta)
  const dates = data.rows.map(r => r[0])
  for (let i = 1; i < dates.length; i++) assert.ok(dates[i] > dates[i - 1], `${dates[i - 1]} → ${dates[i]}`)
  assert.equal(meta.asOf, dates.at(-1))
  const cov = coverage(data.rows)
  for (const name of ['total', 'equity', 'index']) assert.ok(cov[name].from <= '2006-11-01', `${name} 从 ${cov[name].from} 开始`)
  for (const d of data.missing) assert.ok(isNyseTradingDay(d), `${d} 不是交易日却登记为缺失`)
  for (const r of data.rows) for (const v of r.slice(1, 4)) assert.ok(v === null || (v > 0 && v < 10), `${r[0]} 比值异常 ${v}`)
})
