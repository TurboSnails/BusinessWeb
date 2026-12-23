// L-140 前推记录（scripts/lib/erp-rsrs-forward.mjs）：信号公式、记账、月末 ERP 的时限规则、只追加检查、初始文件与工作流约定。全部离线。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import * as L from './lib/erp-rsrs-forward.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const read = (rel) => JSON.parse(readFileSync(`${ROOT}${rel}`, 'utf8'))
const WARMUP = read('scripts/research/erp-rsrs-forward/warmup.json')

// 2026-12-07 至 2027-01-05 的 A 股交易日（2027-01-01 休市）
const DAYS = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18',
  '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-04', '2027-01-05']

/** 合成行情：从预热最后一天的收盘起，每天按 drift 变动；最高 / 最低在收盘上下 0.6% */
function synth(drift = 0.01, upto = DAYS.length) {
  let c = WARMUP.bars.at(-1)[3], h = 6035.34
  const bars = new Map(), hs = new Map()
  for (const d of DAYS.slice(0, upto)) {
    c *= 1 + drift; h *= 1 + drift
    bars.set(d, { high: Math.round(c * 1.006 * 100) / 100, low: Math.round(c * 0.994 * 100) / 100, close: Math.round(c * 100) / 100 })
    hs.set(d, Math.round(h * 100) / 100)
  }
  return { bars, hs }
}
const l057Row = (m, D, { pe = 11, y10 = 1.5, writtenAt = `${D}T11:30:00Z`, ...rest } = {}) => [m, { decision_date: D, written_at: writtenAt, pe_lg: pe, y10, pe_source: `legulegu:${D}`, y10_source: `eastmoney:${D}`, ...rest }]
const at = (d, hhmm = '20:00') => Date.parse(`${d}T${hhmm}:00+08:00`)
/** 按时逐日运行（每天北京 20:00 跑一次），返回最后的结果与累计告警 */
function daily({ bars, hs, l057 = new Map(), through, previous = null }) {
  let rec = previous, last = null
  const alarms = []
  for (const d of DAYS.filter((x) => x <= through && (!previous || x > previous.days.at(-1)[0]))) {
    last = L.buildRecord({ previous: rec, warmup: WARMUP, bars, h00300: hs, l057, closedDay: d, nowMs: at(d) })
    alarms.push(...last.alarms)
    rec = last.record
  }
  return { ...last, record: rec, alarms }
}

test('OLS、标准分、滞回与 L-135 的写法一致', () => {
  const low = [1, 2, 3, 4, 5], high = [2.1, 3.9, 6.2, 7.8, 10.1]
  const o = L.olsHL(high, low, 4, 5)
  // 手算：β = Σ(dx·dy)/Σdx²
  const mx = 3, my = high.reduce((a, b) => a + b) / 5
  const cxy = low.reduce((s, x, i) => s + (x - mx) * (high[i] - my), 0), cxx = 10
  assert.ok(Math.abs(o.beta - cxy / cxx) < 1e-12)
  assert.ok(o.r2 > 0.99 && o.r2 <= 1)
  assert.equal(L.zLast([1, 2, 3], 4), null)
  assert.ok(Math.abs(L.zLast([1, 2, 3, 6], 4) - (6 - 3) / Math.sqrt(((1 - 3) ** 2 + 1 + 0 + 9) / 3)) < 1e-12)
  assert.deepEqual(L.hysteresis([null, 0.8, 0.2, -0.69, -0.71, 0.5, 0.71]), [0, 1, 1, 1, 0, 0, 1])
  const em = L.erpMonthly(Array.from({ length: 61 }, (_, i) => [`m${i}`, i === 60 ? 100 : i % 2]))
  assert.equal(em[58].z, null)
  assert.equal(em[60].cheap, 1)
})

test('判定：确认、不成立、暂未证伪、不确定与最后一次判定', () => {
  const g = (o) => L.gatesOf({ A: 0.05, M: -0.15, AH: 0.04, MH: -0.3, AK: 0.03, ...o })
  assert.equal(g({}).verdict, '前推确认')
  assert.equal(g({ A: 0.02 }).verdict, '前推不成立') // 年化落后持有 2 个百分点
  assert.equal(g({ M: -0.31 }).verdict, '前推不成立') // 回撤比持有深
  assert.equal(g({ MH: -0.15, M: -0.1 }).verdict, '暂未证伪') // 没遇到大跌
  assert.equal(g({ M: -0.25 }).verdict, '不确定') // 回撤只浅 5 个百分点
  assert.equal(L.finalVerdict(g({ M: -0.25 })), '前推部分成立')
  assert.equal(L.finalVerdict(g({ A: 0.02 })), '前推不成立')
})

test('预热快照：截止 2026-12-04，状态与 L-135 最新读数一致', () => {
  assert.equal(WARMUP.bars.length, 640)
  assert.equal(WARMUP.bars.at(-1)[0], L.WARMUP_END)
  assert.equal(WARMUP.erp.at(-1)[0], '2026-11')
  assert.equal(WARMUP.state.rsrs, 0)
  assert.equal(WARMUP.state.signal, 0)
  const py = read('docs/research/erp-rsrs-forward-2026-12-06/check-python.json')
  assert.ok(Math.abs(py.latest.rsrsScore - WARMUP.state.rsrsScore) < 1e-9)
  // 用预热快照（中证官网）重算 12-04 的 RSRS 值，与全历史（新浪）只差舍入
  const { score } = L.rsrsSeries(WARMUP.bars.map((b) => b[1]), WARMUP.bars.map((b) => b[2]))
  assert.ok(Math.abs(score.at(-1) - WARMUP.state.rsrsScore) < 0.01)
})

test('逐日记账：基点建仓、第 j 个收益日用 G_{j−2}、净值与汇总可复算', () => {
  const { bars, hs } = synth(0.004, 10)
  const out = daily({ bars, hs, through: '2026-12-18' })
  const { record } = out
  assert.equal(out.deferred, null)
  assert.deepEqual(out.alarms, [])
  assert.deepEqual(record.days.map((r) => r[0]), DAYS.slice(0, 10))
  // 一次补写多天：都晚于时限，标 late 并告警（信号不变）
  const bulk = L.buildRecord({ previous: null, warmup: WARMUP, bars, h00300: hs, l057: new Map(), closedDay: '2026-12-18', nowMs: at('2026-12-18') })
  assert.ok(L.col(bulk.record.days[0], 'flags').includes('late'))
  assert.deepEqual(bulk.record.days.map((r) => L.col(r, 'signal')), record.days.map((r) => L.col(r, 'signal')))
  assert.ok(bulk.alarms.length >= 8)
  assert.deepEqual(L.col(record.days[0], 'flags'), ['base'])
  assert.equal(record.days.length, 10)
  // 12 月的 V 来自预热快照的 2026-11（不便宜）
  assert.ok(record.days.every((r) => L.col(r, 'erpMonth') === '2026-11' && L.col(r, 'cheap') === 0))
  assert.ok(record.days.every((r) => L.col(r, 'signal') === Math.max(L.col(r, 'cheap'), L.col(r, 'rsrs'))))
  // 净值：第 1 个收益日用预热的 G（0），之后用 G_{j−2}
  const w = L.weightsFrom(record.days, WARMUP.state.signal)
  assert.equal(w[1], 0)
  assert.equal(w[3], L.col(record.days[1], 'signal'))
  const nav = L.navOf(record.days.map((r) => r[0]), record.days.map((r) => L.col(r, 'h00300')), w)
  assert.ok(Math.abs(nav.at(-1) - record.nav.E9.at(-1)) < 1e-8)
  assert.equal(record.summary.from, L.BASE)
  assert.equal(record.summary.tradingDays, 9)
  assert.equal(record.summary.strategies.E9.annual, null) // 不足 20 个收益日不算年化
  assert.ok(record.summary.strategies.HOLD.total > 0.03)
  assert.equal(record.decision, null)
  // 再跑一次：没有新行，冻结检查为空
  const again = L.buildRecord({ previous: record, warmup: WARMUP, bars, h00300: hs, l057: new Map(), closedDay: '2026-12-18', nowMs: at('2026-12-18', '23:30') })
  assert.deepEqual(again.added, [])
  assert.deepEqual(L.frozenViolations(record, again.record), [])
  assert.deepEqual(again.conflicts, [])
})

test('最高价涨得比最低价快（阻力弱）把 RSRS 推成持有，状态按滞回维持', () => {
  let lo = WARMUP.bars.at(-1)[2], h = 6035.34
  const bars = new Map(), hs = new Map()
  DAYS.slice(0, 18).forEach((d, t) => {
    lo *= 1.01; h *= 1.01
    const hi = lo * (1.01 + 0.004 * t)
    bars.set(d, { high: Math.round(hi * 100) / 100, low: Math.round(lo * 100) / 100, close: Math.round(hi * 0.998 * 100) / 100 })
    hs.set(d, Math.round(h * 100) / 100)
  })
  const { record } = daily({ bars, hs, through: '2026-12-30' })
  const states = record.days.map((r) => L.col(r, 'rsrs'))
  assert.ok(states.includes(1))
  assert.deepEqual(states, L.hysteresis(record.days.map((r) => L.col(r, 'score')), WARMUP.state.rsrs))
  assert.equal(record.state.positionAfter, L.col(record.days.at(-1), 'signal'))
  assert.equal(record.state.positionNext, L.col(record.days.at(-2), 'signal'))
})

test('月末 ERP：L-057 按时写入 → 算 z；未写入且未过时限 → 等；过时限 → V = 0 并告警', () => {
  const { bars, hs } = synth(0.001)
  const base = { warmup: WARMUP, bars, h00300: hs }
  // 12-31 晚上 L-057 还没写：等（12-31 不写，之前的行照写）
  const wait = daily({ bars, hs, through: '2026-12-31' })
  assert.equal(wait.record.days.at(-1)[0], '2026-12-30')
  assert.match(wait.deferred, /月末/)
  assert.deepEqual(wait.alarms, [])
  // L-057 按时写入、PE 很低（便宜）：z ≥ 1，从 12-31 起满仓
  const ok = daily({ bars, hs, previous: wait.record, l057: new Map([l057Row('2026-12', '2026-12-31', { pe: 9 })]), through: '2027-01-05' })
  assert.deepEqual(ok.alarms, [])
  const e = ok.record.erp.at(-1)
  assert.equal(e.month, '2026-12')
  assert.equal(e.status, 'ok')
  assert.ok(e.z > 1)
  assert.equal(e.cheap, 1)
  const row31 = ok.record.days.find((r) => r[0] === '2026-12-31')
  assert.equal(L.col(row31, 'erpMonth'), '2026-12')
  assert.equal(L.col(row31, 'signal'), 1)
  assert.equal(L.col(ok.record.days.at(-1), 'cheap'), 1)
  assert.deepEqual(L.frozenViolations(wait.record, ok.record), [])
  // z 的窗口：前 59 个月取预热快照（2022-01 至 2026-11）
  const prior = WARMUP.erp.slice(-59).map((r) => 100 / r[2] - r[4])
  assert.ok(Math.abs(L.zLast([...prior, 100 / 9 - 1.5], 60) - e.z) < 1e-9)
  // L-057 行写入晚于时限（2027-01-04 15:00 之后）：V = 0，标 erpMissing，告警
  const late = L.buildRecord({ ...base, previous: wait.record, l057: new Map([l057Row('2026-12', '2026-12-31', { pe: 9, writtenAt: '2027-01-04T08:00:00Z' })]), closedDay: '2027-01-05', nowMs: at('2027-01-05') })
  assert.equal(late.record.erp.at(-1).status, 'missing')
  assert.equal(late.record.erp.at(-1).cheap, 0)
  assert.ok(L.col(late.record.days.find((r) => r[0] === '2026-12-31'), 'flags').includes('erpMissing'))
  assert.ok(late.alarms.some((a) => a.includes('2026-12')))
  // 12-31 的行本身也晚于时限写入 → late
  assert.ok(L.col(late.record.days.find((r) => r[0] === '2026-12-31'), 'flags').includes('late'))
  // L-057 missing 行：同样 V = 0
  const miss = L.decideErp({ m: '2026-12', D: '2026-12-31', l057: new Map([['2026-12', { decision_date: '2026-12-31', written_at: '2026-12-31T12:00:00Z', missing: true }]]), warmup: WARMUP, nowMs: at('2027-01-05') })
  assert.equal(miss.status, 'missing')
})

test('只追加：改动已写入行、删除行或补录都会被发现；官网重取值不符只报告', () => {
  const { bars, hs } = synth(0.003, 5)
  const { record } = daily({ bars, hs, through: '2026-12-11' })
  const edited = structuredClone(record)
  edited.days[1][L.COLUMNS.indexOf('signal')] = 1 - edited.days[1][L.COLUMNS.indexOf('signal')]
  assert.deepEqual(L.frozenViolations(record, edited), ['行 2026-12-08'])
  const dropped = { ...structuredClone(record), days: record.days.slice(0, 3) }
  assert.ok(L.frozenViolations(record, dropped).includes('行 2026-12-10'))
  const header = { ...structuredClone(record), basePoint: '2026-12-08' }
  assert.deepEqual(L.frozenViolations(record, header), ['表头 basePoint'])
  const changed = new Map(bars)
  changed.set('2026-12-08', { ...bars.get('2026-12-08'), high: bars.get('2026-12-08').high + 1 })
  const out = L.buildRecord({ previous: record, warmup: WARMUP, bars: changed, h00300: hs, l057: new Map(), closedDay: '2026-12-11', nowMs: at('2026-12-11', '23:30') })
  assert.ok(out.conflicts.some((c) => c.startsWith('2026-12-08 high')))
  assert.deepEqual(L.frozenViolations(record, out.record), [])
})

test('收盘未齐：等下一次；过了时限仍没写入则告警', () => {
  const { bars, hs } = synth(0.003, 3)
  hs.delete('2026-12-09')
  const early = daily({ bars, hs, through: '2026-12-09' })
  assert.equal(early.record.days.length, 2)
  assert.match(early.deferred, /2026-12-09 收盘未齐/)
  assert.deepEqual(early.alarms, [])
  const overdue = L.buildRecord({ previous: early.record, warmup: WARMUP, bars, h00300: hs, l057: new Map(), closedDay: '2026-12-09', nowMs: at('2026-12-10', '16:00') })
  assert.ok(overdue.alarms.some((a) => a.includes('过了时限')))
})

test('判定时点：满 36 个月第一次判，「不确定」满 60 个月再判', () => {
  // 构造 2026-12-07 起每周一行、跨过两个判定日的记录（只测 derive 的取行与结论组合）
  const rows = []
  let h = 100
  for (let t = Date.parse('2026-12-07T00:00:00Z'), i = 0; t <= Date.parse('2031-12-12T00:00:00Z'); t += 7 * 864e5, i++) {
    const d = new Date(t).toISOString().slice(0, 10)
    h *= i % 50 < 25 ? 0.99 : 1.012
    const sig = i % 50 < 25 ? 0 : 1
    rows.push([d, 1, 1, 1, h, 1, 1, 0, sig, '2026-11', 0, 0, sig, i ? [] : ['base']])
  }
  const out = L.derive({ days: rows, warmupState: WARMUP.state })
  assert.ok(out.decision)
  assert.ok(['first', 'final'].includes(out.decision.kind))
  assert.ok(out.decision.date >= L.FIRST_DECISION)
  if (out.decision.kind === 'final') assert.ok(out.decision.date >= L.FINAL_DECISION && out.decision.first.date >= L.FIRST_DECISION)
  const short = L.derive({ days: rows.filter((r) => r[0] < L.FIRST_DECISION), warmupState: WARMUP.state })
  assert.equal(short.decision, null)
  assert.ok(short.current)
})

test('中证官网解析：丢掉查询起始日假行与周末行', () => {
  const body = { code: '200', data: [
    { tradeDate: '20261201', indexCode: '000300', high: 1, low: 1, close: 1 },
    { tradeDate: '20261202', indexCode: '000300', high: 4100, low: 4000, close: 4050 },
    { tradeDate: '20261205', indexCode: '000300', high: 4100, low: 4000, close: 4050 },
  ] }
  const m = L.parseCsindexBars(body, '000300', '2026-12-01')
  assert.deepEqual([...m.keys()], ['2026-12-02'])
  assert.deepEqual(m.get('2026-12-02'), { high: 4100, low: 4000, close: 4050 })
  assert.throws(() => L.parseCsindexBars({ code: '200', data: [{ tradeDate: '20261202', indexCode: 'H00300', close: 1 }] }, '000300', '2026-12-01'))
})

test('线上文件：元数据不变；还没读数时是初始空记录，有读数后从基点日起逐日递增、列数对齐', () => {
  const f = read('public/data/erp-rsrs-forward/l140.json')
  assert.equal(f.study, 'L-140')
  assert.equal(f.basePoint, L.BASE)
  assert.deepEqual(f.columns, L.COLUMNS)
  assert.deepEqual(f.warmupState, WARMUP.state)
  assert.equal(f.decision, null)
  if (f.days.length === 0) {
    // 生产脚本第一次运行前（2026-12-07 收盘前）的初始文件
    assert.deepEqual(f.erp, [])
    assert.equal(f.summary, null)
    assert.equal(f.state.fromWarmup, true)
    return
  }
  // 2026-12-08 起由工作流每日写入：第一行是基点日，日期严格递增，每行列数与 columns 一致
  assert.equal(f.days[0][0], L.BASE)
  for (let i = 0; i < f.days.length; i++) {
    assert.equal(f.days[i].length, f.columns.length)
    if (i > 0) assert.ok(f.days[i][0] > f.days[i - 1][0])
  }
  assert.equal(f.state.asOf, f.days.at(-1)[0])
  assert.equal(f.state.fromWarmup, false)
})

test('工作流：只在 main、并发组 market-data-publish、提交用 git-push-retry', () => {
  const y = readFileSync(`${ROOT}.github/workflows/erp-rsrs-forward.yml`, 'utf8')
  assert.match(y, /if: github\.ref == 'refs\/heads\/main'/)
  assert.match(y, /group: market-data-publish/)
  assert.match(y, /bash scripts\/git-push-retry\.sh/)
  assert.match(y, /node scripts\/erp-rsrs-forward-record\.mjs/)
  assert.match(y, /public\/data\/erp-rsrs-forward\/l140\.json/)
})

test('已覆盖日历里的 12-31 整行缺失，不跳到次年伪造上月 ERP；补到后继续', () => {
  const { bars, hs } = synth()
  const saved = bars.get('2026-12-31')
  bars.delete('2026-12-31')
  const options = { warmup: WARMUP, bars, h00300: hs, l057: new Map([l057Row('2026-12', '2026-12-31')]), closedDay: '2027-01-05', nowMs: at('2027-01-05') }
  const wait = L.buildRecord(options)
  assert.equal(wait.record.days.at(-1)[0], '2026-12-30')
  assert.match(wait.deferred, /2026-12-31/)
  bars.set('2026-12-31', saved)
  const done = L.buildRecord({ ...options, previous: wait.record })
  assert.equal(done.record.days.at(-1)[0], '2027-01-05')
  assert.deepEqual(L.frozenViolations(wait.record, done.record), [])
})
