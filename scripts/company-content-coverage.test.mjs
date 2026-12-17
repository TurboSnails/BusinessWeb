import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import {
  asOfHasEvidence,
  fieldStatus,
  hasSources,
  inspectCompany,
  inspectCrossFiles,
  isPlaceholderValue,
  isPureDateAsOf,
  loadFromRoot,
  loadRefsItems,
  locator,
  runCoverageCheck,
  substantiveText,
} from './company-content-coverage.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

const fullCompany = (over = {}) => ({
  code: 'AAA',
  name: '示例',
  market: 'us',
  sector: '信息技术',
  batch: 't',
  rating: '观察',
  headline: '观察：有逻辑',
  metrics: [['原件财务核读', '营收已核；https://example.com/a.pdf']],
  thesis: ['订阅收入增长可验证'],
  risk: ['客户集中'],
  next: ['下一季毛利率'],
  asOf: '研究截至 2026-10-01；来源公司 10-Q',
  profile: '云软件',
  moat: ['高切换成本'],
  ...over,
})

test('多家公司共用报告时分别核对文件和公司锚点', t => {
  const root = mkdtempSync(join(tmpdir(), 'cov-anchor-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'public'))
  writeFileSync(join(root, 'public', 'report.html'), '<article id="us-AAA"></article>')
  const inspect = researchReport => inspectCrossFiles(fullCompany({ researchReport }), {
    market: 'us', root, indexEntry: {}, refEntry: {},
  })
  assert.deepEqual(inspect('report.html#us-AAA'), [])
  assert.match(inspect('report.html#us-ABC')[0].detail, /锚点/)
  assert.match(inspect('missing.html#us-AAA')[0].detail, /文件不存在/)
})

test('占位检测：初筛套话命中，正常论点不命中', () => {
  assert.equal(isPlaceholderValue(['程序化初筛占位，尚未形成投资论点']), true)
  assert.equal(isPlaceholderValue(['订阅 + 消费双轮，毛利率可验证']), false)
  for (let i = 0; i < 2; i++) assert.equal(isPlaceholderValue(['[MISSING]']), true)
  assert.equal(isPlaceholderValue(['续约率下降', '[MISSING]']), false)
  assert.ok(substantiveText(['真实逻辑', '[MISSING]']).includes('真实逻辑'))
})

test('纯日期 asOf 不算证据；带研究线索才算', () => {
  assert.equal(isPureDateAsOf('2026-10-01'), true)
  assert.equal(isPureDateAsOf('2026-10-01T16:00:00+08:00'), true)
  assert.equal(asOfHasEvidence('2026-10-01'), false)
  assert.equal(hasSources({ asOf: '行情来源：https://example.org；原研究：2026-10-01', metrics: [['行情来源', 'https://example.org']] }), false)
  assert.equal(asOfHasEvidence('研究截至 2026-10-01；来源公司公告'), true)
  assert.equal(hasSources(fullCompany({ asOf: '2026-10-01', researchReport: undefined, metrics: [['价格锚点', '10']] })), false)
  assert.equal(hasSources(fullCompany({ asOf: '2026-10-01', researchReport: 'research/x.md', metrics: [] })), true)
})

test('定位用页面路径而非 raw json 行号', () => {
  assert.equal(locator('cn', '000009', 'moat'), '/research-notes/cn/000009#cd-thesis')
  assert.equal(locator('us', 'MSFT'), '/research-notes/us/MSFT')
})

test('误报：有原件线索不报 sources missing', () => {
  assert.equal(fieldStatus(fullCompany(), 'sources').status, 'ok')
  assert.equal(inspectCompany(fullCompany(), { market: 'us' }).filter(i => i.kind === 'missing').length, 0)
})

test('漏报：空研究字段与无证据来源要报 missing', () => {
  const issues = inspectCompany(fullCompany({
    thesis: [], risk: [], next: [], profile: '', moat: [],
    asOf: '2026-10-01', researchReport: undefined, metrics: [['价格锚点', '10 元']],
  }), { market: 'us' })
  const missing = new Set(issues.filter(i => i.kind === 'missing').map(i => i.field))
  for (const f of ['thesis', 'risk', 'next', 'sources', 'profile', 'moat']) assert.ok(missing.has(f), f)
})

test('程序化初筛：sources/moat/profile 为 na', () => {
  const stub = fullCompany({
    auto: true, reviewed: false, researchReport: undefined,
    asOf: '2026-10-01', metrics: [], moat: [], profile: '',
  })
  assert.equal(fieldStatus(stub, 'sources').status, 'na')
  assert.equal(fieldStatus(stub, 'moat').status, 'na')
  assert.equal(fieldStatus(stub, 'profile').status, 'na')
})

test('loadRefsItems 读 items 映射，不把外壳当 map', () => {
  const items = loadRefsItems({
    schemaVersion: 1,
    source: [{ id: 't', url: null, fetchedAt: null }],
    asOf: '2026-12-01',
    generatedAt: '2026-12-01T00:00:00.000Z',
    frequency: 'daily',
    expectedLagDays: 1,
    calendar: 'us',
    units: {},
    currency: null,
    status: 'complete',
    items: { 'cn:688779': { n: '五矿新能' } },
  })
  assert.equal(items['cn:688779'].n, '五矿新能')
  assert.equal(items.schemaVersion, undefined)
})

test('夹具：索引/refs 缺失、无详情、占位；两次运行确定性一致', () => {
  const companiesByMarket = {
    us: [fullCompany({ code: 'ECHO', name: '空壳', thesis: [], risk: [], next: [], profile: '', moat: [], asOf: '2026-01-01', metrics: [] })],
    ndx: [],
    adr: [fullCompany({ code: 'TSM', name: '台积电', market: 'adr', researchReport: 'research/ok.md' })],
    hk: [fullCompany({
      code: '00020', name: '占位港股', market: 'hk', auto: true, reviewed: false,
      thesis: ['程序化初筛占位，尚未形成投资论点'], researchReport: undefined, asOf: '2026-01-01', metrics: [],
    })],
    cn: [fullCompany({ code: '000001', name: '平安银行', market: 'cn' })],
  }
  const indexItems = [
    { c: 'ECHO', n: '空壳', m: 'us' },
    { c: 'TSM', n: '台积电', m: 'adr' },
    { c: '00020', n: '占位港股', m: 'hk' },
    // 000001 有意不进索引 → missing index
    { c: 'NOPE', n: '幽灵', m: 'cn' }, // 无详情
  ]
  const refs = {
    'us:ECHO': { n: '空壳' },
    'adr:TSM': { n: '台积电' },
    // hk:00020 缺 refs
    'cn:000001': { n: '平安银行-错名' },
  }
  const dir = mkdtempSync(join(tmpdir(), 'cov-fix-'))
  mkdirSync(join(dir, 'public', 'research'), { recursive: true })
  writeFileSync(join(dir, 'public', 'research', 'ok.md'), 'x')

  const input = { companiesByMarket, indexItems, refs, root: dir, sampleLimit: 5 }
  const a = runCoverageCheck(input)
  const b = runCoverageCheck(input)
  const key = i => `${i.kind}|${i.market}|${i.code}|${i.field}|${i.detail}`
  assert.deepEqual(a.issues.map(key).sort(), b.issues.map(key).sort())

  assert.ok(a.issues.some(i => i.kind === 'missing' && i.code === 'ECHO' && i.field === 'thesis'))
  assert.ok(a.issues.some(i => i.kind === 'placeholder' && i.code === '00020' && i.field === 'thesis'))
  assert.equal(a.summary.issueCount, a.issues.filter(i => i.kind !== 'na').length)
  assert.ok(a.issues.some(i => i.kind === 'na' && i.code === '00020' && i.field === 'sources'))
  assert.ok(a.issues.some(i => i.kind === 'missing' && i.code === '000001' && i.field === 'index'))
  assert.ok(a.issues.some(i => i.kind === 'missing' && i.code === '00020' && i.field === 'refs'))
  assert.ok(a.issues.some(i => i.kind === 'inconsistent' && i.code === '000001' && i.field === 'name'))
  assert.ok(a.issues.some(i => i.kind === 'no_detail' && i.code === 'NOPE'))
  assert.ok(a.issues.every(i => !i.path.includes('public/data/cn.json#')))

  rmSync(dir, { recursive: true, force: true })
})

test('真实合并：覆盖五个分组，688779/SOFI/000009 不再假阳性', async () => {
  const report = await loadFromRoot(ROOT, { sampleLimit: 3 })
  for (const market of ['us', 'ndx', 'adr', 'cn', 'hk']) assert.ok(report.byMarket[market].summary.companyCount > 0)

  const fp = report.issues.filter(i =>
    (i.code === '688779' && i.kind === 'inconsistent' && i.field === 'name')
    || (i.code === 'SOFI' && i.kind === 'missing' && (i.field === 'profile' || i.field === 'moat'))
    || (i.code === '000009' && i.kind === 'missing' && i.field === 'moat'),
  )
  assert.deepEqual(fp, [], fp.map(i => `${i.kind}:${i.field}:${i.code}`).join(','))

  assert.ok(report.topCategories.every(i => i.kind !== 'na'))
  // 定位应是页面
  const sample = report.issues.find(i => i.kind === 'missing' && i.field === 'moat')
  if (sample) assert.match(sample.path, /^\/research-notes\//)
})
