// 统一外壳的脚本侧工具：dataset-envelope.mjs（读写）、dataset-specs.mjs（各文件规则）、dataset_envelope.py（Python 生产脚本）。
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { datasetPayload, isDatasetEnvelope, metaProblems, pickMeta, readDataset, unwrapDataset, writeDataset } from './lib/dataset-envelope.mjs'
import { ENVELOPED_FILES, datasetKey, envelopeFor, preparePayload, specFor, writeDatasetFile } from './lib/dataset-specs.mjs'

const rows = [
  { code: 'AAA', marketRefresh: { priceDate: '2026-11-27', checkedAt: '2026-11-27T22:00:00Z', source: 'research/data-refresh-2026-11-28/tencent-quotes.json' } },
  { code: 'BBB', marketRefresh: { priceDate: '2026-11-27', checkedAt: '2026-11-27T22:05:00Z', source: 'research/data-refresh-2026-11-28/tencent-quotes.json' } },
]

test('公司库：数组放进 data，数据日取最新行情日，来源列出行情文件，过期行占比超一成标 partial', () => {
  const env = envelopeFor('public/data/us.json', rows, { generatedAt: '2026-11-28T00:00:00.000Z' })
  assert.equal(env.schemaVersion, 4)
  assert.deepEqual([env.asOf, env.calendar, env.currency, env.status, env.expectedLagDays], ['2026-11-27', 'us', 'USD', 'complete', 3])
  assert.deepEqual(env.source.map(s => [s.id, s.fetchedAt]), [['research-archive', null], ['tencent-quotes', '2026-11-27T22:05:00Z']])
  assert.deepEqual(env.data, rows)
  const stale = envelopeFor('public/data/hk.json', [...rows, { code: 'CCC', marketRefresh: { priceDate: '2026-11-20' } }])
  assert.deepEqual([stale.calendar, stale.currency, stale.status], ['hk', 'HKD', 'partial'])
})

test('林奇文件的分市场日期与条目一致：Python 行情刷新只改 asOf 时，页面会一直写「PE 停在旧日期」', () => {
  const doc = JSON.parse(readFileSync(new URL('../public/data/lynch.json', import.meta.url), 'utf8'))
  const derived = envelopeFor('lynch.json', doc.data).asOfByMarket
  assert.deepEqual(doc.asOfByMarket, derived)
  const code = "import json,sys; sys.path.insert(0, sys.argv[1]); from dataset_envelope import market_dates; d = json.load(sys.stdin); print(json.dumps(market_dates((k, v.get('peAsOf')) for k, v in d['data'].items())))"
  const py = spawnSync('python3', ['-I', '-c', code, fileURLToPath(new URL('.', import.meta.url))], { input: JSON.stringify(doc), encoding: 'utf8' })
  assert.equal(py.status, 0, py.stderr)
  assert.deepEqual(JSON.parse(py.stdout), derived)
})

test('混合市场文件分别记录 CN / HK / US 数据日，不让全局最新日掩盖落后市场', () => {
  const lynch = envelopeFor('lynch.json', {
    'us:AAA': { peAsOf: '2026-12-03' },
    'cn:600000': { peAsOf: '2026-11-20' },
    'cn:600001': { peAsOf: '2026-11-20' },
    'hk:00700': { peAsOf: '2026-12-03' },
  })
  assert.deepEqual(lynch.asOfByMarket, { cn: '2026-11-20', hk: '2026-12-03', us: '2026-12-03' })
  assert.equal(lynch.asOf, '2026-12-03')

  const prefill = envelopeFor('dcf-prefill.json', { items: [
    { m: 'us', pxDate: '2026-12-03' }, { m: 'cn', pxDate: '2026-11-20' }, { m: 'hk', pxDate: '2026-12-02' },
  ] })
  assert.deepEqual(prefill.asOfByMarket, { cn: '2026-11-20', hk: '2026-12-02', us: '2026-12-03' })
  const auto = envelopeFor('dcf-auto.json', { items: {
    'us:AAA': [0, null, null, null, 1, 'USD', '2026-12-03'],
    'cn:600000': [0, null, null, null, 1, 'CNY', '2026-11-20'],
    'hk:00700': [0, null, null, null, 1, 'HKD', '2026-12-02'],
  } })
  assert.deepEqual(auto.asOfByMarket, prefill.asOfByMarket)

  // 盘中只有少数几家有当天现价：不能把当天当成整个市场的数据日，也不能因此把其余公司算成没更新
  const cnRows = Array.from({ length: 20 }, (_, i) => ({ m: 'cn', c: String(600000 + i), pxDate: i ? '2026-12-23' : '2026-12-24', ...(i ? {} : { pxLive: true }) }))
  const intraday = envelopeFor('dcf-prefill.json', { items: cnRows })
  assert.equal(intraday.asOf, '2026-12-23')
  assert.equal(intraday.status, 'complete')
  const intradayAuto = envelopeFor('dcf-auto.json', { items: Object.fromEntries(cnRows.map(r => [`cn:${r.c}`, [0, null, null, null, 1, 'CNY', r.pxDate, r.pxLive ? 1 : 0]])) })
  assert.equal(intradayAuto.asOf, '2026-12-23')
  assert.equal(intradayAuto.status, 'complete')
  // 整个市场都只有盘中价时才用它
  assert.equal(envelopeFor('dcf-prefill.json', { items: [cnRows[0]] }).asOf, '2026-12-24')

  // 收盘后：行情快照里没有的少数几家由脚本自取当天收盘价，比快照早一天；其余公司不算没更新
  const ahead = n => Array.from({ length: 40 }, (_, i) => ({ m: 'cn', c: String(600000 + i), pxDate: i < n ? '2026-12-24' : '2026-12-23', ...(i < n ? { pxSrc: 'live' } : {}) }))
  const autoOf = rows => ({ items: Object.fromEntries(rows.map(r => [`cn:${r.c}`, [0, null, null, null, 1, 'CNY', r.pxDate, 0]])) })
  for (const file of [envelopeFor('dcf-prefill.json', { items: ahead(3) }), envelopeFor('dcf-auto.json', autoOf(ahead(3)))]) {
    assert.equal(file.asOf, '2026-12-23')
    assert.equal(file.status, 'complete')
  }
  // 当天价已经占到一成以上，说明快照在更新：数据日跟上，剩下的才算没更新
  for (const file of [envelopeFor('dcf-prefill.json', { items: ahead(30) }), envelopeFor('dcf-auto.json', autoOf(ahead(30)))]) {
    assert.equal(file.asOf, '2026-12-24')
    assert.equal(file.status, 'partial')
  }

  const refs = envelopeFor('company-refs.json', { items: {
    'us:AAA': { q: { priceDate: '2026-12-03' } },
    'adr:BBB': { q: { priceDate: '2026-12-02' } },
    'cn:600000': { q: { priceDate: '2026-11-20' } },
    'hk:00700': { q: { priceDate: '2026-12-02' } },
  } })
  assert.deepEqual(refs.asOfByMarket, prefill.asOfByMarket)
  const index = envelopeFor('company-index.json', { items: [] }, { asOf: '2026-12-03', asOfByMarket: prefill.asOfByMarket })
  assert.deepEqual(index.asOfByMarket, prefill.asOfByMarket)
})

test('对象文件外壳与原字段并列；子目录同名文件不套用顶层规则', () => {
  const env = envelopeFor('daily-analysis.json', { schemaVersion: 1, snapshots: [{ dataDate: '2026-11-27', session: 'closed', fetchedAt: '2026-11-27T08:00:00Z', sources: [{ id: 'limitUp', url: 'https://x', fetchedAt: '2026-11-27T08:00:00Z', status: 'ready' }] }] })
  assert.equal(env.asOf, '2026-11-27')
  assert.equal(env.status, 'complete')
  assert.ok(Array.isArray(env.snapshots))
  assert.equal('data' in env, false)
  // 子目录文件按完整相对路径登记：估值覆盖层有自己的规则，不套用顶层公司库 us.json
  assert.equal(specFor('public/data/company-valuations/us.json').shape, 'inline')
  assert.equal(specFor('public/data/company-valuations/us.json').calendar, 'us')
  assert.equal(specFor('public/data/company-valuations/zz.json'), null)
  assert.equal(specFor('/tmp/x/public/data/kpl-stock-600.json').shape, 'wrapped')
  assert.equal(specFor('signal-ledger-2027.json').calendar, 'days')
  assert.throws(() => envelopeFor('unknown.json', {}), /没有外壳规则/)
})

test('注册表键：public/data 下取相对路径（含子目录），临时目录只取文件名；同一文件不重复登记', () => {
  assert.equal(datasetKey('/r/public/data/national-team/meta.json'), 'national-team/meta.json')
  assert.equal(datasetKey('public/data/macro-us.json'), 'macro-us.json')
  assert.equal(datasetKey('/tmp/dataset-x/us.json'), 'us.json')
  assert.equal(datasetKey('company-valuations/us.json'), 'company-valuations/us.json')
  assert.equal(new Set(ENVELOPED_FILES).size, ENVELOPED_FILES.length)
})

test('inline 载荷与外壳同名键：rename 改名后包壳，含义相同的放行，其余报错；已带外壳的载荷原样重包', () => {
  const spec = { shape: 'inline', schemaVersion: 1, currency: 'USD', rename: { source: 'sourceNote', generatedAt: 'dataDate' } }
  const out = preparePayload(spec, { generatedAt: '2026-11-30', source: 'FRED', series: {}, asOf: '2026-11-27', currency: 'USD', schemaVersion: 1 })
  assert.deepEqual(Object.keys(out), ['dataDate', 'sourceNote', 'series', 'asOf', 'currency', 'schemaVersion'])
  assert.throws(() => preparePayload({ shape: 'inline', schemaVersion: 1 }, { source: 'FRED' }), /source=.*rename/)
  assert.throws(() => preparePayload({ shape: 'inline', schemaVersion: 1 }, { generatedAt: '2026-11-30' }), /generatedAt/)
  assert.throws(() => preparePayload({ shape: 'inline', schemaVersion: 2 }, { schemaVersion: 1 }), /schemaVersion/)
  assert.throws(() => preparePayload({ shape: 'inline', schemaVersion: 1 }, { data: [] }), /data=/)
  assert.throws(() => preparePayload(spec, { source: 'a', sourceNote: 'b' }), /已有 sourceNote/)
  const enveloped = envelopeFor('daily-analysis.json', { snapshots: [] })
  assert.equal(preparePayload(spec, enveloped), enveloped)
  // 数组 / wrapped 载荷不处理
  assert.deepEqual(preparePayload({ shape: 'wrapped' }, [1]), [1])
})

test('拆外壳兼容旧文件；外壳字段不合规时抛错', () => {
  const env = envelopeFor('lynch.json', { 'us:AAA': { peAsOf: '2026-11-27' } })
  assert.deepEqual(datasetPayload(env), { 'us:AAA': { peAsOf: '2026-11-27' } })
  assert.deepEqual(unwrapDataset([1]), { meta: null, data: [1] })
  assert.equal(isDatasetEnvelope({ schemaVersion: 1, generatedAt: 'x' }), false)
  assert.throws(() => unwrapDataset({ ...env, calendar: 'moon' }), /calendar/)
})

test('脚本侧拒绝不存在的日历日期，允许合法闰日并兼容没有 asOfByMarket 的旧外壳', () => {
  const env = envelopeFor('lynch.json', { 'us:AAA': { peAsOf: '2028-02-29' } })
  assert.deepEqual(metaProblems(pickMeta(env)), [])
  for (const asOf of ['2026-02-30', '2025-99-99', '2027-02-29']) {
    assert.ok(metaProblems(pickMeta({ ...env, asOf })).some(problem => problem.startsWith('asOf ')))
  }
  assert.ok(metaProblems(pickMeta({ ...env, asOfByMarket: { cn: '2026-02-30' } })).some(problem => problem.startsWith('asOfByMarket ')))
  const legacy = { ...env }
  delete legacy.asOfByMarket
  assert.deepEqual(metaProblems(pickMeta(legacy)), [])
})

test('写文件：除生成时间、取数时间外内容不变就不动文件；内容变了才写', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dataset-'))
  try {
    const file = join(dir, 'us.json')
    assert.equal(writeDatasetFile(file, rows, { generatedAt: '2026-11-28T00:00:00.000Z' }), true)
    const first = readFileSync(file, 'utf8')
    // cn / us 沿用紧凑格式
    assert.equal(first.split('\n').length, 2)
    assert.equal(writeDatasetFile(file, rows, { generatedAt: '2026-11-29T00:00:00.000Z' }), false)
    assert.equal(readFileSync(file, 'utf8'), first)
    assert.equal(writeDatasetFile(file, [...rows, { code: 'CCC' }]), true)
    assert.equal(readDataset(file).data.length, 3)
    // 旧文件（无外壳）会被改写成带外壳
    writeFileSync(join(dir, 'x.json'), '[1]')
    assert.equal(writeDataset(join(dir, 'x.json'), { ...envelopeFor('us.json', []), data: [] }), true)
    assert.ok(statSync(join(dir, 'x.json')).size > 3)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('迁移重包保留规则外的运行时来源，按 id 去重且 --check 不误报', () => {
  const root = mkdtempSync(join(tmpdir(), 'dataset-migrate-'))
  const script = fileURLToPath(new URL('./migrate-dataset-envelope.mjs', import.meta.url))
  try {
    mkdirSync(join(root, 'public/data'), { recursive: true })
    const name = 'ths-tab-etf.json'
    const file = join(root, 'public/data', name)
    const generatedAt = '2026-11-30T22:09:14.071Z'
    const ruleSource = { id: 'eastmoney-kline', url: 'https://push2his.eastmoney.com/api/qt/stock/kline/get', fetchedAt: generatedAt }
    const existing = envelopeFor(name, {
      asOf: '2026-11-30', generatedAt,
      sources: [{ id: ruleSource.id, url: ruleSource.url }],
    }, { generatedAt })
    const tencent = { id: 'tencent-kline', url: 'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get', fetchedAt: '2026-11-30T22:09:14.071Z' }
    const runtime = { id: 'runtime-source', url: null, fetchedAt: null }
    existing.source = [
      tencent,
      { ...ruleSource, fetchedAt: '2026-01-01T00:00:00.000Z' },
      runtime,
      { ...tencent, url: 'https://duplicate.invalid', fetchedAt: '2026-01-01T00:00:00.000Z' },
    ]
    writeFileSync(file, `${JSON.stringify(existing, null, 2)}\n`)
    const run = (...args) => spawnSync(process.execPath, [script, '--root', root, ...args], { encoding: 'utf8' })

    const rewritten = run(name)
    assert.equal(rewritten.status, 0, rewritten.stderr)
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')).source, [ruleSource, tencent, runtime])
    const once = readFileSync(file, 'utf8')
    const unchanged = run(name)
    assert.equal(unchanged.status, 0, unchanged.stderr)
    assert.equal(unchanged.stdout.trim(), `未变 ${name}`)
    assert.equal(readFileSync(file, 'utf8'), once)
    const checked = run('--check', name)
    assert.equal(checked.status, 0, checked.stderr)
    assert.match(checked.stdout, /1 个已注册文件的外壳都与规则一致/)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('Python 工具与 JS 同一识别规则；沿用原外壳，内容不变不改生成时间', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dataset-py-'))
  try {
    const file = join(dir, 'lynch.json')
    writeDatasetFile(file, { 'us:AAA': { peAsOf: '2026-11-27', pe: 10 } }, { generatedAt: '2026-11-28T00:00:00.000Z' })
    const script = [
      'import json, sys',
      `sys.path.insert(0, ${JSON.stringify(fileURLToPath(new URL('.', import.meta.url)))})`,
      'from dataset_envelope import read_dataset, rewrap, max_date',
      'doc, data = read_dataset(sys.argv[1])',
      'same = rewrap(doc, data)',
      "data['us:AAA']['pe'] = 11",
      "changed = rewrap(doc, data, asOf=max_date([v.get('peAsOf') for v in data.values()]))",
      "print(json.dumps({'same': same['generatedAt'], 'changed': changed['generatedAt'], 'asOf': changed['asOf'], 'asOfByMarket': changed['asOfByMarket'], 'pe': changed['data']['us:AAA']['pe'], 'legacy': rewrap([1], [2])}))",
    ].join('\n')
    const r = spawnSync('python3', ['-I', '-c', script, file], { encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
    const out = JSON.parse(r.stdout)
    assert.equal(out.same, '2026-11-28T00:00:00.000Z')
    assert.notEqual(out.changed, '2026-11-28T00:00:00.000Z')
    assert.match(out.changed, /T.*Z$/)
    assert.deepEqual([out.asOf, out.pe, out.legacy], ['2026-11-27', 11, [2]])
    assert.deepEqual(out.asOfByMarket, { us: '2026-11-27' })
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
