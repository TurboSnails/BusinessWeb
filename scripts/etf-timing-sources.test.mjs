// 影子运行备用数据源（东财前复权）解析：身份校验、字段顺序、丢弃坏行
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  EM_KLINE_HOSTS, alignBars, commonAsOf, eastmoneyUrl, emMarket, isComplete, parseEastmoney, shouldOverwrite, snapshotExitCode,
} from './research/etf-strategy-oos/sources.mjs'

test('交易所：5/6 开头上交所，其余深交所', () => {
  assert.equal(emMarket('510300'), 1)
  assert.equal(emMarket('588000'), 1)
  assert.equal(emMarket('159915'), 0)
  assert.equal(emMarket('161716'), 0)
})

test('URL 用前复权、日线、截到给定日期', () => {
  const u = eastmoneyUrl('159915', '2026-11-17')
  assert.match(u, /secid=0\.159915/)
  assert.match(u, /fqt=1/)
  assert.match(u, /klt=101/)
  assert.match(u, /end=20261117/)
})

test('解析日期、开、收、高、低，丢弃坏行', () => {
  const j = { rc: 0, data: { code: '510300', market: 1, klines: ['2026-11-16,4.1,4.2,4.3,4.0,1', 'bad', '2026-11-17,4.2,4.15,4.25,4.1,1'] } }
  assert.deepEqual(parseEastmoney(j, '510300'), [
    { date: '2026-11-16', open: 4.1, close: 4.2, high: 4.3, low: 4.0 },
    { date: '2026-11-17', open: 4.2, close: 4.15, high: 4.25, low: 4.1 },
  ])
})

test('代码或交易所不符、rc 非 0 时报错，不串号', () => {
  const ok = { rc: 0, data: { code: '510300', market: 1, klines: [] } }
  assert.throws(() => parseEastmoney({ ...ok, rc: 102 }, '510300'))
  assert.throws(() => parseEastmoney(ok, '510880'))
  assert.throws(() => parseEastmoney({ rc: 0, data: { ...ok.data, market: 0 } }, '510300'))
  assert.throws(() => parseEastmoney({ rc: 0, data: null }, '510300'))
})

// ---------------------------------------------------------------- 快照日期与完整性（2026-11-16 / 11-23 / 11-26 不完整快照的根因修复）
const day = (d, close = 1) => ({ date: d, open: close, close, high: close, low: close })
const series = (dates) => dates.map((d) => day(d))
const many = (last, n = 160) => {
  const out = []
  for (let i = n - 1; i >= 0; i--) out.push(day(new Date(Date.parse(`${last}T00:00:00Z`) - i * 86_400_000).toISOString().slice(0, 10)))
  return out
}

test('东财备用域名：主域名在前，URL 换域名其余不变', () => {
  assert.equal(EM_KLINE_HOSTS[0], 'https://push2his.eastmoney.com')
  assert.ok(EM_KLINE_HOSTS.length >= 3)
  const a = eastmoneyUrl('510300', '2026-11-27')
  const b = eastmoneyUrl('510300', '2026-11-27', EM_KLINE_HOSTS[1])
  assert.equal(a.replace(EM_KLINE_HOSTS[0], ''), b.replace(EM_KLINE_HOSTS[1], ''))
})

test('asOf 取三只基准最后日期中最早的一个（11-24 早场：510880 缺当天时整份记 11-23，不混用）', () => {
  assert.equal(commonAsOf([series(['2026-11-23', '2026-11-24']), series(['2026-11-23']), series(['2026-11-24'])]), '2026-11-23')
  assert.equal(commonAsOf([series(['2026-11-27']), series(['2026-11-27']), series(['2026-11-27'])]), '2026-11-27')
})

test('单只日线截到 asOf；最后一根不是 asOf 的算失败，不把别的日子的状态记成这一天', () => {
  const b = many('2026-11-24')
  const cut = alignBars(b, '2026-11-23')
  assert.equal(cut.at(-1).date, '2026-11-23')
  assert.ok(cut.every((x) => x.date <= '2026-11-23'))
  assert.throws(() => alignBars(many('2026-11-25'), '2026-11-26'), /日线只到 2026-11-25，缺 2026-11-26/)
  assert.throws(() => alignBars(many('2026-11-27', 100), null), /too few 100/)
  assert.equal(alignBars(b, null), b)
})

test('同一日期重跑：已完整的冻结不改；不完整的只被不少于它的结果覆盖', () => {
  const complete = { summary: { n: 76 }, missing: [] }
  const partial = { summary: { n: 51 }, missing: Array(25).fill({ code: 'x' }) }
  assert.equal(shouldOverwrite(null, partial), true)
  assert.equal(shouldOverwrite(complete, { ...complete }), false)
  assert.equal(shouldOverwrite(complete, partial), false)
  assert.equal(shouldOverwrite(partial, complete), true)
  assert.equal(shouldOverwrite(partial, { summary: { n: 42 }, missing: Array(34).fill({}) }), false)
  assert.equal(shouldOverwrite(partial, { summary: { n: 51 }, missing: Array(25).fill({}) }), true)
})

test('退出码：完整 0，不完整 3（工作流提交后据此失败）', () => {
  assert.equal(isComplete({ missing: [] }), true)
  assert.equal(isComplete({ missing: [{ code: '1' }] }), false)
  assert.equal(isComplete({}), false)
  assert.equal(snapshotExitCode({ missing: [] }), 0)
  assert.equal(snapshotExitCode({ missing: [{ code: '1' }] }), 3)
})

test('影子运行工作流：退出码 3 先提交、最后一步失败；有晚间兜底排程', () => {
  const yml = readFileSync(new URL('../.github/workflows/etf-timing-shadow.yml', import.meta.url), 'utf8')
  assert.match(yml, /cron: '30 12 \* \* 1-5'/)
  const steps = yml.split('\n      - name: ').slice(1).map((b) => ({ name: b.split('\n')[0], body: b }))
  const rec = steps.findIndex((x) => x.name === 'Record daily snapshot')
  const commit = steps.findIndex((x) => x.name === 'Commit if changed')
  const fail = steps.findIndex((x) => x.name === 'Fail if the snapshot is incomplete')
  assert.ok(rec >= 0 && rec < commit && commit < fail && fail === steps.length - 1)
  assert.match(steps[rec].body, /\[ "\$code" -ne 3 \]; then exit "\$code"/)
  assert.match(steps[fail].body, /if: steps\.snapshot\.outputs\.code == '3'/)
})
