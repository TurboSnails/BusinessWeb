import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fxCsv, verifySeries, verifyR2Series, checkSignals, storeSupplement, checkInputs, compareCalendars, checkR2Tiers } from './check-rebalance-inputs.mjs'

const temp = t => {
  const dir = mkdtempSync(join(tmpdir(), 'rebalance-inputs-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
const sha = text => createHash('sha256').update(text).digest('hex')
const page = `<p>Release Date: November 30, 2026</p><table><thead><tr>
  ${[23,24,25,26,27].map((n, i) => '<th id="a'+(i+3)+'">Nov. '+n+'</th>').join('')}
  </tr></thead><tr><th> CHINA, P.R. </th><td headers="a2 a1 r1">YUAN</td>
  ${['7.11','7.12','7.13','ND','7.15'].map((v,i) => '<td headers="a'+(i+3)+' a1 r1">'+v+'</td>').join('')}
  </tr></table>`

test('周报汇率只在纽约实际发布时间可知，缺报日不补价', () => {
  const lines = fxCsv(page).trim().split('\n')
  assert.equal(lines[0], 'observation_date,available_at,DEXCHUS')
  assert.equal(lines.length, 5)
  assert.equal(lines[1], '2026-11-23,2026-11-30 16:15:00,7.1100')
  assert.equal(lines[4], '2026-11-27,2026-11-30 16:15:00,7.1500')
  assert.ok(lines.slice(1).every(line => line.includes(',2026-11-30 16:15:00,')))
  assert.ok(!lines.some(line => line.startsWith('2026-11-26')))
})

test('拒绝错期、错币种、缺行、错日、非正价格和未核对的新版本', t => {
  for (const bad of ['无效页面', page.replace('November 30','November 29'), page.replace('YUAN','USD'),
    page.replace('7.11','ND'), page.replace('Nov. 25','Nov. 24'), page.replace('7.12','0')]) {
    assert.throws(() => fxCsv(bad))
  }
  const path = join(temp(t), 'h10.csv')
  assert.throws(() => storeSupplement(path, fxCsv(page)), /版本/)
  assert.throws(() => readFileSync(path), { code: 'ENOENT' })
})

test('下载只写入已核对版本，反复执行不覆盖已有的不同数据', t => {
  const path = join(temp(t), 'local', 'h10.csv')
  const csv = fxCsv(page)
  storeSupplement(path, csv, sha(csv))
  storeSupplement(path, csv, sha(csv))
  assert.equal(readFileSync(path, 'utf8'), csv)
  writeFileSync(path, '其他版本')
  assert.throws(() => storeSupplement(path, csv, sha(csv)), /版本/)
  assert.equal(readFileSync(path, 'utf8'), '其他版本')
})

test('按冻结记录的完整路径和哈希验收，不能拿另一个同名或同日期的文件替代', t => {
  const dir = temp(t)
  const path = join(dir, 'series', 'sample.csv')
  mkdirSync(join(dir, 'series'))
  const original = 'date,strategy,benchmark,weight\n2020-01-02,1,1,0.8\n2020-01-03,1,1,0.8\n'
  const manifest = join(dir, 'FREEZE.md')
  writeFileSync(path, original)
  writeFileSync(manifest, sha(original) + '  other/sample.csv\n')
  assert.throws(() => verifySeries(dir, 'series/sample.csv'), /清单/)
  writeFileSync(manifest, sha(original) + '  ./series/sample.csv\n')
  assert.deepEqual(verifySeries(dir, 'series/sample.csv'), ['2020-01-02', '2020-01-03'])
  assert.throws(() => verifySeries(dir, 'series/sample.csv', path, sha('更换过的清单')), /版本/)
  writeFileSync(path, original.replace('0.8','0.7'))
  assert.throws(() => verifySeries(dir, 'series/sample.csv'), /版本/)
  const repeated = original.replace('2020-01-03', '2020-01-02')
  writeFileSync(path, repeated)
  writeFileSync(manifest, sha(repeated) + '  series/sample.csv\n')
  assert.throws(() => verifySeries(dir, 'series/sample.csv'), /日期/)
})

test('复用已有 SPY 与 IEF 行情、现金分配和日历，只核对完整性', () => {
  const result = checkSignals('docs/research')
  const { start, end, days } = result
  assert.deepEqual({ start, end, days }, { start: '2004-12-01', end: '2026-11-27', days: 5533 })
})

test('各市场用自己的日期，拆分停牌只能记作缺口，不能视作成交', () => {
  const cn = ['2019-12-31', '2021-10-21', '2021-10-22', '2026-11-27']
  const data = {
    HOLD_SPX: ['2019-12-31', '2021-10-22', '2021-10-25', '2026-11-27', '2026-11-30'],
    'L-152_yearly': cn, 'L-004_etf4-2020': cn, 'L-093_C1': ['2018-01-02', ...cn],
    'L-149_etf512890': cn.filter(d => d !== '2021-10-22'),
  }
  assert.deepEqual(compareCalendars(data), { usOnly: 1, cnOnly: 1, missing: ['2021-10-22'] })
  for (const [key, dates] of [
    ['L-149_etf512890', cn], ['L-149_etf512890', cn.filter(d => d !== '2021-10-21')],
    ['L-093_C1', cn.slice(1)], ['L-004_etf4-2020', [...cn.slice(0, 2), '2021-10-25', cn.at(-1)]],
    ['HOLD_SPX', []],
  ]) assert.throws(() => compareCalendars({ ...data, [key]: dates }), /日期|缺口/)
})

test('新机器即使同时缺多个文件也逐项报告，绝不判就绪', t => {
  const out = checkInputs(temp(t))
  assert.ok(out.problems.length >= 4)
  for (const name of ['R2-live2021','H.10','SPY','L-152_yearly']) assert.ok(out.problems.some(p => p.includes(name)), name)
})

test('对照交易所日历检查共同缺日和错日，不能只比行数或各腿相同', () => {
  const days = ['2019-12-31', '2021-10-21', '2021-10-22', '2026-11-27']
  const calendars = { XNYS: days, XSHG: days }
  const cn = { 'L-152_yearly': days, 'L-093_C1': days, 'L-149_etf512890': days.filter(d => d !== '2021-10-22') }
  assert.equal(compareCalendars({ HOLD_SPX: days, ...cn }, calendars).usOnly, 0)
  const missing = Object.fromEntries(Object.entries(cn).map(([k, a]) => [k, a.filter(d => d !== '2021-10-21')]))
  assert.throws(() => compareCalendars({ HOLD_SPX: days, ...missing }, calendars), /XSHG.*2021-10-21/)
  const weekend = days.with(2, '2021-10-23')
  assert.throws(() => compareCalendars({ HOLD_SPX: weekend, ...cn }, calendars), /XNYS.*2021-10-22/)
})

test('源文件审查与可交易性分开，R2 缺件时仍给出其他市场限制', () => {
  const audit = checkInputs('.', '/does-not-exist/original.csv')
  assert.equal(audit.filesVerified, false)
  assert.equal(audit.coverageVerified, false)
  assert.equal(audit.executionReady, false)
  assert.ok(audit.problems.some(s => s.includes('R2-live2021')))
  assert.ok(!audit.problems.some(s => s.includes('/does-not-exist')))
  // 旧净值和 H.10 补段只存本机，干净检出时也要核验公开输入。
  if (audit.calendars) assert.deepEqual(audit.calendars, { XSHG: 1674, XNYS: 1737, usOnly: 121, cnOnly: 58 })
  else assert.ok(audit.problems.some(s => s.includes('短窗口记录日')))
  assert.deepEqual(audit.china.broadMissing['512100'], ['2022-09-02'])
  if (audit.china.noticeEvidence) {
    const evidence = audit.china.noticeEvidence
    const lowVol = evidence.events['512890']
    assert.equal(evidence.zone, 'Asia/Shanghai')
    assert.deepEqual(evidence.notices.filter(notice => notice.code === '512890').map(
      ({ purpose, publishedOn, publishedAt }) => [purpose, publishedOn, publishedAt],
    ), [['schedule', '2021-10-13', null], ['confirmation', '2021-10-25', null]])
    assert.equal(lowVol.unitsRegisteredOn, '2021-10-22')
    assert.equal(lowVol.brokerUnitsQueryableFrom, '2021-10-25')
    assert.equal(lowVol.brokerUnitsAvailableAt, null)
    assert.equal(evidence.events['512100'].unitsPerOldUnit, 0.36555)
    assert.equal(evidence.events['512100'].roundFractionalUnitsUp, true)
    assert.equal(evidence.events['159915'].resumptionScheduledTime, '10:30:00')
    assert.equal(evidence.events['159915'].nextQuoteOn, '2021-02-09')
  } else assert.ok(audit.problems.some(s => s.includes('A 股 ETF 停牌公告')))
  assert.equal(audit.distributions.SPY.count, 88)
  assert.equal(audit.distributions.IEF.count, 264)
  assert.deepEqual(audit.distributions.SPY.sameDay, ['2006-06-16'])
  assert.equal(audit.distributions.SPY.conflicts[0].status, 'unresolved')
  assert.equal(audit.distributions.SPY.conflicts[0].resolvedPayOn, null)
  assert.deepEqual(audit.distributions.IEF.nonSession, ['2023-04-07'])
  assert.equal(audit.distributions.SPY.cashAvailableAt, null)
  assert.equal(audit.distributions.IEF.cashAvailableAt, null)
  assert.equal(audit.fx.availableByEnd, false)
  assert.equal(audit.fx.usage, 'valuation-only')
  assert.ok(audit.limits.some(s => s.includes('可用余额')))
})

test('缺失 R2 才从冻结摘要对应的快照恢复，指定文件优先，任何版本变化均停止', t => {
  const root = temp(t)
  const us = join(root, 'us')
  const staging = join(root, 'research-py/data/raw/.staging/rebalance-e2')
  const r2 = 'L-078_R2-live2021.csv'
  const csv = 'date,nav\n2020-01-02,1\n2020-01-03,1\n'
  const digest = sha(csv)
  const snapshotDir = join(root, 'research-py/.snapshots', digest.slice(0, 2))
  const snapshot = join(snapshotDir, digest)
  const manifest = digest + '  ' + r2 + '\n'
  const verify = explicit => verifyR2Series(root, us, explicit, sha(manifest))
  mkdirSync(us)
  writeFileSync(join(us, 'FREEZE.md'), manifest)
  mkdirSync(staging, { recursive: true })
  mkdirSync(snapshotDir, { recursive: true })
  assert.throws(() => verify(), { code: 'ENOENT' })
  writeFileSync(snapshot, '错误版本')
  assert.throws(() => verify(), /版本/)
  writeFileSync(snapshot, csv)
  assert.deepEqual(verify(), { dates: ['2020-01-02', '2020-01-03'], source: 'snapshot' })
  const explicit = join(root, 'original.csv')
  assert.equal(verify(explicit).source, 'snapshot')
  const staged = join(staging, r2)
  writeFileSync(staged, csv)
  assert.equal(verify().source, 'staging')
  writeFileSync(explicit, '错误版本')
  assert.throws(() => verify(explicit), /版本/)
  writeFileSync(explicit, csv)
  assert.equal(verify(explicit).source, 'explicit')
  writeFileSync(staged, '错误版本')
  assert.throws(() => verify(), /版本/)
  writeFileSync(join(us, 'FREEZE.md'), '错误清单')
  assert.throws(() => verify(explicit), /版本/)
})

test('恢复提示区分同版本快照、缺件、版本变化和仅存在，不能代替原版 R2', t => {
  const root = temp(t)
  const us = 'docs/research/full-rebacktest-2026-12-22/us'
  mkdirSync(join(root, us), { recursive: true })
  writeFileSync(join(root, us, 'FREEZE.md'), readFileSync(join(us, 'FREEZE.md')))
  const raw = join(root, 'raw')
  mkdirSync(raw)
  writeFileSync(join(raw, 'y_DBMF.json'), '同名文件的新版本')
  const result = checkInputs(root, undefined, raw)
  assert.equal(result.filesVerified, false)
  assert.deepEqual(result.r2Recovery.mismatch, ['y_DBMF.json'])
  assert.ok(result.r2Recovery.missing.includes('fred_DTB3.csv'))
  assert.ok(result.r2Recovery.missing.includes('series/v22-tiers.csv'))
  assert.ok(result.r2Recovery.unverified.every(item => !item.present))
  assert.deepEqual(result.r2Recovery.matched, [])
  assert.ok(result.problems.some(line => line.includes('R2-live2021')))
  assert.ok(result.limits.some(line => line.includes('--r2-raw') && line.includes('/private/tmp/bwrb/us/raw')))
  writeFileSync(join(root, us, 'FREEZE.md'), '被替换')
  const changed = checkInputs(root, undefined, raw)
  assert.equal(changed.r2Recovery, undefined)
  assert.ok(changed.problems.some(s => s.includes('版本')))
})

// 原始档位表不入库。用合成月份检查解析和覆盖，真实文件只通过冻结版本核验后读取。
const tiersCsv = [
  ',sahm,repair,tier,label',
  ...Array.from({ length: (2026 - 1973) * 12 + 11 }, (_, i) => {
    const month = new Date(Date.UTC(1973, i, 1)).toISOString().slice(0, 7)
    return month + ',0,0,3,偏进攻'
  }),
].join('\n')

test('旧 R2 档位表覆盖原信号月份，首列 sahm 不能作为股票权重', () => {
  const tiers = checkR2Tiers(tiersCsv)
  assert.deepEqual(tiers, {
    from: '1973-01', through: '2026-11', requiredFrom: '1986-12', requiredThrough: '2026-10',
    tierColumn: 'tier', legacyFirstDataColumn: 'sahm', equityWeightsByTier: [0.30, 0.50, 0.70, 0.85, 1.00],
    releaseTimesVerified: false,
  })
  const audit = checkInputs('.', '/does-not-exist/original.csv')
  assert.equal(audit.filesVerified, false)
  if (audit.r2Recovery.missing.includes('series/v22-tiers.csv')) {
    assert.equal(audit.r2Recovery.tiers, undefined)
    assert.ok(!audit.limits.some(line => line.includes('--tiers')))
  } else {
    assert.deepEqual(audit.r2Recovery.tiers, tiers)
    assert.ok(audit.limits.some(line => line.includes('--tiers') && line.includes('sahm')))
  }
})

test('R2 档位表拒绝列名冲突、非法档位和任意月份缺口', () => {
  const lines = tiersCsv.trimEnd().split('\n')
  assert.throws(() => checkR2Tiers(tiersCsv.replace(',tier,', ',equity,')), /tier 列/)
  assert.throws(() => checkR2Tiers(tiersCsv.replace(',repair,tier,', ',tier,tier,')), /tier 列/)
  assert.throws(() => checkR2Tiers([lines[0], lines[1].replace(/,3,偏进攻$/, ',5,偏进攻'), ...lines.slice(2)].join('\n')), /编号无效/)
  assert.throws(() => checkR2Tiers([lines[0], ...lines.slice(2, 20), ...lines.slice(21)].join('\n')), /月份缺漏/)
  assert.throws(() => checkR2Tiers([lines[0], lines[1], ...lines.slice(1)].join('\n')), /重复/)
  assert.throws(() => checkR2Tiers(lines.slice(0, -2).join('\n')), /未覆盖/)
})
