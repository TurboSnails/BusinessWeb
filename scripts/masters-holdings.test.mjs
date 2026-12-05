import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { buildPayload } from './masters-holdings.mjs'

const fixtures = new URL('./fixtures/masters-13f/', import.meta.url)
const read = name => readFileSync(new URL(name, fixtures), 'utf8')
const druck = payload => payload.masters.find(master => master.slug === 'druckenmiller')
const current = { form: '13F-HR', accessionNumber: '0001536411-26-000001', reportDate: '2026-09-30', filingDate: '2026-11-16', primaryDocument: 'primary_doc.xml' }
const proposed = { ...current, form: '13F-HR/A', accessionNumber: '0001536411-26-000002', filingDate: '2026-11-20' }
const prior = { ...current, accessionNumber: '0001536411-26-000003', reportDate: '2026-06-30', filingDate: '2026-08-14' }
const columns = rows => Object.fromEntries(Object.keys(current).map(key => [key, rows.map(row => row[key])]))

function fakeNet({ failCik, previous, cusipMap = {}, amendmentType, previousFiling = prior, newest = current } = {}) {
  const figiRequested = []
  const fetched = []
  return {
    now: new Date('2026-12-05T00:00:00Z'),
    previous, cusipMap, figiRequested, fetched,
    async fetchJson(url) {
      fetched.push(url)
      if (url.endsWith('index.json')) return { directory: { item: [{ name: 'primary_doc.xml' }, { name: 'table.xml' }] } }
      if (url.endsWith('older.json')) return columns([previousFiling])
      if (failCik && url.includes(failCik)) throw new Error('SEC 不可用')
      if (url.includes('1536411')) {
        const legacy = { ...current, reportDate: '2005-12-30', filingDate: '2006-02-08' }
        const recent = amendmentType ? [proposed, newest, legacy] : [newest, legacy]
        return { filings: { recent: columns(recent), files: [{ name: 'older.json' }] } }
      }
      return { filings: { recent: columns([]), files: [] } }
    },
    async fetchText(url) {
      fetched.push(url)
      if (url.endsWith('primary_doc.xml')) return `<n:amendmentType>${amendmentType}</n:amendmentType>`
      return read(url.includes('26000001') ? 'infotable-2026q3.xml' : 'infotable-2026q2.xml')
    },
    async postJson(url, jobs) {
      assert.equal(url, 'https://api.openfigi.com/v3/mapping')
      assert.ok(jobs.length <= 10 && jobs.every(job => job.idType === 'ID_CUSIP' && job.exchCode === 'US'))
      figiRequested.push(...jobs.map(job => job.idValue))
      return jobs.map(job => job.idValue === '02079K305'
        ? { data: [{ ticker: 'GOOGL', exchCode: 'US', securityType: 'Common Stock' }] }
        : { warning: 'No identifier found.' })
    },
  }
}

test('buildPayload 产出两期对比、日期与映射', async () => {
  const { payload, cusipMap } = await buildPayload(fakeNet())
  const d = druck(payload)
  assert.equal(payload.masters.length, 12)
  assert.equal(payload.masters.find(master => master.slug === 'dalio').status, 'no-filing')
  assert.equal(d.status, 'ok')
  assert.equal(d.period, '2026-09-30')
  assert.equal(d.filedAt, '2026-11-16')
  assert.equal(d.nextPeriod, '2026-12-31')
  assert.equal(d.nextDeadline, '2027-02-16')
  assert.equal(d.totalValue, 180)
  assert.equal(d.holdings[0].ticker, 'GOOGL')
  assert.equal(d.holdings[0].quartersHeld, 2)
  assert.equal(d.holdings.find(row => row.key === 'BBBBBB').action, 'add')
  assert.equal(d.exits[0].key, 'DDDDDD')
  assert.equal(cusipMap.DDDDDD001.ticker, null)
  assert.equal(d.holdings.find(row => row.key === 'ZZZZZZ').quartersHeld, 0)
})

test('单人抓取失败时保留旧数据并标 error', async () => {
  const { payload: oldFile } = await buildPayload(fakeNet())
  const { payload } = await buildPayload(fakeNet({ failCik: '1536411', previous: oldFile }))
  const d = druck(payload)
  assert.equal(d.status, 'error')
  assert.equal(d.period, druck(oldFile).period)
  assert.deepEqual(d.holdings, druck(oldFile).holdings)
})

test('只为缓存里没有的 CUSIP 调 OpenFIGI', async () => {
  const net = fakeNet({ cusipMap: { '02079K305': { ticker: 'GOOGL', exchCode: 'US', securityType: 'Common Stock' } } })
  await buildPayload(net)
  assert.ok(!net.figiRequested.includes('02079K305'))
})

test('仅 RESTATEMENT 取代原申报', async () => {
  for (const amendmentType of ['RESTATEMENT', 'NEW HOLDINGS']) {
    const { payload } = await buildPayload(fakeNet({ amendmentType }))
    assert.equal(druck(payload).accession, amendmentType === 'RESTATEMENT' ? proposed.accessionNumber : current.accessionNumber)
  }
})

test('跳季时停止连续计数且不推断加仓或清仓', async () => {
  const { payload } = await buildPayload(fakeNet({ previousFiling: { ...prior, reportDate: '2026-03-31' } }))
  const d = druck(payload)
  assert.equal(d.holdings[0].quartersHeld, 1)
  assert.equal(d.holdings[0].action, 'hold')
  assert.deepEqual(d.exits, [])
})

test('映射请求失败留空并允许下一次重试', async () => {
  const net = fakeNet()
  net.postJson = async () => { throw new Error('mapping unavailable') }
  const { payload, cusipMap } = await buildPayload(net)
  assert.equal(druck(payload).status, 'ok')
  assert.equal(druck(payload).holdings[0].ticker, null)
  assert.deepEqual(cusipMap, {})
})

test('EDGAR 目录 JSON 不可用时从同一申报档案页读取 XML', async () => {
  const net = fakeNet()
  const { fetchJson, fetchText } = net
  net.fetchJson = url => {
    if (url.endsWith('index.json')) throw new Error('HTTP 504')
    return fetchJson(url)
  }
  net.fetchText = url => {
    if (url.endsWith('-index.html')) {
      return '<a href="/edgar/xslForm13F_X02/table.xml">table.html</a><a href="/edgar/table.xml">table.xml</a>'
    }
    return fetchText(url)
  }
  const { payload } = await buildPayload(net)
  assert.equal(druck(payload).status, 'ok')
  assert.equal(druck(payload).holdings[0].ticker, 'GOOGL')
  assert.equal(net.fetched.filter(url => url.endsWith('table.xml')).length, 2)
})
