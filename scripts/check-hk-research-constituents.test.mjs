import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HK_INDEX_CODES } from './market-cycle-hk-universe.mjs'
import {
  officialHkConstituentCodes,
  researchHkCodes,
  diffHkResearchVsOfficial,
  diffFromOfficialBodies,
  checkHkResearchConstituents,
} from './check-hk-research-constituents.mjs'

const TODAY = '2026-11-27'
const DATE_TIME = '2026-11-27 16:08:38'
const NAMES = { hsi: 'Hang Seng Index', hstech: 'Hang Seng TECH Index' }

/** 固定官方响应样例（不联网）：形状对齐 metadata/v2 rt。 */
const row = (code, indexCode) => ({
  indexCode, indexName: NAMES.hsi, stockCode: code, stockName: `S${code}`,
  exchangeListed: 'Hong Kong Stock Exchange', dateTime: DATE_TIME, isDummy: 'N', stockType: 'HK',
})
const body = (market, codes) => {
  const indexCode = HK_INDEX_CODES[market]
  return {
    code: '0',
    message: 'success',
    data: {
      numOfConsList: [{ indexName: NAMES[market], indexCode, subIndexes: null, count: codes.length }],
      historicalChangeOfCons: [],
      viewConsDetail: { [indexCode]: codes.map(c => row(String(c), indexCode)) },
    },
  }
}

test('officialHkConstituentCodes 合并恒指∪恒科并去重补零', () => {
  const codes = officialHkConstituentCodes({
    hsi: { status: 'ok', codes: ['00001', '00700', '01519'] },
    hstech: { status: 'ok', codes: ['00700', '00020', '00100'] },
  })
  assert.deepEqual(codes, ['00001', '00020', '00100', '00700', '01519'])
})

test('diffHkResearchVsOfficial 以清单形式报出缺漏，池内多余成分不算缺失', () => {
  const result = diffHkResearchVsOfficial({
    officialCodes: ['00001', '00020', '01519'],
    researchCodes: ['00001', '09999'], // 09999 = H 股补充，应保留；00020/01519 缺
    dates: { hsi: TODAY, hstech: TODAY },
  })
  assert.equal(result.ok, false)
  assert.deepEqual(result.missing, ['00020', '01519'])
  assert.equal(result.officialCount, 3)
  assert.equal(result.researchCount, 2)
})

test('diffFromOfficialBodies 用固定官方样例比对研究池（不联网）', () => {
  const hsiBody = body('hsi', [1, 1519, 700])
  const hstechBody = body('hstech', [20, 100, 700])
  const research = [{ code: '00001' }, { code: '00700' }, { code: '09999' }]
  const result = diffFromOfficialBodies({
    hsiBody, hstechBody, researchCompanies: research, today: TODAY,
  })
  assert.equal(result.ok, false)
  assert.deepEqual(result.missing, ['00020', '00100', '01519'])
  assert.equal(result.dates.hsi, '2026-11-27')
  assert.equal(result.dates.hstech, '2026-11-27')
})

test('研究池已齐时 missing 为空', () => {
  const hsiBody = body('hsi', [1, 700])
  const hstechBody = body('hstech', [20, 700])
  const research = [{ code: '1' }, { code: '00020' }, { code: '00700' }, { code: '08888' }]
  const result = diffFromOfficialBodies({
    hsiBody, hstechBody, researchCompanies: research, today: TODAY,
  })
  assert.equal(result.ok, true)
  assert.deepEqual(result.missing, [])
  assert.equal(researchHkCodes(research).includes('00001'), true)
})

/** 在临时目录写一份 universes 快照与 hk.json（旧版无外壳数组，datasetPayload 原样返回），不依赖仓库里随官方名单变化的数据。 */
function writeFixture({ hsi, hstech, research }) {
  const dir = mkdtempSync(join(tmpdir(), 'hk-constituents-'))
  const universeFile = join(dir, 'universes.json')
  const hkJson = join(dir, 'hk.json')
  const u = (codes, date) => (codes ? { status: 'ok', date, codes } : { status: 'missing' })
  writeFileSync(universeFile, JSON.stringify({ universes: { hsi: u(hsi, '2026-12-14'), hstech: u(hstech, '2026-12-14') } }))
  writeFileSync(hkJson, JSON.stringify(research.map(code => ({ code }))))
  return { dir, universeFile, hkJson }
}

function capture() {
  const lines = []
  return { lines, log: { log: m => lines.push(['log', m]), warn: m => lines.push(['warn', m]) } }
}

test('checkHkResearchConstituents：研究池覆盖恒指∪恒科时报告已覆盖', () => {
  const f = writeFixture({ hsi: ['5', '00700'], hstech: ['00700', '9988'], research: ['00005', '00700', '09988', '00001'] })
  try {
    const { lines, log } = capture()
    const result = checkHkResearchConstituents({ universeFile: f.universeFile, hkJson: f.hkJson, log })
    assert.equal(result.ok, true)
    assert.equal(result.skipped, false)
    assert.deepEqual(result.missing, [])
    assert.equal(result.officialCount, 3)
    assert.deepEqual(lines.map(([level]) => level), ['log'])
  } finally { rmSync(f.dir, { recursive: true, force: true }) }
})

test('checkHkResearchConstituents：官方名单新增成分只告警列出缺漏，不抛错', () => {
  const f = writeFixture({ hsi: ['00005'], hstech: ['00700', '02525', '6809'], research: ['00005', '00700'] })
  try {
    const { lines, log } = capture()
    const result = checkHkResearchConstituents({ universeFile: f.universeFile, hkJson: f.hkJson, log })
    assert.equal(result.ok, false)
    assert.equal(result.skipped, false)
    assert.deepEqual(result.missing, ['02525', '06809'])
    assert.deepEqual(lines.map(([level]) => level), ['warn'])
    assert.match(lines[0][1], /缺少 2 只当期成分.*02525, 06809/)
  } finally { rmSync(f.dir, { recursive: true, force: true }) }
})

test('checkHkResearchConstituents：名单未落盘时跳过，文件坏了也只告警', () => {
  const f = writeFixture({ research: ['00700'] })
  try {
    const skipped = checkHkResearchConstituents({ universeFile: f.universeFile, hkJson: f.hkJson, log: capture().log })
    assert.equal(skipped.skipped, true)
    assert.equal(skipped.ok, true)
    writeFileSync(f.hkJson, '{not json')
    writeFileSync(f.universeFile, JSON.stringify({ universes: { hsi: { status: 'ok', date: '2026-12-14', codes: ['00700'] } } }))
    const broken = checkHkResearchConstituents({ universeFile: f.universeFile, hkJson: f.hkJson, log: capture().log })
    assert.equal(broken.skipped, true)
    assert.equal(broken.ok, false)
    assert.ok(broken.error)
  } finally { rmSync(f.dir, { recursive: true, force: true }) }
})

// 读仓库里的真实文件：只验证「只告警不抛错」的契约。缺漏由 market-cycle-update 每周告警提示，
// 不在 CI 断言为 0——恒指 / 恒科调样（例如 2026-12-07 恒科扩至 50 只）不该挡住整站发布。
test('checkHkResearchConstituents 读落盘文件只告警不抛错', () => {
  const { lines, log } = capture()
  const result = checkHkResearchConstituents({ log })
  assert.equal(typeof result.ok, 'boolean')
  assert.ok(Array.isArray(result.missing))
  assert.ok(lines.length >= 1)
})
