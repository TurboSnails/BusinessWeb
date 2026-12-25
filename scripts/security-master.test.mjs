// 证券主数据：构建规则的单元测试 + 全仓数据键检查（CI：npm run test:scripts）。
// 全仓检查用「按当前仓库输入现建」的主数据：dcf-prefill 等工作流会先于主数据更新，按已提交文件比对会误报并挡住部署；
// 已提交的 security-master.json 与 company-index.json 由 build-company-index.mjs 一起生成，单独检查二者一致。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildSecurityMaster, createMasterIndex, loadMasterInputs, parseAdrUnits, serializeMaster, MASTER_FILE } from './lib/security-master.mjs'
import { fromLegacyKey, securityId } from './lib/security-id.mjs'
import { datasetPayload } from './lib/dataset-envelope.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
// 统一外壳：数组 / 映射文件的载荷在 data 里，先拆外壳再取键
const readData = rel => datasetPayload(JSON.parse(readFileSync(join(ROOT, 'public/data', rel), 'utf8')))

const emptyInput = () => ({
  companyIndex: [], lists: {}, usExchanges: {}, spx: [], ndx: [], universes: {}, ahRows: [], hkShortNames: {}, adrUnits: new Map(),
  tencentQuotes: {}, yahooQuotes: {}, refreshDir: null, indexHistory: {}, jixingRows: [], jixingHistCodes: [], etfCatalog: [], prefillItems: [], ledgerKeys: [],
})

test('构建：us 与 ndx 同一代码只有一条记录，调出后保留研究页，归属随正式名单更新', () => {
  const doc = buildSecurityMaster({
    ...emptyInput(),
    companyIndex: [{ m: 'us', c: 'HONA', n: '霍尼韦尔航空航天' }, { m: 'ndx', c: 'HONA', n: '霍尼韦尔航空航天' }, { m: 'adr', c: 'TSM', n: '台积电' }],
    usExchanges: { HONA: 'NASDAQ', TSM: 'NYSE' },
    spx: ['HONA'],
  })
  const hona = doc.records.filter(r => r.code === 'HONA')
  assert.equal(hona.length, 1)
  assert.deepEqual(hona[0].legacyKeys, ['ndx:HONA', 'us:HONA'])
  assert.deepEqual(hona[0].indexMemberships, ['US.IDX.SPX'])
  assert.equal(hona[0].vendorIds.em, '105.HONA')
  const idx = createMasterIndex(doc)
  assert.equal(idx.resolveKey('us:TSM').id, 'US.TSM', '交易地口径 us: 关联到 adr: 那条')
  assert.equal(idx.resolveVendor('106.TSM').id, 'US.TSM')
})

test('构建：指数与个股分开，A/H 对应、类别股、存托凭证比例', () => {
  const doc = buildSecurityMaster({
    ...emptyInput(),
    companyIndex: [
      { m: 'cn', c: '000001', n: '平安银行' }, { m: 'cn', c: '601899', n: '紫金矿业' }, { m: 'hk', c: '09988', n: '阿里巴巴-W' },
      { m: 'adr', c: 'BABA', n: '阿里巴巴' }, { m: 'us', c: 'GOOGL', n: '谷歌-A' }, { m: 'us', c: 'GOOG', n: '谷歌-C' }, { m: 'adr', c: 'TSM', n: '台积电' },
    ],
    jixingRows: [{ code: '000001', name: '上证指数' }],
    ahRows: [{ name: '紫金矿业', aCode: '601899', hCode: '02899' }],
    adrUnits: parseAdrUnits('@adr:BABA\nm: 证券单位|1 ADS = 8 股普通股；实施日期\n@adr:TSM\nm: 证券单位|ADS底层比例 [MISSING]；公司直接披露\n'),
  })
  const idx = createMasterIndex(doc)
  assert.equal(idx.get('CN.IDX.SH000001').name, '上证指数')
  assert.equal(idx.get('CN.SZ.000001').name, '平安银行')
  assert.deepEqual(idx.get('CN.SH.601899').related, [{ id: 'HK.02899', rel: 'A+H', source: 'ths-tab-hk.ah' }])
  assert.equal(idx.get('HK.02899').origin, 'ths-tab-hk.ah', '研究池外的 H 股也收，并注明来源')
  assert.deepEqual(idx.get('US.GOOG').related, [{ id: 'US.GOOGL', rel: 'share-class', source: 'name-match' }])
  assert.deepEqual(idx.get('US.BABA').depositary, { form: 'ADS', ordinaryPerUnit: 8, underlyingClass: 'ordinary', underlying: 'HK.09988', source: 'src/data/details/adr.ts「证券单位」（2026-10-07 原件复核）' })
  assert.equal(idx.get('US.TSM').depositary.ordinaryPerUnit, null, '比例查不到就留空，不猜')
  assert.deepEqual(doc.unresolved.adrRatioMissing, ['US.TSM'])
})

test('构建：A/H 溢价表的除权除息前缀不进名称，另一边已有名称时沿用', () => {
  const doc = buildSecurityMaster({
    ...emptyInput(),
    companyIndex: [{ m: 'cn', c: '600377', n: '宁沪高速' }, { m: 'cn', c: '600548', n: '深高速' }],
    ahRows: [
      { name: 'XD宁沪高', aCode: '600377', hCode: '00177' },
      { name: 'XR深高速', aCode: '600548', hCode: '00548' },
      { name: 'DR中石化', aCode: '600028', hCode: '00386' },
    ],
  })
  const idx = createMasterIndex(doc)
  assert.equal(idx.get('HK.00177').name, '宁沪高速', '研究池 A 股的名称优先，不用截断的行情简称')
  assert.equal(idx.get('HK.00548').name, '深高速')
  assert.equal(idx.get('CN.SH.600377').name, '宁沪高速')
  assert.equal(idx.get('HK.00386') ?? null, null, '两边都不在研究池时整行跳过（原规则）')
})

test('构建：不在研究池的 H 股用港股简称，A 股简称留作别名；没有港股简称时借 A 股名称并点名', () => {
  const doc = buildSecurityMaster({
    ...emptyInput(),
    companyIndex: [{ m: 'cn', c: '600377', n: '宁沪高速' }, { m: 'cn', c: '000002', n: '万科A' }, { m: 'hk', c: '00857', n: '中国石油股份' }, { m: 'cn', c: '601857', n: '中国石油' }],
    ahRows: [
      { name: 'XD宁沪高', aCode: '600377', hCode: '00177' },
      { name: '万  科Ａ', aCode: '000002', hCode: '02202' },
      { name: '中国石油', aCode: '601857', hCode: '00857' },
    ],
    hkShortNames: { '00177': { name: '江苏宁沪高速公路' }, '00857': { name: '中国石油股份（行情）' } },
  })
  const idx = createMasterIndex(doc)
  assert.equal(idx.get('HK.00177').name, '江苏宁沪高速公路')
  assert.ok(idx.get('HK.00177').aliases.includes('宁沪高速'), 'A 股简称留作别名')
  assert.equal(idx.get('CN.SH.600377').name, '宁沪高速', 'A 股名称不受港股简称影响')
  assert.equal(idx.get('HK.00857').name, '中国石油股份', '研究池里的 H 股名称优先')
  assert.equal(idx.get('HK.02202').name, '万科A', '没有港股简称时借 A 股名称')
  assert.deepEqual(doc.unresolved.hkShortNameMissing, ['HK.02202'])
})

test('构建：美股交易所 SEC 优先、与 yfinance 不一致时点名，EDGAR 登记名进 legalName；证券单位写逐条来源', () => {
  const doc = buildSecurityMaster({
    ...emptyInput(),
    companyIndex: [{ m: 'us', c: 'GM', n: '通用汽车' }, { m: 'us', c: 'CBOE', n: 'Cboe Global Markets' }, { m: 'us', c: 'KO', n: '可口可乐' }, { m: 'adr', c: 'TSM', n: '台积电' }, { m: 'adr', c: 'BP', n: 'BP' }],
    usExchanges: { GM: 'NYSE', KO: 'NYSE' },
    secTickers: { GM: { cik: 1467858, name: 'General Motors Co', exchange: 'Nasdaq' }, CBOE: { cik: 1374310, name: 'Cboe Global Markets, Inc.', exchange: 'CBOE' }, TSM: { cik: 1046179, name: 'TAIWAN SEMICONDUCTOR MANUFACTURING CO LTD', exchange: 'NYSE' }, BP: { cik: 313807, name: 'BP PLC', exchange: 'NYSE' } },
    adrUnits: parseAdrUnits('@adr:TSM\nm: 证券单位|1 ADS = 5 股普通股（20-F 2026-04-16 原件）；x\n@adr:BP\nm: 证券单位|1 ADS = 4 股普通股；x\n'),
    adrUnitSources: {
      TSM: { form: 'ADS', ordinaryPerUnit: 5, source: 'https://www.sec.gov/tsm.htm', sourceForm: '20-F', sourceFiled: '2026-04-16', checkedAt: '2026-12-01' },
      BP: { form: 'ADS', ordinaryPerUnit: 6, source: 'https://www.sec.gov/bp.htm', sourceForm: '20-F', sourceFiled: '2026-03-06', checkedAt: '2026-12-01' },
    },
  })
  const idx = createMasterIndex(doc)
  assert.equal(idx.get('US.GM').exchange, 'NASDAQ', 'SEC 表更新更及时（2026-11 GM 转 Nasdaq）')
  assert.equal(idx.get('US.GM').vendorIds.em, '105.GM')
  assert.deepEqual(doc.unresolved.usExchangeConflicts, ['US.GM SEC=NASDAQ yfinance=NYSE'])
  assert.equal(idx.get('US.CBOE').exchange, 'CBOE')
  assert.equal(idx.get('US.CBOE').vendorIds.em, null, 'Cboe BZX 东财无对应 secid，不猜')
  assert.equal(idx.get('US.KO').exchange, 'NYSE', 'SEC 表没有时用 yfinance')
  assert.equal(idx.get('US.TSM').legalName, 'TAIWAN SEMICONDUCTOR MANUFACTURING CO LTD')
  assert.ok(idx.get('US.TSM').aliases.includes('TAIWAN SEMICONDUCTOR MANUFACTURING CO LTD'))
  assert.equal(idx.get('US.TSM').depositary.source, '20-F 2026-04-16 https://www.sec.gov/tsm.htm（2026-12-01 核对）')
  assert.deepEqual(doc.unresolved.unitSourceMismatch, ['US.BP'], '研究页写 4、来源表写 6 → 点名')
  assert.deepEqual(doc.unresolved.usExchangeUnknown, [])
})

test('存托凭证单位解析：倍数、反向比例、优先股、直接上市', () => {
  const units = parseAdrUnits([
    '@adr:TAL\nm: 证券单位|3 ADS = 1 股普通股（1 ADS = 1/3 普通股）；x',
    '@adr:ITUB\nm: 证券单位|1 ADS = 1 股优先股；x',
    '@adr:SHOP\nm: 证券单位|美国交易的是直接上市/注册普通股；不能套用ADR倍率',
    '@adr:SKHY\nm: 证券单位|1 ADS = 0.1 股普通股；x',
  ].join('\n'))
  assert.equal(units.get('TAL').ordinaryPerUnit, 0.333333)
  assert.equal(units.get('ITUB').underlyingClass, 'preferred')
  assert.equal(units.get('SHOP').form, 'direct')
  assert.equal(units.get('SKHY').ordinaryPerUnit, 0.1)
})

// ---------- 全仓检查 ----------

const master = buildSecurityMaster(loadMasterInputs(ROOT))
const index = createMasterIndex(master)
const LEGACY_RE = /^(cn|hk|us|adr|ndx):[A-Za-z0-9.-]+$/

/** 文件里出现的所有 market:code（对象键或字符串值） */
function legacyKeysIn(value, out = new Set()) {
  if (typeof value === 'string') { if (LEGACY_RE.test(value)) out.add(value) } else if (Array.isArray(value)) for (const v of value) legacyKeysIn(v, out)
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) { if (LEGACY_RE.test(k)) out.add(k); legacyKeysIn(v, out) }
  return out
}
const listItems = doc => (Array.isArray(doc) ? doc : doc?.items ?? [])

// 研究池口径（us/ndx/adr 是分组）的文件：同一证券只能出现一次
const POOL_FILES = ['company-refs.json', 'lynch.json', 'company-valuations/cn.json', 'company-valuations/hk.json', 'company-valuations/us.json', 'company-valuations/adr.json', 'company-valuations/ndx.json']
// 交易地口径（us = 全部美股）的文件
const VENUE_FILES = ['dcf-auto.json', ...readdirSync(join(ROOT, 'public/data')).filter(f => /^signal-ledger-\d{4}\.json$/.test(f))]

const fileKeys = () => {
  const out = new Map()
  for (const f of [...POOL_FILES, ...VENUE_FILES]) out.set(f, [...legacyKeysIn(readData(f))])
  out.set('company-index.json', readData('company-index.json').items.map(i => `${i.m}:${i.c}`))
  out.set('dcf-prefill.json', readData('dcf-prefill.json').items.map(i => `${i.m}:${i.c}`))
  for (const m of ['cn', 'hk', 'us', 'adr']) out.set(`${m}.json`, listItems(readData(`${m}.json`)).map(r => `${r.market ?? m}:${r.code}`))
  return out
}

test('全仓：所有数据文件的 market:code 键都能在主数据找到', () => {
  const missing = []
  let total = 0
  for (const [file, keys] of fileKeys()) {
    for (const key of keys) {
      total++
      if (!index.resolveKey(key)) missing.push(`${file} ${key}`)
    }
  }
  assert.ok(total > 5000, `检查的键太少（${total}），文件结构可能变了`)
  assert.deepEqual(missing, [], '这些键在主数据里找不到；若是新证券，确认它在研究池或数据源里，再运行 node scripts/build-security-master.mjs')
  assert.deepEqual(master.unresolved.keys, [])
})

test('两地代码以发行人披露为准，不因简称相同误连另一家港股', () => {
  const doc = buildSecurityMaster({
    ...emptyInput(),
    companyIndex: [{ m: 'adr', c: 'JD', n: '京东' }, { m: 'hk', c: '09618', n: '京东集团-SW' }, { m: 'hk', c: '09999', n: '京东' }],
    adrUnitSources: { JD: { hkCode: '09618', source: 'https://www.sec.gov/example' } },
  })
  const idx = createMasterIndex(doc)
  assert.deepEqual(idx.get('US.JD').related.map(r => r.id), ['HK.09618'])
  assert.equal(idx.get('HK.09999').related, undefined)
})

test('全仓：研究池美股都有交易所，存托凭证都有证券单位且与一手来源表一致', () => {
  const pool = new Set(master.records.filter(r => r.legacyKeys.length).map(r => r.id))
  assert.deepEqual(master.unresolved.usExchangeUnknown.filter(id => pool.has(id)), [], '研究池美股交易所未知：运行 node scripts/fetch-sec-tickers.mjs 后再 node scripts/build-security-master.mjs；SEC 表也没有的写进 usExchanges.json 并注明来源')
  assert.deepEqual(master.unresolved.adrRatioMissing, [], '存托凭证比例缺失：读 20-F / F-6 原件后补 src/data/details/adrUnitSources.json，再跑 review-adr-2026-10-07.py 生成研究页')
  assert.deepEqual(master.unresolved.depositaryUnknown, [], 'adr 分组里有公司没写「证券单位」')
  assert.deepEqual(master.unresolved.unitSourceMismatch, [], '研究页「证券单位」与 adrUnitSources.json 不一致')
  const sources = JSON.parse(readFileSync(join(ROOT, 'src/data/details/adrUnitSources.json'), 'utf8')).units
  for (const rec of master.records.filter(r => r.depositary)) {
    assert.ok(sources[rec.code], `${rec.code} 尚缺美国交易单位的一手披露`)
  }
  for (const [code, u] of Object.entries(sources)) {
    assert.match(u.source, /^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\//, `${code} 来源应为 EDGAR 原件`)
    assert.match(u.sourceFiled, /^\d{4}-\d{2}-\d{2}$/, code)
    assert.match(u.checkedAt, /^\d{4}-\d{2}-\d{2}$/, code)
    assert.ok(u.quote, `${code} 应摘录原文`)
    const rec = index.resolveKey(`adr:${code}`)
    assert.equal(rec?.depositary?.form, u.form, code)
    if (u.form === 'ADS') assert.equal(rec.depositary.ordinaryPerUnit, u.ordinaryPerUnit, code)
    if (u.hkCode) {
      const hk = index.resolveKey(`hk:${u.hkCode}`)
      assert.ok(hk, code)
      assert.ok(hk.related.some(x => x.id === rec.id && x.source === u.source && x.rel === 'US+HK'), code)
      assert.ok(rec.related.some(x => x.id === hk.id && x.source === u.source && x.rel === 'US+HK'), code)
      assert.equal(rec.depositary.underlying, u.form === 'ADS' ? hk.id : null, code)
    }
  }
})

test('全仓：研究池口径的文件里同一证券不重复（us:HONA / ndx:HONA 那种）', () => {
  const keys = fileKeys()
  const dupes = []
  for (const file of [...POOL_FILES, 'company-index.json']) {
    const seen = new Map()
    for (const key of keys.get(file)) {
      const id = fromLegacyKey(key)?.id
      if (!id) continue
      if (seen.has(id) && seen.get(id) !== key) dupes.push(`${file} ${seen.get(id)} = ${key} → ${id}`)
      else seen.set(id, key)
    }
  }
  assert.deepEqual(dupes, [])
  assert.deepEqual(index.get('US.HONA').legacyKeys, ['us:HONA'])
})

test('全仓：dcf-prefill 的 us: 与研究池 adr:/ndx: 记录关联', () => {
  const linked = []
  for (const item of readData('dcf-prefill.json').items) {
    if (item.m !== 'us') continue
    const rec = index.resolveKey(`us:${item.c}`)
    assert.ok(rec, `us:${item.c}`)
    if (!rec.legacyKeys.includes(`us:${item.c}`) && rec.legacyKeys.length) linked.push(`${item.c}→${rec.legacyKeys.join(',')}`)
  }
  for (const code of ['ARM', 'ASML', 'MELI', 'PDD', 'SHOP']) assert.ok(linked.includes(`${code}→adr:${code}`), `${code} 应关联到 adr:${code}`)
  for (const code of ['ALNY', 'ALAB', 'CRWV', 'MSTR', 'RKLB']) assert.ok(linked.includes(`${code}→ndx:${code}`), `${code} 应关联到 ndx:${code}`)
  // 预填库每次刷新可能新增 us: 公司，只要求上面点名的 10 家都已关联，不卡总数
  assert.ok(linked.length >= 10, linked.join(' '))
})

test('全仓：指数代码都在主数据，且与同号个股分开', () => {
  const histCodes = readdirSync(join(ROOT, 'public/data')).map(f => /^jixing-table-hist-([0-9A-Z]+)\.json$/.exec(f)?.[1]).filter(Boolean)
  const codes = [...histCodes, ...readData('jixing-table.json').rows.map(r => r.code)]
  assert.ok(codes.length > 40)
  for (const code of codes) assert.ok(index.get(securityId({ market: 'CN', code, assetType: 'index' })), code)
  for (const [key, ix] of Object.entries(readData('index-history.json').indexes)) assert.ok(index.resolveVendor(ix.symbol)?.assetType === 'index', `index-history ${key} ${ix.symbol}`)
  assert.equal(index.get('CN.IDX.SH000001').name, '上证指数')
  assert.equal(index.get('CN.SZ.000001').name, '平安银行')
  assert.equal(index.resolveVendor('sh000001').id, 'CN.IDX.SH000001')
  assert.equal(index.resolveVendor('sz000001').id, 'CN.SZ.000001')
})

test('已提交的 security-master.json 与 company-index.json 同步（二者由 build-company-index.mjs 一起生成）', () => {
  const committed = JSON.parse(readFileSync(join(ROOT, MASTER_FILE), 'utf8'))
  assert.equal(committed.schemaVersion, 1)
  const committedIndex = createMasterIndex(committed)
  const missing = readData('company-index.json').items.map(i => `${i.m}:${i.c}`).filter(k => !committedIndex.byId.get(fromLegacyKey(k)?.id)?.legacyKeys.includes(k))
  assert.deepEqual(missing, [], '运行 node scripts/build-company-index.mjs（会顺带重建 security-master.json）')
  const ids = committed.records.map(r => r.id)
  assert.equal(new Set(ids).size, ids.length, '主键唯一')
  assert.deepEqual(ids, [...ids].sort(), '按主键排序')
  // 序列化稳定：同一内容两次输出一致、可解析
  assert.deepEqual(JSON.parse(serializeMaster(master)), master)
})

test('一月同时读取上年和新年台账里的证券', () => {
  const root = mkdtempSync(join(tmpdir(), 'ledger-master-'))
  try {
    const dir = join(root, 'public/data')
    mkdirSync(dir, { recursive: true })
    mkdirSync(join(root, 'src/data'), { recursive: true })
    writeFileSync(join(root, 'src/data/ndx100.ts'), "export const NDX_CODES = ['AAA']")
    for (const [clock, key] of [['2026-12-31T22:00Z', 'us:AAA'], ['2027-01-04T22:00Z', 'us:BBB']]) {
      const date = new Date(clock).toISOString().slice(0, 10)
      writeFileSync(join(dir, 'signal-ledger-' + date.slice(0, 4) + '.json'), JSON.stringify({ snapshots: { [date]: { [key]: [] } } }))
      assert.deepEqual(loadMasterInputs(root).ledgerKeys, key === 'us:AAA' ? ['us:AAA'] : ['us:AAA', 'us:BBB'])
    }
  } finally { rmSync(root, { recursive: true, force: true }) }
})
