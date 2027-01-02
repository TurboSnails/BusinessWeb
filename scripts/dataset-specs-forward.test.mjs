// 前推 / 影子记录的统一外壳（scripts/lib/dataset-specs/forward.mjs）：
// 外壳只在顶层加字段，生产脚本按已提交的（带外壳）文件当 previous 跑一遍、再加外壳，冻结检查必须仍为空、冻结行逐字不变。
// 全部离线：只用仓库里已提交的文件与本地缓存，不联网。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { META_KEYS, isDatasetEnvelope, metaProblems, pickMeta } from './lib/dataset-envelope.mjs'
import { envelopeFor, specFor } from './lib/dataset-specs.mjs'
import { notStartedAsOf } from './lib/dataset-specs/forward.mjs'
import * as ahRadar from './lib/ah-radar-forward.mjs'
import * as cbond from './lib/cbond-forward.mjs'
import * as bsdl from './lib/cbond-bsdl-forward.mjs'
import * as erpRsrs from './lib/erp-rsrs-forward.mjs'
import * as turbMf from './lib/turbulence-mf-forward.mjs'
import * as l077k2 from './lib/l077k2-forward.mjs'
import * as defensive from './lib/defensive-tilt-shadow.mjs'
import * as gsr from './lib/gsr-silver-forward.mjs'
import * as late from './lib/late-cycle-shadow.mjs'
import * as limitdown from './lib/limitdown-forward.mjs'
import * as lv from './lib/lv-timing-forward.mjs'
import * as refill from './lib/refill-shadow.mjs'
import * as sector from './lib/sector-rotation-shadow.mjs'
import * as style from './lib/style-rotation-shadow.mjs'
import * as threeMarket from './lib/three-market-votes.mjs'
import * as volTarget from './lib/vol-target-shadow.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const read = rel => JSON.parse(readFileSync(join(ROOT, rel), 'utf8'))
const data = rel => read(`public/data/${rel}`)
const GEN = '2026-12-01T12:00:00.000Z'
const TODAY = '2026-12-01'
const payloadOf = env => Object.fromEntries(Object.entries(env).filter(([k]) => !META_KEYS.includes(k) || k === 'generatedAt' || k === 'asOf'))

/** 每份台账：期望的频率 / 日历 / 滞后，冻结数组，以及按已提交文件离线重跑一次生产逻辑 */
const LEDGERS = {
  'vol-target-shadow.json': {
    frequency: 'daily', calendar: 'us', lag: 3, frozen: ['rows'], lib: volTarget,
    rebuild: previous => volTarget.buildShadow({ previous, closes: read('data-raw/macro-posture-daily/spx-daily.json').rows, liveRows: [], today: TODAY, generatedAt: GEN }),
  },
  'defensive-tilt-shadow.json': {
    frequency: 'daily', calendar: 'us', lag: 3, frozen: ['rows'], lib: defensive,
    rebuild: previous => {
      const cache = read('data-raw/defensive-tilt-shadow/etf-daily.json')
      const prices = Object.fromEntries(defensive.SYMBOLS.map(s => [s, cache.symbols?.[s]?.rows ?? []]))
      const industry = new Map(read('data-raw/market-radar/industry-returns.json').map(([d, r]) => [d.slice(0, 7), r]))
      return defensive.buildShadow({ previous, prices, industry, today: TODAY, generatedAt: GEN })
    },
  },
  'sector-rotation-shadow.json': {
    frequency: 'daily', calendar: 'us', lag: 3, frozen: ['rows'], lib: sector,
    rebuild: previous => {
      const cache = read('data-raw/sector-rotation-shadow/etf-daily.json')
      return sector.buildShadow({ previous, prices: Object.fromEntries(sector.SYMBOLS.map(s => [s, cache.symbols?.[s]?.rows ?? []])), today: TODAY, generatedAt: GEN })
    },
  },
  'style-rotation-shadow.json': {
    frequency: 'monthly', calendar: 'days', lag: 45, frozen: ['rows'], lib: style,
    rebuild: previous => {
      const cache = read('data-raw/style-rotation-shadow/etf-daily.json')
      return style.buildShadow({ previous, prices: Object.fromEntries(style.SYMBOLS.map(s => [s, cache.symbols?.[s]?.rows ?? []])), today: TODAY, generatedAt: GEN })
    },
  },
  'late-cycle-shadow.json': {
    frequency: 'monthly', calendar: 'days', lag: 45, frozen: ['rows'], lib: late,
    rebuild: previous => late.buildShadow({
      previous, timeline: [], estimateTier: null, today: TODAY, generatedAt: GEN,
      series: { baa: new Map(), vix: new Map(), close: new Map(), avgPrice: new Map(), highs: new Map(), industry: new Map(), cape: new Map() },
    }),
  },
  'refill-shadow/l086.json': {
    frequency: 'monthly', calendar: 'days', lag: 45, frozen: ['readings', 'months'], lib: refill,
    rebuild: previous => refill.buildRecord({ previous, closes: { gspc: new Map(), spy: new Map(), dbmf: new Map(), kmlm: new Map(), bil: new Map() }, liveRows: [], generatedAt: GEN }),
  },
  'turbulence-mf-forward/l138.json': {
    frequency: 'monthly', calendar: 'days', lag: 45, frozen: ['readings', 'months'], lib: turbMf,
    rebuild: previous => turbMf.buildRecord({
      previous,
      closes: { spy: new Map(), dbmf: new Map(), kmlm: new Map(), bil: new Map(), ...Object.fromEntries(turbMf.SECTORS.map(s => [s, new Map()])) },
      liveRows: [], generatedAt: GEN,
    }),
  },
  'l077k2-forward/l141.json': {
    frequency: 'monthly', calendar: 'days', lag: 45, frozen: ['readings', 'months'], lib: l077k2,
    rebuild: previous => l077k2.buildRecord({
      previous,
      closes: { spy: new Map(), dbmf: new Map(), kmlm: new Map(), bil: new Map(), ...Object.fromEntries(l077k2.SECTORS.map(s => [s, new Map()])) },
      liveRows: [], generatedAt: GEN,
    }),
  },
  'erp-rsrs-forward/l140.json': {
    frequency: 'daily', calendar: 'cn', lag: 3, frozen: ['columns', 'days', 'erp'], lib: erpRsrs,
    // 与 buildRecord 末尾相同的组装（行情要联网取官网，这里只重算推导部分）
    rebuild: previous => {
      const warmup = read('scripts/research/erp-rsrs-forward/warmup.json')
      const days = structuredClone(previous.days)
      const erp = structuredClone(previous.erp)
      return { ...erpRsrs.emptyRecord(warmup, GEN), days, erp, ...erpRsrs.derive({ days, warmupState: warmup.state }) }
    },
  },
  'three-market-votes.json': {
    frequency: 'monthly', calendar: 'cn', lag: 45, frozen: ['rows', 'missing', 'returns'], lib: threeMarket,
    rebuild: previous => {
      const { blocked: _b, newlyMissing: _n, ...record } = threeMarket.buildRecord({
        previous,
        series: { A: { pe: new Map(), px: new Map(), rate: new Map() }, H: { pe: new Map(), px: new Map(), rate: new Map() }, tiers: new Map() },
        sources: { A: { pe: 't', px: 't', rate: 't' }, H: { pe: 't', px: 't', rate: 't' }, tier: 't' },
        today: TODAY, generatedAt: GEN, liveRows: [],
      })
      return record
    },
  },
  'ah-radar-forward/l125.json': {
    frequency: 'monthly', calendar: 'cn', lag: 45, frozen: ['rows', 'missing'], lib: ahRadar,
    // 与 scripts/ah-radar-forward-record.mjs 相同：沿用已提交的冻结副本指纹；面板输入不读（没有待冻结月份时脚本也不读）
    rebuild: previous => ahRadar.buildRecord({
      previous, today: TODAY, decidedAt: GEN, evaluationError: 'offline',
      rule: { version: previous.frozenEngine.version, hash: previous.frozenEngine.hash, states: [ahRadar.TOP_STATE, ahRadar.BOTTOM_STATE] },
      live: null, generatedAt: GEN,
    }).record,
  },
  'limitdown-forward/l087.json': {
    frequency: 'daily', calendar: 'cn', lag: 3, frozen: ['readings', 'closes', 'missing'], lib: limitdown,
    // 起点之前（最近已收盘 11-30）：没有快照、没有指数收盘
    rebuild: previous => limitdown.buildRecord({ previous, calendar: ['2026-11-27', '2026-11-30'], snapshot: null, closes: new Map(), closedDay: '2026-11-30', generatedAt: GEN }).record,
  },
  'cbond-forward/l093.json': {
    frequency: 'daily', calendar: 'cn', lag: 3, frozen: ['rankings', 'missedRankings', 'bonds', 'prices', 'index', 'ended', 'recoveries'], lib: cbond,
    // 与 scripts/cbond-forward-record.mjs 末尾相同：元数据按脚本重写，记录部分沿用，推导部分重算
    rebuild: previous => {
      const base = cbond.emptyRecord(GEN)
      for (const k of ['rankings', 'missedRankings', 'bonds', 'prices', 'index', 'ended', 'recoveries']) base[k] = structuredClone(previous[k])
      return { ...base, ...cbond.derive(base) }
    },
  },
  'cbond-bsdl-forward/l139.json': {
    frequency: 'daily', calendar: 'cn', lag: 3, frozen: ['rankings', 'missedRankings', 'bonds', 'prices', 'index', 'ended', 'recoveries'], lib: bsdl,
    // 与 scripts/cbond-bsdl-forward-record.mjs 末尾相同：元数据按脚本重写，记录部分沿用，推导部分重算（同期双低读数沿用）
    rebuild: previous => {
      const base = bsdl.emptyRecord(GEN)
      for (const k of ['rankings', 'missedRankings', 'bonds', 'prices', 'index', 'ended', 'recoveries']) base[k] = structuredClone(previous[k])
      return { ...base, ...bsdl.derive(base), versusL093: structuredClone(previous.versusL093 ?? null) }
    },
  },

  'gsr-silver-forward/l069.json': {
    frequency: 'daily', calendar: 'us', lag: 3, frozen: ['readings', 'trades'], lib: gsr,
    rebuild: previous => gsr.buildRecord({ previous, prices: { spy: new Map(), slv: new Map(), gold: new Map(), silver: new Map(), vix: new Map() }, generatedAt: GEN }),
  },
  'lv-timing-forward/l110.json': {
    frequency: 'daily', calendar: 'cn', lag: 3, frozen: ['columns', 'days', 'missing'], lib: lv,
    // 与 buildRecord 末尾相同的组装（行情回放要联网取官网收盘，这里只重算推导部分）
    rebuild: previous => {
      const days = structuredClone(previous.days)
      const missing = [...previous.missing]
      return { ...lv.emptyRecord(GEN), days, missing, ...lv.derive({ days, missing }) }
    },
  },
}

for (const [rel, cfg] of Object.entries(LEDGERS)) {
  test(`外壳 ${rel}：已提交文件带合规外壳，离线重跑后冻结检查为空、冻结内容逐字不变`, () => {
    const committed = data(rel)
    assert.ok(isDatasetEnvelope(committed), '已提交文件应带外壳')
    assert.ok(specFor(`public/data/${rel}`), '应已登记外壳规则')
    const meta = pickMeta(committed)
    assert.deepEqual(metaProblems(meta), [])
    assert.equal(meta.frequency, cfg.frequency)
    assert.equal(meta.calendar, cfg.calendar)
    assert.equal(meta.expectedLagDays, cfg.lag)
    assert.match(meta.asOf, /^\d{4}-\d{2}-\d{2}$/)
    // 生产脚本在「无待冻结月、远端取数失败」时按设计只告警：写 partial，并把远端来源的 fetchedAt 置 null。
    // 只接受这种自己标出的 partial（例：2026-12-07 起亿牛网整站不可达，三地分仓位台账一直是 partial）。
    if (meta.status !== 'complete') {
      assert.equal(meta.status, 'partial')
      const remote = (committed.source ?? []).filter(s => /^https?:/.test(s.url ?? ''))
      assert.ok(remote.length > 0 && remote.every(s => s.fetchedAt == null), 'partial 只能来自生产脚本的告警路径（远端来源 fetchedAt 全为 null）')
    }

    const next = cfg.rebuild(committed)
    assert.deepEqual(cfg.lib.frozenViolations(committed, next), [], '生产逻辑对带外壳的 previous 不报冻结违规')
    const wrapped = envelopeFor(`public/data/${rel}`, next)
    assert.deepEqual(cfg.lib.frozenViolations(committed, wrapped), [], '加外壳后冻结检查仍为空')
    // 已写入的冻结内容逐字保留（本次可能追加新行，旧行一个字节不变）
    for (const key of cfg.frozen) {
      const before = committed[key]
      if (Array.isArray(before)) before.forEach((row, i) => assert.equal(JSON.stringify(wrapped[key][i]), JSON.stringify(row), `冻结内容 ${key}[${i}] 逐字不变`))
      else for (const [k, v] of Object.entries(before ?? {})) assert.equal(JSON.stringify(wrapped[key][k]), JSON.stringify(v), `冻结内容 ${key}.${k} 逐字不变`)
    }
    // 外壳不改载荷：除外壳字段外，加外壳前后每个键逐字相同（规则文字、参数、读数、推导部分）
    for (const [key, value] of Object.entries(next)) {
      if (META_KEYS.includes(key)) continue
      assert.equal(JSON.stringify(wrapped[key]), JSON.stringify(value), `载荷 ${key} 不变`)
    }
    assert.equal(wrapped.generatedAt, next.generatedAt)
    // 再包一次（previous 已带外壳）结果稳定：外壳不会叠加或改动载荷
    const again = envelopeFor(`public/data/${rel}`, wrapped)
    assert.deepEqual(payloadOf(again), payloadOf(wrapped))
  })
}

test('外壳数据日：取面板同项检查用的观测日', () => {
  assert.equal(data('vol-target-shadow.json').asOf, data('vol-target-shadow.json').current.date)
  // 月初尚无本月估算时，仍按各 ETF 共同收盘日判断价格是否更新。
  for (const file of ['defensive-tilt-shadow.json', 'sector-rotation-shadow.json']) {
    const shadow = data(file)
    assert.ok(shadow.latestCommonClose)
    assert.equal(shadow.asOf, shadow.latestCommonClose)
    assert.equal(envelopeFor(file, { since: '2026-12', current: { period: null }, latestCommonClose: '2026-12-31', rows: [], generatedAt: '2027-01-01T01:00:00Z' }).asOf, '2026-12-31')
  }
  // 月度读数按「数据截至上月末」
  assert.equal(envelopeFor('style-rotation-shadow.json', { since: '2026-12', radar: { month: '2026-11' }, rows: [], generatedAt: GEN }).asOf, '2026-10-31')
  assert.equal(envelopeFor('late-cycle-shadow.json', { since: '2026-11', current: { month: '2026-12' }, rows: [{ month: '2026-11' }], generatedAt: GEN }).asOf, '2026-11-30')
  assert.equal(data('refill-shadow/l086.json').asOf, data('refill-shadow/l086.json').readings.at(-1).lastDay)
  assert.equal(envelopeFor('limitdown-forward/l087.json', { since: '2026-12-01', readings: [['2026-12-01', 0.001, 5, 5000, 0, 3], ['2026-12-02', 0.002, 10, 5000, 0, 9]], generatedAt: GEN }).asOf, '2026-12-02')
  assert.equal(envelopeFor('cbond-forward/l093.json', { since: '2026-11-30', rankings: [{ rankDate: '2026-11-30' }], prices: [['2026-12-01', {}]], generatedAt: GEN }).asOf, '2026-12-01')
  assert.equal(data('lv-timing-forward/l110.json').asOf, data('lv-timing-forward/l110.json').days.at(-1)[0])
})

test('不能把非法月份、无效起点换算成其他日期或用生成日代替异常读数', () => {
  for (const month of ['2026-00', '2026-13', '2026-99']) {
    assert.throws(() => envelopeFor('style-rotation-shadow.json', { radar: { month }, rows: [], generatedAt: GEN }), /月份无效/)
    assert.throws(() => envelopeFor('late-cycle-shadow.json', { rows: [{ month }], generatedAt: GEN }), /月份无效/)
  }
  assert.throws(() => notStartedAsOf({ since: '2026-02-29', generatedAt: GEN }), /起点无效/)
})

test('尚未开始的台账：数据日取起点前一天，不晚于生成日', () => {
  assert.equal(notStartedAsOf({ since: '2026-12-01', generatedAt: '2026-12-01T08:00:00Z' }), '2026-11-30')
  assert.equal(notStartedAsOf({ since: '2026-12-01', generatedAt: '2026-11-29T23:53:21Z' }), '2026-11-29')
  assert.equal(notStartedAsOf({ since: '2026-12', generatedAt: '2026-12-05T00:00:00Z' }), '2026-11-30')
  assert.equal(notStartedAsOf({ since: '2026-12' }), '2026-11-30')
  assert.equal(notStartedAsOf({ generatedAt: '2026-12-05T00:00:00Z' }), '2026-12-05')
  // 已开始的台账不走这条路
  assert.equal(envelopeFor('gsr-silver-forward/l069.json', { since: '2026-12-01', readings: [['2026-12-03', 20, 80, 0.5, 0, 1]], trades: [], generatedAt: GEN }).asOf, '2026-12-03')
})

test('前推月度小结：每月一份按冻结快照登记，索引按月判过期', () => {
  const month = data('forward-digest/2026-11.json')
  assert.equal(pickMeta(month).frequency, 'static')
  assert.equal(month.asOf, '2026-11-30')
  assert.ok(specFor('public/data/forward-digest/2027-01.json'), '以后的月份按模式登记')
  const index = data('forward-digest/index.json')
  assert.equal(pickMeta(index).frequency, 'monthly')
  assert.equal(index.expectedLagDays, 45)
  // 索引的 asOf 跟着最新一个月走（北京日期），每月新增小结后会前进，不写死日期
  assert.equal(index.asOf, data(`forward-digest/${index.latest}.json`).asOf)
  assert.equal(index.generatedAt, index.months[0].generatedAt)
})

test('转债前推：指数收盘来得比转债晚时，数据日写账算到的那天，不写转债收盘的那天', () => {
  for (const file of ['cbond-forward/l093.json', 'cbond-bsdl-forward/l139.json']) {
    const asOf = body => envelopeFor(file, { ...body, generatedAt: GEN }).asOf
    const prices = [['2026-12-24', {}], ['2026-12-25', {}]]
    assert.equal(asOf({ prices, daily: [['2026-12-23', 1, 1], ['2026-12-24', 1, 1]] }), '2026-12-24')
    assert.equal(asOf({ prices, daily: [], rankings: [] }), '2026-12-25')
  }
})

test('生产脚本有行情抓取失败时可以覆盖为 partial', () => {
  const env = envelopeFor('sector-rotation-shadow.json', { since: '2026-12', current: null, rows: [], generatedAt: GEN }, { status: 'partial' })
  assert.equal(env.status, 'partial')
})

// 前推 / 影子记录的工作流不装依赖（不跑 npm ci）：生产脚本 import 到的外壳与留档模块只能用 Node 内置模块和相对路径
test('外壳与留档模块的依赖只有 Node 内置模块（前推工作流不装 npm 依赖）', () => {
  const seen = new Set()
  const bare = []
  const walk = file => {
    if (seen.has(file)) return
    seen.add(file)
    const text = readFileSync(file, 'utf8')
    for (const m of text.matchAll(/^\s*(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]/gm)) {
      const spec = m[1]
      if (spec.startsWith('node:')) continue
      if (spec.startsWith('.')) walk(resolve(dirname(file), spec))
      else bare.push(`${file.replace(ROOT, '')} → ${spec}`)
    }
  }
  for (const f of ['scripts/lib/dataset-specs.mjs', 'scripts/lib/raw-archive.mjs']) walk(join(ROOT, f))
  assert.deepEqual(bare, [])
})
