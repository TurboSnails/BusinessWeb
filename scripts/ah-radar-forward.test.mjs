// L-125 A 股 / 港股雷达前推记录：纯函数与冻结副本的离线测试（不联网、不读真实行情的未来收益）。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { META_KEYS } from './lib/dataset-envelope.mjs'
import { envelopeFor } from './lib/dataset-specs.mjs'
import {
  BOTTOM_STATE, FROZEN_FILES, LATE_DAYS, MARKETS, SINCE, TOP_STATE, buildRecord, buildUnits, engineHash, frozenViolations, judgeMarket, judgeMonth,
  maxDrawdown, outcomeFrom, permutationP, readEngineTexts, readiness, statistic,
} from './lib/ah-radar-forward.mjs'

const ROOT = new URL('..', import.meta.url)
const committed = JSON.parse(readFileSync(new URL('public/data/ah-radar-forward/l125.json', ROOT), 'utf8'))
const FROZEN_DIR = new URL('scripts/lib/ah-radar-frozen/', ROOT)
const RULE = { version: 'frozen-v', hash: 'h-frozen', states: ['趋势防守', '等待证据', '信号分歧', TOP_STATE, BOTTOM_STATE, '震荡观察'] }
const LIVE_SAME = { version: 'frozen-v', hash: 'h-frozen' }
const GEN = '2027-01-02T06:00:00.000Z'

/** 合成的面板结果（形如 evaluate() 的 rows + summary） */
function evaluation({ technical = 'neutral', weekly = '2026-12-31', monthly = '2026-12-31', state = '震荡观察', risk = 0, positive = 0, bottom = 0, valid = 6 } = {}) {
  const ids = ['valuation', 'funding', 'breadth', 'macro', 'overseas']
  const rows = ids.map(id => ({ id, name: id, signal: 'neutral', detail: '', available: true, date: '2026-12-30' }))
  rows.splice(4, 0, { id: 'technical', name: '周 / 月技术', signal: technical, detail: '', available: true, date: `${weekly} / ${monthly}`, values: { rsi: 55 } })
  return { rows, summary: { state, note: '', valid, bottom, positive, risk } }
}
const allReady = (over = {}) => Object.fromEntries(MARKETS.map(m => [m, evaluation(over[m] ?? {})]))
const emptyPrev = () => ({ ...committed, rows: [], missing: [] })

test('已发布台账：冻结月份与市场唯一，数据日与最后一个有效月末一致', () => {
  assert.equal(committed.ledger, 'L-125')
  assert.equal(committed.since, SINCE)
  const seen = new Set()
  for (const { month, market } of [...committed.rows, ...committed.missing]) {
    assert.match(month, /^\d{4}-(0[1-9]|1[0-2])$/)
    assert.ok(month >= SINCE && MARKETS.includes(market))
    const key = month + '/' + market
    assert.ok(!seen.has(key), key)
    seen.add(key)
  }
  assert.equal(committed.frequency, 'monthly')
  assert.equal(committed.calendar, 'cn')
  const latest = committed.rows.map(row => row.month).sort().at(-1)
  const end = latest && new Date(Date.UTC(Number(latest.slice(0, 4)), Number(latest.slice(5)), 0))
  assert.equal(committed.asOf, end ? end.toISOString().slice(0, 10) : '2026-11-30')
  assert.equal(committed.judgment.nominalFirstJudge, '2032-07')
  assert.equal(committed.judgment.latestJudge, '2035-07')
  assert.equal(committed.frozenEngine.hash, engineHash(readEngineTexts(FROZEN_DIR)))
})

test('首个月末之前：什么都不冻结、不记 missing，不重写初始台账', () => {
  const initial = envelopeFor('ah-radar-forward/l125.json', emptyPrev())
  assert.equal(initial.asOf, '2026-11-30')
  const { record, frozenNow, newlyMissing, blocked } = buildRecord({
    previous: initial, today: '2026-12-20', decidedAt: '2026-12-20T00:00:00Z', evaluations: allReady(), rule: { ...RULE, hash: committed.frozenEngine.hash, version: committed.frozenEngine.version }, live: null, generatedAt: GEN,
  })
  assert.equal(frozenNow.length + newlyMissing.length + blocked.length, 0)
  assert.deepEqual(frozenViolations(initial, record), [])
  const strip = b => JSON.stringify(Object.fromEntries(Object.entries(b).filter(([k]) => !META_KEYS.includes(k))))
  assert.equal(strip(record), strip(initial))
})

test('月末数据齐：三个市场各冻结一行，状态 / 票 / 事件 / 规则指纹照抄', () => {
  const evals = allReady({ csi300: { state: TOP_STATE, risk: 3 }, hsi: { state: BOTTOM_STATE, bottom: 3, technical: 'bottom' } })
  const { record, frozenNow, blocked } = buildRecord({ previous: emptyPrev(), today: '2027-01-02', decidedAt: GEN, evaluations: evals, rule: RULE, live: LIVE_SAME, inputs: { 'market-cycle.json': 'x' }, generatedAt: GEN })
  assert.equal(blocked.length, 0)
  assert.deepEqual(frozenNow.map(r => `${r.month}/${r.market}`), ['2026-12/csi300', '2026-12/hsi', '2026-12/hstech'])
  const a = record.rows[0]
  assert.equal(a.state, TOP_STATE)
  assert.equal(a.events.topRisk, true)
  assert.equal(record.rows[1].events.bottom, true)
  assert.equal(record.rows[1].technical, 'bottom')
  assert.equal(a.valid, 6)
  assert.equal(a.votes.length, 6)
  assert.deepEqual(a.votes.find(v => v.id === 'technical'), { id: 'technical', signal: 'neutral', date: '2026-12-31 / 2026-12-31', values: { rsi: 55 } })
  assert.deepEqual(a.rule, { version: 'frozen-v', hash: 'h-frozen' })
  assert.equal(a.asOf, '2027-01-02')
  // 冻结在周六下午：窗口起点是下一个交易日（2027-01-04 周一），晚于读数里任何观测日
  assert.equal(a.outcomeFrom, '2027-01-04')
  assert.deepEqual(frozenViolations(emptyPrev(), record), [])
})

test('窗口起点：冻结时刻之后第一个收盘；不早于读数观测日的下一交易日', () => {
  assert.equal(outcomeFrom('2026-12-31T05:00:00Z', 'cn'), '2026-12-31') // 北京 13:00，当天尚未收盘
  assert.equal(outcomeFrom('2026-12-31T11:00:00Z', 'cn'), '2027-01-04') // 北京 19:00 已落地；元旦休市
  assert.equal(outcomeFrom('2026-12-31T05:00:00Z', 'cn', '2026-12-31'), '2027-01-04')
  assert.equal(outcomeFrom('2027-01-02T06:00:00Z', 'hk'), '2027-01-04')
  assert.equal(outcomeFrom('2027-01-04T07:30:00Z', 'cn'), '2027-01-05')
  assert.equal(outcomeFrom('2026-12-31T05:00:00Z', 'hk'), '2027-01-04')
  assert.equal(outcomeFrom('2027-01-04T09:00:00Z', 'hk'), '2027-01-05')
})

test('未就绪：周线未收完 / 月线不是该月 / 技术缺失 → 截止日前等待，不冻结', () => {
  assert.equal(readiness('2026-12', 'csi300', evaluation({ weekly: '2026-12-25' })).ready, false)
  assert.equal(readiness('2026-12', 'csi300', evaluation({ monthly: '2026-11-30' })).ready, false)
  const noTech = evaluation()
  noTech.rows = noTech.rows.map(r => (r.id === 'technical' ? { ...r, available: false, signal: 'missing' } : r))
  assert.match(readiness('2026-12', 'hsi', noTech).reasons[0], /技术维度缺失/)
  // 港股 2026-12-31 半日市仍是交易日
  assert.equal(readiness('2026-12', 'hsi', evaluation()).ready, true)
  const { record, blocked, newlyMissing } = buildRecord({ previous: emptyPrev(), today: '2027-01-01', decidedAt: '2027-01-01T03:00:00Z', evaluations: allReady({ csi300: { weekly: '2026-12-25' } }), rule: RULE, live: LIVE_SAME, generatedAt: GEN })
  assert.deepEqual(blocked.map(b => b.market), ['csi300'])
  assert.equal(newlyMissing.length, 0)
  assert.deepEqual(record.rows.map(r => r.market), ['hsi', 'hstech'], '各市场分别冻结')
})

test(`过截止日（月末后 ${LATE_DAYS} 天）仍未就绪 → missing；之后即使就绪也不补记`, () => {
  const late = buildRecord({ previous: emptyPrev(), today: '2027-01-11', decidedAt: '2027-01-11T00:00:00Z', evaluations: allReady({ csi300: { weekly: '2026-12-25' } }), rule: RULE, live: LIVE_SAME, generatedAt: GEN })
  assert.deepEqual(late.newlyMissing.map(m => m.market), ['csi300', 'hsi', 'hstech'], '截止日后一律 missing，即使此刻读数齐了也不冻结')
  assert.match(late.record.missing[0].reasons[0], /10 天内未冻结/)
  assert.equal(late.record.rows.length, 0)
  // 截止日当天（第 10 天）仍可冻结
  const onTime = buildRecord({ previous: emptyPrev(), today: '2027-01-10', decidedAt: '2027-01-10T00:00:00Z', evaluations: allReady(), rule: RULE, live: LIVE_SAME, generatedAt: GEN })
  assert.equal(onTime.record.rows.length, 3)
  // missing 之后不补记
  const again = buildRecord({ previous: late.record, today: '2027-01-12', decidedAt: '2027-01-12T00:00:00Z', evaluations: allReady(), rule: RULE, live: LIVE_SAME, generatedAt: GEN })
  assert.equal(again.record.rows.length, 0)
  assert.equal(again.newlyMissing.length, 0)
  assert.deepEqual(frozenViolations(late.record, again.record), [])
})

test('面板输入读不了 → 等待（原因写明）；规则副本缺少事件状态 → 不冻结', () => {
  const err = buildRecord({ previous: emptyPrev(), today: '2027-01-02', decidedAt: GEN, evaluationError: 'Invalid price snapshot', rule: RULE, live: LIVE_SAME, generatedAt: GEN })
  assert.equal(err.record.rows.length, 0)
  assert.match(err.blocked[0].reasons[0], /面板输入不可用/)
  const noTop = buildRecord({ previous: emptyPrev(), today: '2027-01-02', decidedAt: GEN, evaluations: allReady(), rule: { ...RULE, states: ['震荡观察'] }, live: LIVE_SAME, generatedAt: GEN })
  assert.equal(noTop.record.rows.length, 0)
  assert.match(noTop.blocked[0].reasons.join(''), /没有「顶部风险候选」/)
})

test('规则版本：首个冻结行之前冻结副本须与现行面板一致；之后面板改了照常用冻结副本，只旁注现行版本', () => {
  const mismatch = buildRecord({ previous: emptyPrev(), today: '2027-01-02', decidedAt: GEN, evaluations: allReady(), rule: RULE, live: { version: 'live-v2', hash: 'h-live' }, generatedAt: GEN })
  assert.equal(mismatch.record.rows.length, 0)
  assert.match(mismatch.blocked[0].reasons[0], /--sync-frozen-engine/)
  const first = buildRecord({ previous: emptyPrev(), today: '2027-01-02', decidedAt: GEN, evaluations: allReady(), rule: RULE, live: LIVE_SAME, generatedAt: GEN }).record
  const later = buildRecord({ previous: first, today: '2027-02-03', decidedAt: '2027-02-03T00:00:00Z', evaluations: allReady({ csi300: { weekly: '2027-01-29', monthly: '2027-01-29' }, hsi: { weekly: '2027-01-29', monthly: '2027-01-29' }, hstech: { weekly: '2027-01-29', monthly: '2027-01-29' } }), rule: RULE, live: { version: 'live-v2', hash: 'h-live' }, generatedAt: GEN })
  assert.equal(later.record.rows.length, 6)
  const jan = later.record.rows.find(r => r.month === '2027-01' && r.market === 'csi300')
  assert.deepEqual(jan.rule, { version: 'frozen-v', hash: 'h-frozen' })
  assert.deepEqual(jan.live, { version: 'live-v2', hash: 'h-live' })
  assert.deepEqual(frozenViolations(first, later.record), [])
})

test('冻结保护：改写 / 删除冻结行或 missing、首行之后换冻结副本 → 违规', () => {
  const base = buildRecord({ previous: emptyPrev(), today: '2027-01-02', decidedAt: GEN, evaluations: allReady(), rule: RULE, live: LIVE_SAME, generatedAt: GEN }).record
  const withMissing = { ...base, missing: [{ month: '2027-01', market: 'hsi', reasons: ['x'], markedAt: '2027-02-11' }] }
  const edited = structuredClone(withMissing)
  edited.rows[0].state = TOP_STATE
  assert.deepEqual(frozenViolations(withMissing, edited), ['2026-12/csi300'])
  assert.deepEqual(frozenViolations(withMissing, { ...withMissing, rows: withMissing.rows.slice(1) }), ['2026-12/csi300'])
  assert.deepEqual(frozenViolations(withMissing, { ...withMissing, missing: [] }), ['missing 2027-01/hsi'])
  assert.deepEqual(frozenViolations(withMissing, { ...withMissing, frozenEngine: { ...withMissing.frozenEngine, hash: 'other' } }), ['冻结副本指纹'])
  // 加外壳不影响冻结检查
  assert.deepEqual(frozenViolations(withMissing, envelopeFor('ah-radar-forward/l125.json', withMissing)), [])
})

test('冻结副本：Node 能直接载入，状态规则含两个事件状态，用合成价格算出技术维度并可冻结', async () => {
  const texts = readEngineTexts(FROZEN_DIR)
  assert.deepEqual(Object.keys(texts), FROZEN_FILES)
  const engine = await import(new URL('engine.ts', FROZEN_DIR))
  const automation = await import(new URL('automation.ts', FROZEN_DIR))
  const states = engine.STATE_RULES.map(s => s.state)
  assert.ok(states.includes(TOP_STATE) && states.includes(BOTTOM_STATE))
  // 合成价格（只为测格式，与任何真实行情无关）：月线 2019-01～2026-12，周线 2025-06～2026-12-31
  const month = []
  for (let y = 2019; y <= 2026; y += 1) {
    for (let m = 1; m <= 12; m += 1) {
      const d = new Date(Date.UTC(y, m, 0))
      while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() - 1)
      month.push({ date: d.toISOString().slice(0, 10), close: 3000 + 10 * month.length, volume: 1e9 })
    }
  }
  const week = []
  for (let d = new Date(Date.UTC(2025, 5, 6)); d <= new Date(Date.UTC(2026, 11, 25)); d.setUTCDate(d.getUTCDate() + 7)) week.push({ date: d.toISOString().slice(0, 10), close: 4000 + week.length, volume: 1e8 })
  week.push({ date: '2026-12-31', close: 4100, volume: 1e8 })
  const price = { week, month, source: 'https://example.com/synthetic', fetchedAt: '2027-01-02T00:00:00Z' }
  const asOf = '2027-01-02'
  const base = engine.evaluate('csi300', price, {}, null, null, asOf)
  const auto = automation.automaticRows('csi300', null, null, asOf, base.newHigh)
  const result = engine.evaluate('csi300', price, {}, null, null, asOf, auto)
  const tech = result.rows.find(r => r.id === 'technical')
  assert.equal(tech.available, true)
  assert.equal(tech.date, '2026-12-31 / 2026-12-31')
  assert.equal(readiness('2026-12', 'csi300', result).ready, true)
  // 其余维度没有输入 → 缺失、不计票；有效维数不足 4 → 等待证据（技术未报风险时）
  assert.equal(result.summary.valid, 1)
  const { record } = buildRecord({
    previous: emptyPrev(), today: asOf, decidedAt: GEN, evaluations: { csi300: result, hsi: result, hstech: result },
    rule: { version: engine.RULE_VERSION, hash: engineHash(texts), states }, live: { version: engine.RULE_VERSION, hash: engineHash(texts) }, generatedAt: GEN,
  })
  assert.equal(record.rows[0].valid, 1)
  assert.equal(record.rows[0].votes.filter(v => v.signal === 'missing').length, 5)
})

// ---------------------------------------------------------------- 判定代码（合成数字，不涉及真实收益）

test('最大回撤：起点收盘也是峰值候选', () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, `${a} ≈ ${b}`)
  near(maxDrawdown([100, 110, 99, 120, 108]), 0.1)
  near(maxDrawdown([100, 90, 95]), 0.1)
  assert.equal(maxDrawdown([100, 101, 102]), 0)
})

test('事件段与对照块：6 个月内再触发并段；对照窗口不与事件段重叠，块首相距 ≥ 6 个月', () => {
  const mk = (month, trigger, eligible = true, technical = 'neutral', valid = 5) => ({ month, trigger, eligible, stratum: { technical, valid }, mdd: 0.1 })
  const months = [
    mk('2027-01', false), mk('2027-02', false), mk('2027-03', true), mk('2027-04', true), mk('2027-08', true), // 08 距 03 共 5 个月 → 并段
    mk('2027-09', true), // 距 03 共 6 个月 → 新段
    mk('2028-03', false), mk('2028-04', false, false), mk('2028-05', false), mk('2028-11', false), mk('2028-12', false),
  ]
  const { episodes, controls } = buildUnits(months)
  assert.deepEqual(episodes.map(e => e.month), ['2027-03', '2027-09'])
  // 2027-01 / 02 与 2027-03 段窗口重叠（相距 < 6）→ 不作对照；2028-03 距 2027-09 共 6 个月 → 可以
  assert.deepEqual(controls.map(c => c.month), ['2028-03', '2028-11'])
})

test('统计量：先按技术票 + 有效维数匹配，没有退到技术票，再退到全部', () => {
  const u = (kind, technical, valid, mdd) => ({ kind, stratum: { technical, valid }, mdd })
  const units = [u('episode', 'neutral', 5, 0.2), u('episode', 'positive', 6, 0.15), u('control', 'neutral', 5, 0.1), u('control', 'neutral', 4, 0.3), u('control', 'bottom', 6, 0.05)]
  const lab = units.map(x => x.kind === 'episode')
  // 第一段匹配 (neutral,5) → 0.2 − 0.1；第二段无 positive → 全部 (0.1+0.3+0.05)/3 = 0.15 → 0
  assert.ok(Math.abs(statistic(units, lab) - 0.05) < 1e-12)
  const p = permutationP(units, lab, statistic(units, lab), { permutations: 999, seed: 1 })
  assert.ok(p > 0 && p <= 1)
  assert.equal(p, permutationP(units, lab, statistic(units, lab), { permutations: 999, seed: 1 }), '固定种子可复现')
})

test('判定：段数或对照不足 → 证据不足；差值大且显著 → 通过；反向够大 → 不通过', () => {
  const row = (month, state, technical = 'neutral', valid = 5) => ({ month, state, technical, valid })
  const months = []
  let m = '2026-12'
  const next = x => { const [y, mo] = x.split('-').map(Number); const i = y * 12 + mo; return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}` }
  for (let i = 0; i < 96; i += 1) { months.push(m); m = next(m) }
  // 每 12 个月第 1 个月触发（8 段），其余月份为对照；合成回撤：触发月 0.25，其他 0.10
  const rows = months.map((mo, i) => row(mo, i % 12 === 0 ? TOP_STATE : '震荡观察'))
  const strong = rows.map(r => judgeMonth(r, r.state === TOP_STATE ? 0.25 : 0.1))
  const pass = judgeMarket(strong, { permutations: 999 })
  assert.equal(pass.verdict, '通过')
  assert.equal(pass.episodes, 8)
  const reverse = judgeMarket(rows.map(r => judgeMonth(r, r.state === TOP_STATE ? 0.02 : 0.1)), { permutations: 999 })
  assert.equal(reverse.verdict, '不通过')
  const few = judgeMarket(rows.slice(0, 20).map(r => judgeMonth(r, 0.1)), { permutations: 999 })
  assert.equal(few.verdict, '证据不足')
  // 趋势防守 / 等待证据月份不作对照
  assert.equal(judgeMonth(row('2027-01', '趋势防守', 'risk', 6), 0.1).eligible, false)
  assert.equal(judgeMonth(row('2027-01', '等待证据', 'neutral', 3), 0.1).eligible, false)
})

test('L-125 不用同周或同月的半截行情冒充 12-31 收盘', () => {
  for (const market of MARKETS) {
    for (const over of [{ weekly: '2026-12-30' }, { monthly: '2026-12-30' }]) {
      assert.equal(readiness('2026-12', market, evaluation(over)).ready, false)
    }
    assert.equal(readiness('2026-12', market, evaluation()).ready, true)
  }
})
