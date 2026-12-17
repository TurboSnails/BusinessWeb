// node --test scripts/earnings-track.test.mjs
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  parseArgs,
  isValidCalendarDay,
  observationDay,
  periodsConflict,
  canCompareEps,
  canCompareRevenue,
  epsMatchByDisclosureDate,
  matchedRevenue,
  extractForecast,
  extractResult,
  mergeForecasts,
  buildTrack,
  parseTrack,
  readTrackFile,
  runEarningsTrack,
  writeTrackAtomic,
  listCalendarCommits,
} from './earnings-track.mjs'

const day = (today, items, extra = {}) => ({
  schemaVersion: 1,
  today,
  generatedAt: `${today}T12:00:00Z`,
  asOf: today,
  items,
  ...extra,
})

const item = (over = {}) => ({
  market: 'us',
  code: 'AAA',
  name: 'Alpha',
  date: '2026-12-10',
  period: 'FY2026Q4',
  periodEnd: null,
  consensus: null,
  result: null,
  carried: false,
  asOf: '2026-12-01',
  ...over,
})

test('parseArgs: --backfill / --out / --calendar', () => {
  assert.deepEqual(parseArgs(['--backfill', '--out', 'a.json', '--calendar', 'c.json']), {
    backfill: true, out: 'a.json', calendar: 'c.json',
  })
  assert.throws(() => parseArgs(['--nope']), /未知参数/)
})

test('真实日历日校验；today 须与 generatedAt 北京日一致，拒事后回填', () => {
  assert.equal(isValidCalendarDay('2026-12-17'), true)
  assert.equal(isValidCalendarDay('2026-02-30'), false)
  assert.equal(isValidCalendarDay('2026-13-01'), false)
  assert.equal(isValidCalendarDay('2026-12-17T00:00:00Z'), false)
  // 非法 today 忽略，回退 generatedAt 北京日
  assert.equal(observationDay({ today: '2026-02-30', generatedAt: '2026-11-15T01:00:00Z' }), '2026-11-15')
  // today 与 generatedAt 北京日不一致 → 拒（防事后回填）
  assert.equal(observationDay({ today: '2026-11-14', generatedAt: '2026-11-15T01:00:00Z' }), null)
  // 2026-12-16T23:44Z = 北京 12-17，与 today 一致
  assert.equal(observationDay({ today: '2026-12-17', generatedAt: '2026-12-16T23:44:40Z' }), '2026-12-17')
  // 仅有 generatedAt：用其北京日
  assert.equal(observationDay({ generatedAt: '2026-11-15T01:00:00Z' }), '2026-11-15')
  assert.equal(observationDay({}), null)
})

test('混财期：两侧 period 或 periodEnd 都有值且冲突才拒绝', () => {
  assert.equal(periodsConflict({ period: 'FY2026Q3' }, { period: 'FY2026Q4' }), true)
  assert.equal(periodsConflict({ period: 'FY2026Q3' }, { period: null }), false)
  assert.equal(periodsConflict({ periodEnd: '2026-09-30' }, { periodEnd: '2026-06-30' }), true)
  assert.equal(periodsConflict({ periodEnd: null }, { periodEnd: '2026-09-30' }), false)
})

test('币种与营收可比规则', () => {
  const f = { currency: 'USD', revenue: 1e9 }
  const r = { currency: 'USD', revenueActual: 1.1e9, revenuePeriodEnd: '2026-09-30' }
  assert.equal(canCompareEps(f, r), true)
  assert.equal(canCompareEps({ currency: null }, r), false)
  assert.equal(canCompareEps({ currency: 'USD' }, { currency: 'CNY' }), false)
  assert.equal(canCompareRevenue({ periodEnd: '2026-09-30' }, f, r), true)
  assert.equal(canCompareRevenue({ periodEnd: '2026-06-30' }, f, r), false)
  assert.equal(epsMatchByDisclosureDate({ period: null, periodEnd: null, result: { epsActual: 1.2 } }), true)
  assert.equal(epsMatchByDisclosureDate({ period: 'FY2026Q3', result: { epsActual: 1.2 } }), false)
})

test('拒绝 carried / 过期回填 / 未来观察 / 事后冒充事前 / epsEstimate·history', () => {
  const cal = day('2026-12-05', [])
  assert.equal(extractForecast(item({ carried: true, consensus: { eps: 1, asOf: '2026-12-01', source: 'yahoo' } }), cal).reject, 'carried')

  // 观测日 > 披露日 → 过期回填
  assert.equal(extractForecast(item({
    date: '2026-12-01',
    consensus: { eps: 1, asOf: '2026-11-20', currency: 'USD', source: 'yahoo' },
  }), day('2026-12-05', [])).reject, 'stale-backfill')

  // 观测日 == 披露日也拒：不能证明该快照曾在公告前存档
  assert.equal(extractForecast(item({
    date: '2026-12-10',
    consensus: { eps: 1, asOf: '2026-12-01', currency: 'USD', source: 'yahoo' },
  }), day('2026-12-10', [])).reject, 'stale-backfill')

  // asOf 晚于文件 today → 未来观察
  assert.equal(extractForecast(item({
    date: '2026-12-20',
    consensus: { eps: 1, asOf: '2026-12-06', currency: 'USD', source: 'yahoo' },
  }), day('2026-12-05', [])).reject, 'future-observation')

  // 已有实际仍带 consensus → 冒充事前
  assert.equal(extractForecast(item({
    date: '2026-12-10',
    consensus: { eps: 1, asOf: '2026-12-01', currency: 'USD', source: 'yahoo' },
    result: { epsActual: 1.1, asOf: '2026-12-10', currency: 'USD', source: 'yahoo' },
  }), day('2026-12-09', [])).reject, 'post-result')

  // asOf == 披露日且晚于观测日 → 未来观察（与「必须严格早于披露日」一并挡住）
  assert.equal(extractForecast(item({
    date: '2026-12-10',
    consensus: { eps: 1, asOf: '2026-12-10', currency: 'USD', source: 'yahoo' },
  }), day('2026-12-09', [])).reject, 'future-observation')

  // 结果不得早于披露日；不吃 epsEstimate
  const withEstimate = item({
    date: '2026-12-10',
    result: { epsActual: 1.2, epsEstimate: 1.0, asOf: '2026-12-09', currency: 'USD', source: 'yahoo' },
    history: [{ date: '2026-09-01', epsActual: 0.9, epsEstimate: 0.8 }],
  })
  assert.equal(extractResult(withEstimate, day('2026-12-11', [])).reject, 'before-disclosure')
  const ok = extractResult(item({
    date: '2026-12-10',
    result: { epsActual: 1.2, epsEstimate: 1.0, surprisePct: 20, asOf: '2026-12-11', currency: 'USD', source: 'yahoo', revenueActual: null, revenuePeriodEnd: null },
  }), day('2026-12-11', []))
  assert.equal(ok.result.epsActual, 1.2)
  assert.equal('epsEstimate' in ok.result, false)
})

test('合法事前预期与结果抽出；元原值保留', () => {
  const f = extractForecast(item({
    date: '2026-12-18',
    consensus: { eps: 0.2221, revenue: 6470053350, analysts: 23, revenueAnalysts: 19, currency: 'USD', asOf: '2026-12-17', source: 'yahoo' },
  }), day('2026-12-17', []))
  assert.deepEqual(f.forecast, {
    asOf: '2026-12-17', eps: 0.2221, revenue: 6470053350, currency: 'USD',
    source: 'yahoo', analysts: 23, revenueAnalysts: 19,
  })
})

test('预期按 asOf 去重；连续重复稀疏化但保留首尾真实日期', () => {
  const base = { eps: 1, revenue: null, currency: 'USD', source: 'yahoo', analysts: 3, revenueAnalysts: null }
  const merged = mergeForecasts(
    [{ ...base, asOf: '2026-11-01' }],
    [
      { ...base, asOf: '2026-11-01', eps: 9 },
      { ...base, asOf: '2026-11-02' },
      { ...base, asOf: '2026-11-03' },
      { ...base, asOf: '2026-11-04' },
      { ...base, asOf: '2026-11-05', eps: 1.1 },
    ],
  )
  assert.deepEqual(merged.map(f => [f.asOf, f.eps]), [
    ['2026-11-01', 1],
    ['2026-11-04', 1],
    ['2026-11-05', 1.1],
  ])
})

test('增量合并：滚出窗口不丢；结果首见保留；period 空可补', () => {
  const prev = {
    schemaVersion: 1,
    asOf: '2026-11-20',
    events: [{
      market: 'us', code: 'OLD', name: 'OldCo', date: '2026-11-05',
      period: null, periodEnd: null,
      forecasts: [{ asOf: '2026-11-01', eps: 2, revenue: null, currency: 'USD', source: 'yahoo', analysts: 1, revenueAnalysts: null }],
      result: { asOf: '2026-11-06', epsActual: 2.1, revenueActual: null, currency: 'USD', source: 'yahoo', revenuePeriodEnd: null },
    }],
  }
  const cal = day('2026-12-01', [
    item({
      code: 'OLD', name: 'OldCo Inc', date: '2026-11-05', period: 'FY2026Q3',
      result: { epsActual: 9.9, asOf: '2026-12-01', currency: 'USD', source: 'yahoo' },
    }),
    item({
      code: 'NEW', name: 'NewCo', date: '2026-12-20',
      consensus: { eps: 0.5, asOf: '2026-11-28', currency: 'USD', source: 'yahoo', analysts: 2, revenueAnalysts: null, revenue: null },
    }),
  ])
  const { track } = buildTrack({ calendars: [cal], previous: prev })
  assert.equal(track.events.length, 2)
  const old = track.events.find(e => e.code === 'OLD')
  assert.equal(old.result.epsActual, 2.1)
  assert.equal(old.period, 'FY2026Q3')
  assert.equal(old.name, 'OldCo Inc')
  assert.ok(track.events.some(e => e.code === 'NEW' && e.forecasts.length === 1))
})

test('carried / 无证据不建空事件、不改已有名称', () => {
  const prev = {
    schemaVersion: 1, asOf: '2026-11-01',
    events: [{
      market: 'us', code: 'KEEP', name: 'KeepName', date: '2026-12-20',
      period: 'FY2026Q4', periodEnd: null,
      forecasts: [{ asOf: '2026-11-01', eps: 1, revenue: null, currency: 'USD', source: 'yahoo', analysts: null, revenueAnalysts: null }],
      result: null,
    }],
  }
  const cal = day('2026-11-10', [
    item({ code: 'KEEP', name: 'Hijack', date: '2026-12-20', carried: true, consensus: { eps: 9, asOf: '2026-11-02', currency: 'USD', source: 'yahoo' } }),
    item({ code: 'EMPTY', name: 'Ghost', date: '2026-12-25', consensus: null, result: null }),
    item({ code: 'BADDAY', name: 'Bad', date: '2026-02-30', consensus: { eps: 1, asOf: '2026-11-01', currency: 'USD', source: 'yahoo' } }),
  ])
  const { track, stats } = buildTrack({ calendars: [cal], previous: prev })
  assert.equal(track.events.length, 1)
  assert.equal(track.events[0].name, 'KeepName')
  assert.equal(track.events[0].forecasts[0].eps, 1)
  assert.ok(stats.rejects.carried >= 1)
  assert.ok(stats.noEvidence >= 1)
  assert.ok(stats.skipped >= 1)
})

test('坏日历（非法 today）整份跳过，不污染产物', () => {
  const good = day('2026-11-10', [item({
    date: '2026-12-20',
    consensus: { eps: 1, asOf: '2026-11-05', currency: 'USD', source: 'yahoo', analysts: null, revenueAnalysts: null, revenue: null },
  })])
  const bad = {
    schemaVersion: 1,
    today: '2026-02-30',
    generatedAt: 'not-a-date',
    items: [item({
      code: 'POISON', date: '2026-12-20',
      consensus: { eps: 99, asOf: '2026-11-01', currency: 'USD', source: 'yahoo' },
    })],
  }
  const { track, stats } = buildTrack({ calendars: [good, bad] })
  assert.equal(stats.badCalendar, 1)
  assert.equal(track.events.length, 1)
  assert.equal(track.events[0].code, 'AAA')
  assert.equal(track.events[0].forecasts[0].eps, 1)
})

test('混财期冲突时拒绝配对，保留原事件', () => {
  const prev = {
    schemaVersion: 1, asOf: '2026-11-01',
    events: [{
      market: 'us', code: 'ZZ', name: 'Z', date: '2026-12-01',
      period: 'FY2026Q3', periodEnd: null,
      forecasts: [{ asOf: '2026-10-20', eps: 0.5, revenue: null, currency: 'USD', source: 'yahoo', analysts: null, revenueAnalysts: null }],
      result: null,
    }],
  }
  const cal = day('2026-11-20', [item({
    code: 'ZZ', date: '2026-12-01', period: 'FY2026Q4',
    consensus: { eps: 1, asOf: '2026-11-10', currency: 'USD', source: 'yahoo' },
  })])
  const { track, stats } = buildTrack({ calendars: [cal], previous: prev })
  assert.equal(stats.periodConflict, 1)
  assert.equal(track.events.length, 1)
  assert.equal(track.events[0].period, 'FY2026Q3')
  assert.equal(track.events[0].forecasts.length, 1)
  assert.equal(track.events[0].forecasts[0].eps, 0.5)
})

test('损坏产物不覆盖；写盘幂等', () => {
  const dir = mkdtempSync(join(tmpdir(), 'earnings-track-'))
  const out = join(dir, 'earnings-track.json')
  const calPath = join(dir, 'calendar.json')
  const cal = day('2026-12-01', [item({
    date: '2026-12-20',
    consensus: { eps: 1, asOf: '2026-11-20', currency: 'USD', source: 'yahoo', analysts: null, revenueAnalysts: null, revenue: null },
  })])
  writeFileSync(calPath, JSON.stringify(cal))

  const first = runEarningsTrack({ calendarPath: calPath, outPath: out, calendars: [cal] })
  assert.equal(first.written, true)
  assert.equal(parseTrack(JSON.parse(readFileSync(out, 'utf8'))).ok, true)

  const second = runEarningsTrack({ calendarPath: calPath, outPath: out, calendars: [cal] })
  assert.equal(second.written, false)

  writeFileSync(out, '{not-json')
  assert.throws(
    () => runEarningsTrack({ calendarPath: calPath, outPath: out, calendars: [cal] }),
    err => err.code === 'CORRUPT_OUT',
  )
  assert.equal(readFileSync(out, 'utf8'), '{not-json')

  assert.throws(
    () => writeTrackAtomic(out, { schemaVersion: 1, asOf: '2026-12-01', events: [] }),
    err => err.code === 'CORRUPT_OUT',
  )
  assert.equal(readTrackFile(out).ok, false)
})

test('营收须 periodEnd 对齐；NVDA 上季营收不锁死，后续 EPS 可入', () => {
  assert.deepEqual(
    matchedRevenue({ periodEnd: null }, { revenueActual: 96e9, revenuePeriodEnd: '2026-07-31' }),
    { revenueActual: null, revenuePeriodEnd: null },
  )
  assert.deepEqual(
    matchedRevenue({ periodEnd: '2026-09-30' }, { revenueActual: 1e9, revenuePeriodEnd: '2026-09-30' }),
    { revenueActual: 1e9, revenuePeriodEnd: '2026-09-30' },
  )

  // 11-17：仅有上季营收、无 EPS → 不入结果
  const nov17 = day('2026-11-17', [item({
    code: 'NVDA', name: '英伟达', date: '2026-11-17', period: 'FY2027Q3', periodEnd: null,
    consensus: null,
    result: {
      epsActual: null, revenueActual: 96221000000, revenuePeriodEnd: '2026-07-31',
      currency: 'USD', asOf: '2026-11-17', source: 'yahoo',
    },
  })])
  assert.equal(extractResult(nov17.items[0], nov17).reject, 'unmatched-revenue')

  // 11-19：EPS 到位；营收仍不对齐 → 只收 EPS
  const nov19 = day('2026-11-19', [item({
    code: 'NVDA', name: '英伟达', date: '2026-11-17', period: null, periodEnd: null,
    consensus: null,
    result: {
      epsActual: 2.68, revenueActual: 96221000000, revenuePeriodEnd: '2026-07-31',
      currency: 'USD', asOf: '2026-11-19', source: 'yahoo',
    },
  })])
  const { track } = buildTrack({ calendars: [nov17, nov19] })
  const nvda = track.events.find(e => e.code === 'NVDA')
  assert.ok(nvda)
  assert.equal(nvda.result.epsActual, 2.68)
  assert.equal(nvda.result.revenueActual, null)
  assert.equal(nvda.result.revenuePeriodEnd, null)
  assert.equal(nvda.periodEnd, null)
})

test('已有预测时空 periodEnd 不被结果回填；EPS 不把上季期末写成预测期末', () => {
  const prev = {
    schemaVersion: 1, asOf: '2026-11-01',
    events: [{
      market: 'us', code: 'REV', name: 'RevCo', date: '2026-12-01',
      period: 'FY2026Q3', periodEnd: null,
      forecasts: [{ asOf: '2026-10-20', eps: 1, revenue: 5e9, currency: 'USD', source: 'yahoo', analysts: null, revenueAnalysts: null }],
      result: null,
    }],
  }
  const cal = day('2026-12-02', [item({
    code: 'REV', date: '2026-12-01', period: 'FY2026Q3', periodEnd: '2026-09-30',
    consensus: null,
    result: {
      epsActual: 1.1, revenueActual: 5.2e9, revenuePeriodEnd: '2026-09-30',
      currency: 'USD', asOf: '2026-12-02', source: 'yahoo',
    },
  })])
  const { track } = buildTrack({ calendars: [cal], previous: prev })
  const ev = track.events[0]
  assert.equal(ev.periodEnd, null, '预测先到时空 periodEnd 不因结果回填')
  assert.equal(ev.result.epsActual, 1.1)
  assert.equal(ev.result.revenueActual, 5.2e9) // 结果自身仍保留对齐营收
  assert.equal(canCompareRevenue(ev, ev.forecasts[0], ev.result), false)

  // 预测先到（periodEnd 空）→ 结果带上季营收但不对齐 → EPS 入档、事件期末仍空
  const withFc = buildTrack({
    calendars: [
      day('2026-11-16', [item({
        code: 'NVDA', date: '2026-11-17', period: 'FY2027Q3', periodEnd: null,
        consensus: { eps: 2.47, asOf: '2026-11-14', currency: 'USD', source: 'yahoo', revenue: null, analysts: null, revenueAnalysts: null },
      })]),
      day('2026-11-19', [item({
        code: 'NVDA', date: '2026-11-17', period: null, periodEnd: null,
        consensus: null,
        result: {
          epsActual: 2.68, revenueActual: 96221000000, revenuePeriodEnd: '2026-07-31',
          currency: 'USD', asOf: '2026-11-19', source: 'yahoo',
        },
      })]),
    ],
  }).track.events.find(e => e.code === 'NVDA')
  assert.equal(withFc.periodEnd, null)
  assert.equal(withFc.result.epsActual, 2.68)
  assert.equal(withFc.result.revenueActual, null)
})

test('--backfill 全量历史重播（无默认 38 截断）并与当前合并', () => {
  const dir = mkdtempSync(join(tmpdir(), 'earnings-track-bf-'))
  const out = join(dir, 'track.json')
  const currentPath = join(dir, 'calendar.json')
  const v1 = day('2026-11-01', [item({
    code: 'BF', date: '2026-11-20', period: 'FY2026Q3',
    consensus: { eps: 1.0, asOf: '2026-10-28', currency: 'USD', source: 'yahoo', analysts: 1, revenueAnalysts: null, revenue: null },
  })])
  const v2 = day('2026-11-10', [item({
    code: 'BF', date: '2026-11-20', period: 'FY2026Q3',
    consensus: { eps: 1.0, asOf: '2026-11-05', currency: 'USD', source: 'yahoo', analysts: 1, revenueAnalysts: null, revenue: null },
  })])
  const current = day('2026-11-21', [item({
    code: 'BF', date: '2026-11-20', period: 'FY2026Q3',
    consensus: null,
    result: { epsActual: 1.05, asOf: '2026-11-21', currency: 'USD', source: 'yahoo', revenueActual: null, revenuePeriodEnd: null },
  })])
  writeFileSync(currentPath, JSON.stringify(current))

  const hashes = ['h1', 'h2', 'h3']
  const bodies = { h1: v1, h2: v2, h3: v2 }
  let seenLimit = 'unset'
  const { track, stats } = runEarningsTrack({
    backfill: true,
    outPath: out,
    calendarPath: currentPath,
    gitLog: ({ limit }) => {
      seenLimit = limit
      return hashes
    },
    gitShow: h => bodies[h],
  })
  assert.equal(seenLimit, null, '默认不传截断上限')
  assert.equal(stats.calendars, 4) // 3 历史 + 当前
  const ev = track.events.find(e => e.code === 'BF')
  assert.deepEqual(ev.forecasts.map(f => f.asOf), ['2026-10-28', '2026-11-05'])
  assert.equal(ev.result.epsActual, 1.05)
  assert.equal(ev.period, 'FY2026Q3')
  assert.ok(existsSync(out))

  // listCalendarCommits 注入时 limit 默认 null
  const listed = listCalendarCommits({ gitLog: ({ limit }) => { assert.equal(limit, null); return ['a'] } })
  assert.deepEqual(listed, ['a'])
})
