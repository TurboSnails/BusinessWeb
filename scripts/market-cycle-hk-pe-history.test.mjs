import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  HSI_OFFICIAL_DAILY_SOURCE, ENIU_HSI_PE_STOPPED_ON, collectHsiPeHistory, eniuArchiveRowsToBody,
  hsiPe5yPercentile, isEniuHsiPeStopped, loadVerifiedEniuArchive, parseHsiPeHistory,
  parseOfficialDaily, spliceOfficialDaily,
} from './market-cycle-hk-pe-history.mjs'

const dayList = (from, count) => Array.from({ length: count }, (_, i) => new Date(Date.parse(from) + i * 864e5).toISOString().slice(0, 10))
const liveDates = dayList('2021-10-18', 2300).filter(d => ![0, 6].includes(new Date(d).getUTCDay())).filter(d => d <= '2026-10-16')
const stoppedDates = dayList('2021-10-18', 2300).filter(d => ![0, 6].includes(new Date(d).getUTCDay())).filter(d => d <= ENIU_HSI_PE_STOPPED_ON)

test('isEniuHsiPeStopped only after the registered stop date', () => {
  assert.equal(isEniuHsiPeStopped(ENIU_HSI_PE_STOPPED_ON, '2026-10-30'), false)
  assert.equal(isEniuHsiPeStopped(ENIU_HSI_PE_STOPPED_ON, '2026-11-14'), true)
  assert.equal(isEniuHsiPeStopped('2026-10-16', '2026-11-14'), true)
  assert.equal(isEniuHsiPeStopped('2026-11-01', '2026-11-14'), false)
})

test('collector still emits a frozen reference after the stop date instead of failing freshness', async () => {
  const issues = []
  const body = { date: stoppedDates, pe: stoppedDates.map((_, i) => 12 + (i % 9) / 2) }
  const out = await collectHsiPeHistory({
    now: '2026-11-14T10:00:00.000Z',
    issue: s => issues.push(s),
    get: async () => body,
    readOfficialDaily: null,
  })
  assert.equal(issues.length, 0)
  assert.equal(out.length, 1)
  assert.equal(out[0].metricId, 'pe_history_5y_percentile')
  assert.equal(out[0].observationDate, ENIU_HSI_PE_STOPPED_ON)
  assert.match(out[0].description, /来源已停更（截至 2026-10-30）/)
  const expected = hsiPe5yPercentile(parseHsiPeHistory(body, '2026-11-14'))
  assert.equal(out[0].value, Number(expected.value.toFixed(1)))
})

test('before the stop date, stale gaps still fail closed; after stop, short history is kept as frozen reference', async () => {
  const issues = []
  const live = await collectHsiPeHistory({
    now: '2026-10-20T10:00:00.000Z',
    issue: s => issues.push(s),
    get: async () => ({ date: liveDates, pe: liveDates.map((_, i) => 12 + (i % 9) / 2) }),
    readOfficialDaily: null,
  })
  assert.equal(live.length, 1)
  assert.ok(!live[0].description.includes('来源已停更'))
  const staleBeforeStop = await collectHsiPeHistory({
    now: '2026-10-20T10:00:00.000Z',
    issue: s => issues.push(s),
    get: async () => {
      const dates = liveDates.filter(d => d <= '2026-10-01')
      return { date: dates, pe: dates.map((_, i) => 12 + (i % 9) / 2) }
    },
    readOfficialDaily: null,
  })
  assert.deepEqual(staleBeforeStop, [])
  assert.match(issues.at(-1), /超过14天/)
})

const peOf = (_, i) => 12 + (i % 9) / 2
const officialArchive = (dates, pick) => ({ version: 1, series: { hsi: dates.map((d, i) => [d, 20000 + i, pick(d, i), 3.1]) } })
const officialDates = dayList('2026-10-01', 45).filter(d => ![0, 6].includes(new Date(d).getUTCDay())).filter(d => d <= '2026-11-13')

test('亿牛停更后接恒生官方日报 PE：重叠期一致才拼接，观测日前移到官方最新一天', async () => {
  const eniu = { date: stoppedDates, pe: stoppedDates.map(peOf) }
  const eniuPe = new Map(stoppedDates.map((d, i) => [d, peOf(d, i)]))
  // 重叠期与亿牛差 0.01（四舍五入级别），停更后官方给 13.5
  const archive = officialArchive(officialDates, d => (eniuPe.has(d) ? Math.round((eniuPe.get(d) + 0.01) * 100) / 100 : 13.5))
  const issues = []
  const out = await collectHsiPeHistory({ now: '2026-11-14T10:00:00.000Z', issue: s => issues.push(s), get: async () => eniu, readOfficialDaily: async () => archive })
  assert.deepEqual(issues, [])
  assert.equal(out[0].observationDate, '2026-11-13')
  assert.match(out[0].description, /亿牛序列止于 2026-10-30，其后接恒生官方每日指数报表PE/)
  assert.doesNotMatch(out[0].description, /来源已停更/)
  const rows = spliceOfficialDaily(parseHsiPeHistory(eniu, '2026-11-14'), parseOfficialDaily(archive, '2026-11-14')).rows
  assert.equal(out[0].value, Number(hsiPe5yPercentile(rows).value.toFixed(1)))
})

test('重叠期对不上、重叠太短或存档读不到时不拼接，沿用冻结窗口并记问题', async () => {
  const eniu = { date: stoppedDates, pe: stoppedDates.map(peOf) }
  for (const [archive, reason] of [
    [officialArchive(officialDates, () => 30), /最大差/],
    [officialArchive(officialDates.filter(d => d > '2026-10-26'), () => 13.5), /重叠仅/],
    [new Error('ENOENT'), /读恒生官方日报存档失败/],
  ]) {
    const issues = []
    const out = await collectHsiPeHistory({
      now: '2026-11-14T10:00:00.000Z', issue: s => issues.push(s), get: async () => eniu,
      readOfficialDaily: async () => { if (archive instanceof Error) throw archive; return archive },
    })
    assert.equal(out[0].observationDate, ENIU_HSI_PE_STOPPED_ON)
    assert.match(out[0].description, /来源已停更/)
    assert.match(issues.join('\n'), reason)
  }
})

test('官方日报解析：过滤无效、未来、重复行并按日期排序', () => {
  const rows = parseOfficialDaily({ series: { hsi: [['2026-11-03', 1, 12.5, 3], ['2026-11-02', 1, 12.4, 3], ['2026-11-03', 1, 99, 3], ['bad', 1, 12, 3], ['2026-11-04', 1, null, 3], ['2026-12-01', 1, 12, 3]] } }, '2026-11-14')
  assert.deepEqual(rows, [{ date: '2026-11-02', pe: 12.4 }, { date: '2026-11-03', pe: 12.5 }])
  assert.deepEqual(parseOfficialDaily(null, '2026-11-14'), [])
})

test('仓库里的恒生官方日报存档与亿牛冻结窗口能接上（真实数据：重叠 ≥ 10 天、差 ≤ 0.1）', async () => {
  const { HSI_OFFICIAL_DAILY_FILE } = await import('./market-cycle-hk-pe-history.mjs')
  const official = parseOfficialDaily(JSON.parse(readFileSync(HSI_OFFICIAL_DAILY_FILE, 'utf8')), '2099-12-31')
  assert.ok(official.some(r => r.date > ENIU_HSI_PE_STOPPED_ON), '官方日报应有停更日之后的数据')
  assert.ok(official.filter(r => r.date <= ENIU_HSI_PE_STOPPED_ON).length >= 10, '官方日报与亿牛窗口至少重叠 10 天')
})

test('loadVerifiedEniuArchive：sha256 与 manifest 首末日/行数一致', async () => {
  const loaded = await loadVerifiedEniuArchive()
  assert.equal(loaded.meta.last, ENIU_HSI_PE_STOPPED_ON)
  assert.equal(loaded.body.date.at(-1), ENIU_HSI_PE_STOPPED_ON)
  assert.equal(loaded.body.date.length, loaded.meta.rows)
  assert.match(loaded.meta.sha256, /^[0-9a-f]{64}$/)
  const parsed = parseHsiPeHistory(loaded.body, '2099-12-31')
  assert.equal(parsed.at(-1).date, ENIU_HSI_PE_STOPPED_ON)
})

test('eniuArchiveRowsToBody 跳过空 PE 并拒绝空表', () => {
  assert.deepEqual(eniuArchiveRowsToBody([['2026-10-29', 12.5, 1], ['2026-10-30', null, 2], ['2026-10-31', 13, 3]]), {
    date: ['2026-10-29', '2026-10-31'], pe: [12.5, 13],
  })
  assert.throws(() => eniuArchiveRowsToBody([]), /无效/)
})

test('断网：真实本地存档 + 官方日报可拼到存档最新交易日；描述含降级与样本差异', async () => {
  const { HSI_OFFICIAL_DAILY_FILE } = await import('./market-cycle-hk-pe-history.mjs')
  const officialBody = JSON.parse(readFileSync(HSI_OFFICIAL_DAILY_FILE, 'utf8'))
  const official = parseOfficialDaily(officialBody, '2099-12-31')
  const expectedLast = official.at(-1).date
  assert.ok(expectedLast > ENIU_HSI_PE_STOPPED_ON, '官方日报应新于亿牛停更日')
  const issues = []
  const out = await collectHsiPeHistory({
    now: `${expectedLast}T12:00:00.000Z`,
    issue: s => issues.push(s),
    get: async () => { throw new Error('fetch failed(UND_ERR_CONNECT_TIMEOUT: Connect Timeout Error)') },
    // undefined → 读仓库官方日报；存档走默认 loadVerifiedEniuArchive
  })
  assert.equal(out.length, 1)
  assert.equal(out[0].observationDate, expectedLast)
  assert.match(out[0].description, /降级为研究存档|改用已校验本地存档/)
  assert.equal(out[0].source, HSI_OFFICIAL_DAILY_SOURCE)
  assert.match(out[0].description, /样本数可能与 t\/60 不同/)
  assert.match(out[0].description, /其后接恒生官方每日指数报表PE/)
  assert.match(issues.join('\n'), /t\/60 取数失败/)
  const rows = spliceOfficialDaily(
    parseHsiPeHistory((await loadVerifiedEniuArchive()).body, expectedLast),
    official,
  ).rows
  assert.equal(out[0].value, Number(hsiPe5yPercentile(rows).value.toFixed(1)))
})

test('取数失败后本地存档降级：拼不上或无官方日报时失败关闭，不发冻结读数', async () => {
  const archiveBody = { date: stoppedDates, pe: stoppedDates.map(peOf) }
  const readEniuArchive = async () => ({
    body: archiveBody,
    meta: {
      url: 'https://eniu.com/chart/peindex/hkhsi/t/all',
      fetchedAt: '2026-11-30T19:19:15Z',
      rows: stoppedDates.length,
      first: stoppedDates[0],
      last: ENIU_HSI_PE_STOPPED_ON,
      sha256: 'a'.repeat(64),
      path: 'docs/research/three-market-sizing-2026-12-01/inputs.json.gz',
    },
  })
  const fetchFail = async () => { throw new Error('fetch failed(UND_ERR_CONNECT_TIMEOUT)') }

  const noOfficial = []
  const outNoOfficial = await collectHsiPeHistory({
    now: '2026-12-17T10:00:00.000Z', issue: s => noOfficial.push(s), get: fetchFail,
    readEniuArchive, readOfficialDaily: null,
  })
  assert.deepEqual(outNoOfficial, [])
  assert.match(noOfficial.join('\n'), /拒绝发布过旧冻结读数/)

  const badOverlap = []
  const outBad = await collectHsiPeHistory({
    now: '2026-12-17T10:00:00.000Z', issue: s => badOverlap.push(s), get: fetchFail,
    readEniuArchive,
    readOfficialDaily: async () => officialArchive(officialDates, () => 30),
  })
  assert.deepEqual(outBad, [])
  assert.match(badOverlap.join('\n'), /拒绝发布过旧冻结读数/)
  assert.doesNotMatch(badOverlap.join('\n'), /沿用亿牛冻结窗口/)
})

test('本地存档校验失败时与取数失败一并失败关闭', async () => {
  const issues = []
  const out = await collectHsiPeHistory({
    now: '2026-12-17T10:00:00.000Z',
    issue: s => issues.push(s),
    get: async () => { throw new Error('fetch failed(ETIMEDOUT)') },
    readEniuArchive: async () => { throw new Error('亿牛本地存档 sha256 不符') },
  })
  assert.deepEqual(out, [])
  assert.match(issues.at(-1), /本地存档不可用/)
  assert.match(issues.at(-1), /sha256 不符/)
})
