import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { buildPayload } from './masters-holdings.mjs'
import { sectorFromSic } from './lib/masters-13f-sic.mjs'

const fixtures = new URL('./fixtures/masters-13f/', import.meta.url)
const read = name => readFileSync(new URL(name, fixtures), 'utf8')
const druck = payload => payload.masters.find(master => master.slug === 'druckenmiller')
const current = { form: '13F-HR', accessionNumber: '0001536411-26-000001', reportDate: '2026-09-30', filingDate: '2026-11-16', primaryDocument: 'xslForm13F_X02/primary_doc.xml' }
const proposed = { ...current, form: '13F-HR/A', accessionNumber: '0001536411-26-000002', filingDate: '2026-11-20' }
const prior = { ...current, accessionNumber: '0001536411-26-000003', reportDate: '2026-06-30', filingDate: '2026-08-14' }
const columns = rows => Object.fromEntries(Object.keys(current).map(key => [key, rows.map(row => row[key])]))

function fakeNet({ failCik, previous, cusipMap = {}, amendmentType, previousFiling = prior, newest = current, confidential = {} } = {}) {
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
      if (url.includes('/xslForm13F_X02/')) return '<html>EDGAR rendered view</html>'
      if (url.endsWith('primary_doc.xml')) {
        const omitted = confidential[url.includes('26000003') ? 'prior' : 'current'] ?? false
        return `<n:amendmentType>${amendmentType}</n:amendmentType><n:summaryPage><n:isConfidentialOmitted>${omitted}</n:isConfidentialOmitted></n:summaryPage>`
      }
      return read(url.includes('26000001') ? 'infotable-2026q3.xml' : 'infotable-2026q2.xml')
    },
    async postJson(url, jobs) {
      assert.equal(url, 'https://api.openfigi.com/v3/mapping')
      assert.ok(jobs.length <= 10)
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
  const failing = fakeNet({ failCik: '1536411', previous: oldFile })
  failing.now = new Date('2026-12-06T00:00:00Z')
  const { payload } = await buildPayload(failing)
  const d = druck(payload)
  assert.equal(d.status, 'error')
  assert.equal(d.period, druck(oldFile).period)
  assert.equal(d.checkStatus, 'failed')
  assert.equal(d.checkedAt, '2026-12-05T00:00:00.000Z')
  const waiting = payload.masters.find(master => master.slug === 'dalio')
  assert.equal(waiting.status, 'no-filing')
  assert.equal(waiting.checkStatus, 'ok')
  assert.equal(waiting.checkedAt, '2026-12-06T00:00:00.000Z')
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
  assert.equal(d.holdings[0].compared, false)
  assert.equal(d.holdings[0].prevOptions, undefined)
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


test('缓存空值按 CINS 去掉交易所限制重查，优先美股普通股', async () => {
  const net = fakeNet({ cusipMap: { H1467J104: { ticker: null, exchCode: null, securityType: null } } })
  const { fetchText, postJson } = net
  net.fetchText = async url => (await fetchText(url)).replaceAll('02079K305', 'H1467J104').replaceAll('02079K107', 'H1467J104')
  net.postJson = async (url, jobs) => {
    const fallback = jobs.find(job => job.idValue === 'H1467J104')
    if (!fallback) return postJson(url, jobs)
    assert.deepEqual(fallback, { idType: 'ID_CINS', idValue: 'H1467J104' })
    return jobs.map(job => job === fallback ? {
      data: [
        { ticker: 'CB', exchCode: 'LN', securityType: 'Common Stock' },
        { ticker: 'CB PREF', exchCode: 'US', securityType: 'Preferred Stock' },
        { ticker: 'CB', exchCode: 'US', securityType: 'Common Stock' },
      ],
    } : { warning: 'No identifier found.' })
  }
  const { payload } = await buildPayload(net)
  assert.equal(druck(payload).holdings[0].ticker, 'CB')
})

test('缓存和产物统一股份类别斜杠并保留认股权证', async () => {
  const { payload, cusipMap } = await buildPayload(fakeNet({ cusipMap: {
    '02079K305': { ticker: 'BRK/B', exchCode: 'US', securityType: 'Common Stock' },
    ZZZZZZ001: { ticker: 'SAMPLE/WS', exchCode: 'US', securityType: null },
  } }))
  assert.equal(druck(payload).holdings[0].ticker, 'BRK.B')
  assert.equal(cusipMap['02079K305'].ticker, 'BRK.B')
  assert.equal(cusipMap.ZZZZZZ001.ticker, 'SAMPLE/WS')
  assert.equal(cusipMap.ZZZZZZ001.securityType, 'Warrant')
})

test('跟随 Oaktree 通知并仅合并其他申报中列在原机构名下的行', async () => {
  const net = fakeNet()
  const { fetchJson, fetchText } = net
  const notice = { ...current, form: '13F-NT', accessionNumber: '0000949509-26-000007' }
  const brookfield = { ...current, accessionNumber: '0001001085-26-000008' }
  const russell = { ...current, accessionNumber: '0001692234-26-000009' }
  const submissions = new Map([
    ['0000949509', [notice]],
    ['0001001085', [brookfield]],
    ['0001692234', [russell]],
  ])
  net.fetchJson = url => {
    const rows = submissions.get(url.match(/CIK(\d{10})\.json$/)?.[1])
    return rows ? { filings: { recent: columns(rows), files: [] } } : fetchJson(url)
  }
  const targetManager = '<otherManager2><sequenceNumber>7</sequenceNumber><otherManager><form13FFileNumber>028-05050</form13FFileNumber></otherManager></otherManager2>'
  net.fetchText = url => {
    if (url.includes('/xslForm13F_X02/')) return '<html>EDGAR rendered notice</html>'
    if (url.includes('000094950926000007')) {
      return '<otherManagersInfo><otherManager><form13FFileNumber>028-14349</form13FFileNumber></otherManager><otherManager><form13FFileNumber>028-17598</form13FFileNumber></otherManager></otherManagersInfo>'
    }
    if (url.includes('100108526000008') || url.includes('169223426000009')) {
      if (url.endsWith('primary_doc.xml')) return targetManager
      return read('infotable-2026q3.xml').replace('</n:infoTable>', '<n:otherManager>4,7</n:otherManager></n:infoTable>')
    }
    return fetchText(url)
  }

  const { payload } = await buildPayload(net)
  const marks = payload.masters.find(master => master.slug === 'marks')
  assert.equal(marks.period, '2026-09-30')
  assert.equal(marks.holdings.length, 1)
  assert.equal(marks.holdings[0].shares, 20)
  assert.equal(marks.totalValue, 140)
  assert.match(marks.note, /Brookfield.*Russell/)
})

test('信息表附件超时可从同一申报的完整原件还原', async () => {
  const net = fakeNet()
  const { fetchText } = net
  net.fetchText = async url => {
    if (url.endsWith('table.xml')) throw new Error('HTTP 504')
    if (url.endsWith('.txt')) {
      const table = await fetchText(url.replace(/[^/]+$/, 'table.xml'))
      return `<DOCUMENT><TYPE>13F-HR<XML><edgarSubmission/></XML></DOCUMENT><DOCUMENT><TYPE>INFORMATION TABLE<XML>${table}</XML></DOCUMENT>`
    }
    return fetchText(url)
  }
  const { payload } = await buildPayload(net)
  assert.equal(druck(payload).status, 'ok')
  assert.equal(druck(payload).totalValue, 180)
  assert.equal(druck(payload).holdings[0].quartersHeld, 2)
})


test('公开表有保密省略时不比较仓位，也不把缺席当清仓', async () => {
  for (const quarter of ['current', 'prior']) {
    const { payload } = await buildPayload(fakeNet({ confidential: { [quarter]: true } }))
    const d = druck(payload)
    assert.equal(d.confidentialOmitted, quarter === 'current')
    assert.ok(d.holdings.every(row => row.compared === false && row.action === 'hold' && row.prevOptions === undefined))
    assert.deepEqual(d.exits, [])
  }
})

test('携带同发行人的类别代码和已消失的上季期权行', async () => {
  const net = fakeNet({ cusipMap: {
    '02079K305': { ticker: 'GOOGL', exchCode: 'US', securityType: 'Common Stock' },
    '02079K107': { ticker: 'GOOG', exchCode: 'US', securityType: 'Common Stock' },
  } })
  const { fetchText } = net
  net.fetchText = async url => {
    if (!url.includes('26000003') || !url.endsWith('table.xml')) return fetchText(url)
    const put = read('infotable-2026q3.xml').match(/<n:infoTable>(?:(?!<n:infoTable>)[\s\S])*?<n:putCall>Put<\/n:putCall>[\s\S]*?<\/n:infoTable>/)[0]
      .replace('ZZZZZZ001', 'YYYYYY001')
    return (await fetchText(url)).replace('</n:informationTable>', put + '</n:informationTable>')
  }
  const { payload } = await buildPayload(net)
  const d = druck(payload)
  assert.equal(d.holdings[0].ticker, 'GOOGL')
  assert.deepEqual(d.holdings[0].tickers, ['GOOGL', 'GOOG'])
  assert.equal(d.holdings[0].compared, true)
  assert.deepEqual(d.holdings[0].prevOptions, [])
  const expired = d.holdings.find(row => row.key === 'YYYYYY')
  assert.deepEqual(expired?.prevOptions, [{ putCall: 'Put', value: 500 }])
  assert.deepEqual(expired.options, [])
  assert.equal(expired.shares, 0)
})

test('保留未经核实的低价组合金额并写入核验提示', async () => {
  const net = fakeNet()
  const { fetchText } = net
  const warnings = []
  net.warn = warning => warnings.push(warning)
  net.fetchText = async url => {
    const xml = await fetchText(url)
    return url.includes('26000001') && url.endsWith('table.xml')
      ? xml.replace(/<n:value>\d+<\/n:value>/g, '<n:value>1</n:value>')
      : xml
  }
  const { payload } = await buildPayload(net)
  assert.equal(druck(payload).totalValue, 4)
  assert.equal(druck(payload).valueUnitNote, '金额单位疑似千美元，待核')
  assert.ok(warnings.includes('0001536411-26-000001：金额单位疑似千美元，待核'))
})

test('按 SEC 发行人行业缓存补齐股票行业，同 CIK 只请求一次且 ETF 不分类', async () => {
  const net = fakeNet({ cusipMap: {
    '02079K305': { ticker: 'GOOGL', exchCode: 'US', securityType: 'Common Stock' },
    '02079K107': { ticker: 'GOOG', exchCode: 'US', securityType: 'Common Stock' },
    BBBBBB001: { ticker: 'SPY', exchCode: 'US', securityType: 'ETP' },
    CCCCCC001: { ticker: 'NTRA', exchCode: 'US', securityType: 'Common Stock' },
  } })
  const { fetchJson } = net
  let issuerRequests = 0
  let directoryRequests = 0
  const benchmark = {
    GOOGL: { cik: '1652044', sic: '7370', sicDescription: 'Services-Computer Programming, Data Processing, Etc.' },
  }
  net.sicMap = benchmark
  net.fetchJson = async url => {
    if (url.endsWith('/files/company_tickers.json')) {
      directoryRequests += 1
      return {
        0: { ticker: 'GOOG', cik_str: 1652044 },
        1: { ticker: 'GOOGL', cik_str: 1652044 },
        2: { ticker: 'SPY', cik_str: 1111111 },
        3: { ticker: 'NTRA', cik_str: 1604821 },
      }
    }
    if (url.endsWith('CIK0001604821.json')) {
      issuerRequests += 1
      return { sic: '8071', sicDescription: 'Services-Medical Laboratories' }
    }
    assert.ok(!/CIK000(1652044|1111111)\.json$/.test(url), url)
    return fetchJson(url)
  }
  const { payload, sicMap } = await buildPayload(net)
  const holdings = druck(payload).holdings
  assert.equal(holdings.find(row => row.ticker === 'NTRA').sector, '医疗保健')
  assert.equal(holdings.find(row => row.ticker === 'GOOGL').sector, '信息技术')
  assert.equal(holdings.find(row => row.ticker === 'SPY').sector, undefined)
  assert.equal(issuerRequests, 1)
  assert.equal(sicMap.GOOG.cik, '1652044')
  assert.equal(sicMap.NTRA.sic, '8071')
  assert.equal(sicMap.SPY, undefined)
  await buildPayload({ ...net, sicMap })
  assert.equal(issuerRequests, 1)
  assert.equal(directoryRequests, 1)
})

test('SEC SIC 映射区分行业、基金与未知代码', () => {
  const examples = {
    3674: '信息技术', 8071: '医疗保健', 6021: '金融', 3711: '可选消费',
    2086: '日常消费', 3713: '可选消费', 3721: '工业', 1311: '能源',
    3312: '材料', 4911: '公用事业', 6798: '房地产', 4813: '通信服务',
    6221: null, 6722: null, 6726: null, 9999: null, '0000': null,
  }
  for (const [code, industry] of Object.entries(examples)) assert.equal(sectorFromSic(code), industry, code)
})
