import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import {
  isTradingDay, latestReadySession, tradingDaysBetween, recentTradingDays,
  HOLIDAY_COVERAGE_THROUGH, holidayCoverageGapFor, holidayCoverageGaps,
} from './lib/trading-calendar.mjs'
import { WORKFLOW_OUTPUTS } from './lib/workflow-outputs.mjs'
import {
  ALLOWLIST, applyAllowlist, checkHolidayCoverage, checkRadarScoredStale, checkTabOutputs, checkWorkflows, dispatchDelays, expectedReportPeriod, firesBetween, judgeCollection, judgeDate,
  judgeWorkflow, listScheduledWorkflows, macroRunWarnings, parseCron, radarScoredOverdueDetail, renderMarkdown, runFreshnessCheck, scheduleDelays, US_SCAN_FILES,
} from './data-freshness-check.mjs'
import { checkEnvelopes, checkRelease, judgeDeployLag, judgePages } from './data-freshness-check.mjs'
import { isDatasetEnvelope } from './lib/dataset-envelope.mjs'
import { envelopeFor, specFor } from './lib/dataset-specs.mjs'

globalThis.fetch = async () => { throw new Error('Network forbidden in offline tests') }
const noGh = () => { const e = new Error('gh: To use GitHub CLI in a GitHub Actions workflow, set the GH_TOKEN environment variable'); throw e }

// 周六 07:30 北京时间：三市场最近已落地交易日都是周五 2026-11-13
const NOW = new Date('2026-11-14T23:30:00Z')

// ---------------------------------------------------------------- fixture repo

const US_KEYS = ['gdp', 'unrate', 'sahm', 'claims', 'corePce', 'realRate', 'curve', 'hy', 'nfci', 'vix', 'dd', 'kre', 'marginGdp', 'cashDebt', 'putCall', 'hfEquityLs', 'equityShare', 'buffett', 'debtService', 'ccDelinq', 'tenYear', 'saving', 'dxy', 'gold', 'silver', 'wti']
const CN_KEYS = ['gdp', 'pmi', 'nmpmi', 'cpi', 'ppi', 'ip', 'm1m2', 'lpr', 'marginGdp', 'marginMcap']
const HK_KEYS = ['hsiDd', 'hsi12m', 'hkd', 'fed', 'fedTarget', 'south']
const VALUE = { hy: 300, gold: 2000, silver: 30, wti: 70, dxy: 100, claims: 220, equityShare: 40, buffett: 150, debtService: 10, pmi: 50, nmpmi: 50, hkd: 7.8 }
const macro = (keys, date) => ({ series: Object.fromEntries(keys.map(k => [k, { latest: { date, value: VALUE[k] ?? 5 } }])) })
const anchor = date => [['价格锚点', `1.00（${date}T16:00:00+08:00；腾讯延迟行情）`]]
const quote = date => ({ priceDate: date, checkedAt: `${date}T22:00:00Z`, source: 'research/data-refresh/tencent-quotes.json' })

function healthyFiles(day = '2026-11-13') {
  const cnDays = recentTradingDays('cn', day, 12)
  return {
    'public/data/combined-strategy.json': { current: { inputsAsOf: { date: day }, official: { month: day.slice(0, 7), tier: 'neutral' } } },
    'public/data/us.json': [{ code: 'AAA', metrics: anchor(day), marketRefresh: quote(day) }, { code: 'BBB', metrics: anchor(day), marketRefresh: quote(day) }],
    'public/data/cn.json': [{ code: '000001', metrics: anchor(day), marketRefresh: quote(day) }],
    'public/data/hk.json': [{ code: '00001', metrics: anchor(day), marketRefresh: quote(day) }],
    'public/data/adr.json': [{ code: 'TSM', metrics: anchor(day), marketRefresh: quote(day) }],
    'src/data/companyMarketSnapshot.json': { 'us:AAA': { date: day }, 'cn:000001': { date: day }, 'hk:00001': { date: day } },
    'public/data/lynch.json': { 'us:AAA': { peAsOf: day }, 'cn:000001': { peAsOf: day } },
    'public/data/company-valuations/us.json': { asOf: day, records: [{ key: 'us:AAA', price: { date: day } }, { key: 'us:BBB', price: null }] },
    ...Object.fromEntries(['macro-posture', 'market-radar', 'silver-physical', 'daily-analysis-latest'].map(stem => {
      const file = `public/data/${stem}.json`
      return [file, { ...envelopeFor(file, {}, { status: 'complete' }), asOf: day }]
    })),
    'public/data/daily-analysis.json': { schemaVersion: 1, snapshots: cnDays.map(d => ({ dataDate: d, session: 'closed' })) },
    'public/data/macro-us.json': macro(US_KEYS, '2026-11-12'),
    'public/data/macro-cn.json': macro(CN_KEYS, '2026-11-12'),
    'public/data/macro-hk.json': macro(HK_KEYS, '2026-11-12'),
    'public/data/market-cycle.json': { markets: { csi300: { week: [{ date: day }] }, spx: { week: [{ date: day }] } } },
    'public/data/market-cycle-auto.json': { facts: [
      { market: 'csi300', metricId: 'pe', frequency: 'daily', kind: 'observed', observationDate: '2026-11-11' },
      { market: 'csi300', metricId: 'pe', frequency: 'daily', kind: 'observed', observationDate: '2026-10-01' },
      { market: 'spx', metricId: 'fwd_pe', frequency: 'weekly', kind: 'observed', observationDate: '2026-11-12' },
      { market: 'hsi', metricId: 'pe', frequency: 'monthly', kind: 'observed', observationDate: '2026-10-30' },
      // FRED H.10 is published every Monday through the prior Friday: an 8-day-old Friday is the normal state.
      { market: 'all', metricId: 'hkd', frequency: 'daily', kind: 'observed', observationDate: '2026-11-06' },
      { market: 'hsi', metricId: 'pe_history_5y_percentile', frequency: 'daily', kind: 'observed', observationDate: '2026-11-11' }, // 10-30 亿牛停更后接恒生官方日报
    ] },
    'public/data/market-cycle-breadth.json': { markets: { csi300: { observationDate: '2026-11-06' } } },
    'public/data/market-cycle-hk-pe-history.json': { rows: [{ date: '2026-10-31' }] },
    'public/data/market-cycle-report.json': { issues: [], records: [{ weekEnding: '2026-11-14' }] },
    'public/data/index-history.json': { indexes: {
      spx: { group: '美股', latest: { date: day }, fpe: [['2026-11-01', 17]] },
      hsi: { group: '港股', latest: { date: day }, fpe: [] },
      csi300: { group: 'A 股', latest: { date: day } },
    } },
    'public/data/equity-bond-spread.json': { rows: [['2026-11-13', 6.1, 4000]] },
    'public/data/us-equity-bond-spread.json': { latestYield: { date: '2026-11-12', value: 4.8 }, latestReal: { date: '2026-11-12', value: 2.6 }, rows: [['2026-11-12', 0.3, 6800, 18, 4.1, 'own']], unavailableBefore: '2026-08-05', caliberBreakAt: '2026-08-05' },
    'public/data/etf-technical-latest.json': { asOf: '2026-11-14', records: [{ code: '510300', asOf: day }], errors: [] },
    'public/data/national-team/meta.json': { reportDate: '2026-09-30' },
    'public/data/national-team/etf.json': { meta: { latestDate: '2025-12-31', priceAsOf: day } },
    'public/data/signal-ledger-2026.json': { schemaVersion: 1, snapshots: { '2026-11-06': {}, [day]: {} } },
    'public/data/rating-review.json': { schemaVersion: 1, asOf: day },
    'public/data/market-cycle-backtest.json': { schemaVersion: 1, asOf: day },
    'public/data/earnings-calendar.json': { schemaVersion: 1, generatedAt: '2026-11-14T12:22:01Z', sources: {
      yahoo: { ok: true, fetchedAt: '2026-11-14T12:22:02Z', error: null },
      hkex: { ok: true, fetchedAt: '2026-11-14T12:22:01Z', error: null },
      cnAppoint: { ok: true, fetchedAt: '2026-11-14T12:22:01Z', error: null },
      cnConsensus: { ok: null, fetchedAt: null, error: '本次未运行' },
    }, items: [] },
    'public/data/portfolio-prices/index.json': { schemaVersion: 1, generatedAt: '2026-11-14T12:22:01Z', items: [{ symbol: 'AVGO', asOf: '2026-11-13' }] },
    'public/data/jixing-table.json': { version: 1, asOf: '2026-11-13', rows: [] },
    'public/data/etf-flow.json': { updated: '2026-11-14T07:00:00Z', series: [{ date: '2026-11-12', flow_all: 1 }, { date: '2026-11-13', flow_all: 2 }] },
    'public/data/finance-news/week.json': { items: [{ publishedAt: '2026-11-13T20:00:00Z' }] },
    'public/data/macro-calendar.json': { fetchedAt: '2026-11-14T12:00:00Z', items: [] },
    'public/data/us-market-news.json': { schemaVersion: 1, fetchedAt: '2026-11-14T21:17:00Z', items: [{ id: 'a', time: '2026-11-14T20:00:00Z' }, { id: 'b', time: '2026-11-13T20:00:00Z' }] },
    'public/data/memory-prices.json': { schemaVersion: 1, fetchedAt: '2026-11-13T11:30:00Z', groups: [{ id: 'dram', date: '2026-11-13' }, { id: 'module', date: '2026-11-09' }, { id: 'wafer', date: '2026-11-02' }], items: [] },
    'public/data/us-volume-surge.json': { schemaVersion: 1, asOf: day, lists: { volume: [], move1d: [], move5d: [] } },
    'public/data/us-options-activity.json': { schemaVersion: 1, asOf: day, byUnusual: [], byPremium: [], contracts: [] },
    'public/data/us-insider-trades.json': { schemaVersion: 1, asOf: day, sections: { clusters: { ok: true, rows: [] }, buys: { ok: true, rows: [] }, sells: { ok: true, rows: [] } } },
    'public/data/us-analyst-ratings.json': { schemaVersion: 1, asOf: day, rows: [] },
    'public/data/us-trending.json': { schemaVersion: 1, asOf: day, sources: { yahoo: { ok: true, rows: [] }, stocktwits: { ok: false, blocked: true, rows: [] } } },
    'public/data/cboe-putcall-daily.json': { schemaVersion: 1, asOf: day, rows: [[day, 0.9, 0.6, 1.2]] },
    'public/data/tech-etf-compare.json': { schemaVersion: 1, asOf: day, holdingFailures: [] },
    'public/data/dcf-prefill.json': { riskFree: { cn: { date: '2026-11-11', label: '中国10年期国债' } }, issues: [], items: [{ m: 'cn', c: '000001', pxDate: day }] },
    'public/data/finra-short-volume.json': { schemaVersion: 1, asOf: day, dates: [day], rows: [] },
    'public/data/finra-ats-weekly.json': { schemaVersion: 1, latestWeek: '2026-10-26', weeks: ['2026-10-26'], rows: [] },
    ...healthyShadows(day),
    ...healthyTabOutputs(day),
    '.github/workflows/demo.yml': "name: Demo job\non:\n  schedule:\n    - cron: '40 10 * * 1-5'\n",
    '.github/workflows/data-freshness.yml': "name: Monitor\non:\n  schedule:\n    - cron: '20 23 * * *'\n",
  }
}

/** 收盘后批量采集的页签产物（清单 scripts/lib/workflow-outputs.mjs）：观测日都是 day；已有专门检查的两份不覆盖 */
function healthyTabOutputs(day = '2026-11-13') {
  const out = {}
  for (const spec of Object.values(WORKFLOW_OUTPUTS)) {
    for (const f of spec.files) {
      if (f.file.endsWith('jixing-table.json') || f.file.endsWith('etf-flow.json')) continue
      if (f.file.endsWith('cn-market-data.json')) out[f.file] = { series: Object.fromEntries(['cnAmount', 'cnLimitUp', 'cnMarginBalance'].map(k => [k, { history: [[day, 1]] }])) }
      else if (f.file.endsWith('cn-market-slices.json')) out[f.file] = { slices: [{ history: [[day, 1]] }] }
      else if (f.file.endsWith('jixing-daily.json')) out[f.file] = { dates: [day], latest: { asOf: day } }
      else if (f.file.endsWith('kpl-auction.json')) out[f.file] = { asOf: day, stocks: [{ code: '000001' }] } // 没有个股会标 partial
      else out[f.file] = { asOf: day, date: day, to: day }
    }
  }
  return out
}

/** 影子记录（规则与策略监控面板共用 shadowChecks.ts）：NOW 时各项都在阈值内或尚未开始 */
function healthyShadows(day = '2026-11-13') {
  return {
    'public/data/vol-target-shadow.json': { since: '2026-11', current: { date: day }, rows: [] },
    'public/data/defensive-tilt-shadow.json': { since: '2026-12', until: '2027-11', current: { month: '2026-11', period: ['2026-11-03', day] }, rows: [] },
    // 影子期开始前没有读数：外壳数据日取「起点前一天，不晚于生成日」（scripts/lib/dataset-specs/forward.mjs），生产脚本总会写 generatedAt
    'public/data/sector-rotation-shadow.json': { generatedAt: '2026-11-13T22:00:00.000Z', since: '2026-12', until: '2027-11', current: null, upcoming: { month: '2026-12' }, rows: [] },
    'public/data/style-rotation-shadow.json': { since: '2026-12', until: '2027-11', radar: { month: '2026-11' }, rows: [] },
    'public/data/late-cycle-shadow.json': { since: '2026-11', current: { month: '2026-11' }, rows: [] },
    'public/data/etf-timing.json': {
      latest: { asOf: day, complete: true, summary: { n: 76, missing: 0 }, missing: [] },
      history: [{ asOf: '2026-11-12', complete: true, n: 76, missing: 0 }, { asOf: day, complete: true, n: 76, missing: 0 }],
    },
  }
}

/** 已登记统一外壳的文件按生产脚本的方式加外壳（fixture 里写载荷，落盘与线上同形） */
const asWritten = (rel, body) => (typeof body === 'string' || isDatasetEnvelope(body) || !specFor(rel) ? body
  : envelopeFor(rel, body, { generatedAt: '2026-11-14T00:00:00.000Z' }))

async function withRepo(files, fn) {
  const root = mkdtempSync(join(tmpdir(), 'freshness-'))
  try {
    for (const [rel, raw] of Object.entries(files)) {
      const body = asWritten(rel, raw)
      mkdirSync(dirname(join(root, rel)), { recursive: true })
      writeFileSync(join(root, rel), typeof body === 'string' ? body : JSON.stringify(body))
    }
    return await fn(root)
  } finally { rmSync(root, { recursive: true, force: true }) }
}

// ---------------------------------------------------------------- calendar

test('trading calendar: weekends, SSE holidays, NYSE holidays and ready cut-off', () => {
  assert.equal(isTradingDay('cn', '2026-10-05'), false) // 国庆
  assert.equal(isTradingDay('cn', '2026-10-09'), true)
  assert.equal(isTradingDay('us', '2026-11-26'), false) // 感恩节
  assert.equal(isTradingDay('hk', '2026-11-14'), false) // 周六
  assert.equal(isTradingDay('hk', '2026-02-17'), false) // 农历新年
  assert.equal(isTradingDay('hk', '2026-02-18'), false)
  assert.equal(isTradingDay('hk', '2026-02-19'), false)
  assert.equal(isTradingDay('hk', '2026-02-16'), true) // 除夕半日市仍算交易日
  assert.equal(isTradingDay('hk', '2026-04-03'), false) // 耶稣受难日
  assert.equal(isTradingDay('hk', '2026-04-06'), false) // 清明翌日
  assert.equal(isTradingDay('hk', '2026-04-07'), false) // 复活节星期一翌日
  assert.equal(isTradingDay('hk', '2026-12-25'), false) // 圣诞
  assert.equal(isTradingDay('hk', '2026-03-11'), true) // 普通周三
  assert.equal(isTradingDay('us', '2027-01-18'), false) // MLK
  assert.equal(isTradingDay('us', '2027-12-24'), false) // 圣诞补休
  assert.equal(isTradingDay('us', '2027-11-26'), true) // 感恩节次日半日市仍开
  assert.equal(isTradingDay('cn', '2027-02-08'), false) // 春节（国务院放假区间）
  assert.equal(isTradingDay('cn', '2027-10-07'), false) // 国庆
  assert.equal(isTradingDay('cn', '2027-10-08'), true)
  assert.equal(HOLIDAY_COVERAGE_THROUGH.cn, 2027)
  assert.equal(HOLIDAY_COVERAGE_THROUGH.us, 2027)
  assert.equal(HOLIDAY_COVERAGE_THROUGH.hk, 2027)
  assert.equal(latestReadySession('cn', new Date('2026-11-13T09:00:00Z')), '2026-11-12') // 北京 17:00，未到 18:00
  assert.equal(latestReadySession('cn', new Date('2026-11-13T10:30:00Z')), '2026-11-13')
  assert.equal(latestReadySession('us', new Date('2026-11-13T23:30:00Z')), '2026-11-12') // 纽约 18:30，未到 19:00
  assert.equal(latestReadySession('us', new Date('2026-11-14T01:00:00Z')), '2026-11-13')
  assert.equal(latestReadySession('hk', new Date('2026-02-20T02:00:00Z')), '2026-02-16') // 港 10:00，农历年假后回退到除夕半日市
  assert.equal(latestReadySession('hk', new Date('2026-02-16T12:00:00Z')), '2026-02-16') // 港 20:00，半日市已过 readyAfter
  assert.equal(latestReadySession('cn', NOW), '2026-11-13')
  assert.equal(tradingDaysBetween('cn', '2026-09-30', '2026-10-09'), 2) // 休市 10-01～10-07，只算 10-08、10-09
  assert.equal(tradingDaysBetween('us', '2026-11-25', '2026-11-27'), 1)
  assert.equal(tradingDaysBetween('cn', '2026-11-13', '2026-11-13'), 0)
  assert.equal(tradingDaysBetween('hk', '2026-02-13', '2026-02-20'), 2) // 13 五、16 半日；17–19 休市，20 五
})

test('holiday coverage: December warns when next year is missing; earlier months stay quiet', () => {
  assert.deepEqual(
    holidayCoverageGapFor({ market: 'cn', localDate: '2026-12-15', through: 2026 }),
    { market: 'cn', localDate: '2026-12-15', through: 2026, need: 2027 },
  )
  assert.equal(holidayCoverageGapFor({ market: 'cn', localDate: '2026-12-15', through: 2027 }), null)
  assert.equal(holidayCoverageGapFor({ market: 'cn', localDate: '2026-11-30', through: 2026 }), null)

  // 现表已覆盖 2027：2026-12 不报；11 月也不报
  assert.deepEqual(holidayCoverageGaps(new Date('2026-12-01T04:00:00Z')), [])
  assert.ok(checkHolidayCoverage(new Date('2026-12-01T04:00:00Z')).every(i => i.status === 'ok'))
  assert.deepEqual(holidayCoverageGaps(new Date('2026-11-15T04:00:00Z')), [])
  assert.equal(HOLIDAY_COVERAGE_THROUGH.cn, 2027)

  const warned = checkHolidayCoverage(new Date(), [
    { market: 'us', localDate: '2026-12-15', through: 2026, need: 2027 },
  ])
  assert.equal(warned.find(i => i.id === 'calendar.coverage.us')?.status, 'warn')
  assert.match(warned.find(i => i.id === 'calendar.coverage.us').detail, /未含 2027/)
  assert.equal(warned.find(i => i.id === 'calendar.coverage.cn')?.status, 'ok')
})

// ---------------------------------------------------------------- judging

test('judgeDate counts market trading days and flags missing / future dates', () => {
  const ok = judgeDate({ observed: '2026-11-10', market: 'cn', unit: 'trading', max: 3, now: NOW })
  assert.deepEqual([ok.lag, ok.status, ok.expected], [3, 'ok', '2026-11-13'])
  assert.equal(judgeDate({ observed: '2026-11-09', market: 'cn', unit: 'trading', max: 3, now: NOW }).status, 'stale')
  assert.equal(judgeDate({ observed: null, unit: 'days', max: 3, now: NOW }).status, 'error')
  assert.equal(judgeDate({ observed: '2026-12-31', market: 'us', unit: 'trading', max: 3, now: NOW }).status, 'error')
  const days = judgeDate({ observed: '2026-11-01', unit: 'days', max: 10, now: NOW })
  assert.deepEqual([days.lag, days.status], [13, 'stale'])
})

test('judgeCollection: newest date drives status; a small stale share warns, a large one alarms', () => {
  const base = { id: 'x', group: 'g', label: 'l' }
  const threshold = { unit: 'trading', max: 3 }
  const fresh = Array.from({ length: 20 }, (_, i) => ({ key: `k${i}`, date: '2026-11-13' }))
  assert.equal(judgeCollection({ base, entries: fresh, market: 'us', threshold, now: NOW }).status, 'ok')
  const oneOld = [...fresh, { key: 'old', date: '2026-10-30' }]
  const warn = judgeCollection({ base, entries: oneOld, market: 'us', threshold, now: NOW })
  assert.equal(warn.status, 'warn')
  assert.match(warn.detail, /old\(2026-10-30\)/)
  const many = [...fresh.slice(0, 5), ...Array.from({ length: 5 }, (_, i) => ({ key: `o${i}`, date: '2026-10-30' }))]
  assert.equal(judgeCollection({ base, entries: many, market: 'us', threshold, now: NOW }).status, 'stale')
  const allOld = fresh.map(e => ({ ...e, date: '2026-11-06' }))
  assert.equal(judgeCollection({ base, entries: allOld, market: 'us', threshold, now: NOW }).status, 'stale')
  assert.equal(judgeCollection({ base, entries: [], market: 'us', threshold, now: NOW }).status, 'error')
})

test('allowlist acknowledges only matching, unexpired entries with the recorded observation date', () => {
  const allow = [{ id: 'a.*', observedDate: '2026-08-05', until: '2027-01-01', reason: '源停更' }, { id: 'b', until: '2026-11-01', reason: '已过期' }]
  const out = applyAllowlist([
    { id: 'a.one', status: 'stale', observed: '2026-08-05' },
    { id: 'a.two', status: 'stale', observed: '2026-09-01' }, // 序列动过又停住：重新告警
    { id: 'b', status: 'stale', observed: '2026-01-01' }, // 白名单过期
    { id: 'a.three', status: 'error', observed: '2026-08-05' }, // 错误不吃白名单
  ], allow, NOW)
  assert.deepEqual(out.map(i => i.status), ['known', 'stale', 'stale', 'error'])
  assert.equal(out[0].ackReason, '源停更')
  assert.ok(ALLOWLIST.every(a => a.reason && a.until), '每条白名单都要写原因和到期日')
})

test('expected report period follows disclosure deadlines plus slack', () => {
  const stock = [{ period: '03-31', deadline: '04-30' }, { period: '06-30', deadline: '08-31' }, { period: '09-30', deadline: '10-31' }, { period: '12-31', deadline: '04-30', nextYear: true }]
  const fund = [{ period: '06-30', deadline: '08-31' }, { period: '12-31', deadline: '03-31', nextYear: true }]
  assert.equal(expectedReportPeriod('2026-11-14', stock), '2026-09-30')
  assert.equal(expectedReportPeriod('2026-11-10', stock), '2026-06-30')
  assert.equal(expectedReportPeriod('2026-05-20', stock), '2026-03-31')
  assert.equal(expectedReportPeriod('2026-11-14', fund), '2026-06-30')
  assert.equal(expectedReportPeriod('2026-04-10', fund), '2025-06-30')
  assert.equal(expectedReportPeriod('2026-04-20', fund), '2025-12-31')
})

// ---------------------------------------------------------------- cron & workflows

test('cron parsing and fire enumeration (UTC, weekday ranges, lists)', () => {
  const c = parseCron('15 7,19 * * 1-5')
  assert.deepEqual([...c.hour], [7, 19])
  assert.deepEqual([...c.dow], [1, 2, 3, 4, 5])
  const fires = firesBetween(['40 10 * * 1-5'], new Date('2026-11-13T00:00:00Z'), new Date('2026-11-16T23:59:00Z'))
  assert.deepEqual(fires.map(f => f.toISOString()), ['2026-11-13T10:40:00.000Z', '2026-11-16T10:40:00.000Z'])
  assert.equal(firesBetween(['0 6 16 * *'], new Date('2026-11-01T00:00:00Z'), new Date('2026-11-30T00:00:00Z')).length, 1)
  assert.throws(() => parseCron('* * *'))
})

test('schedule delays pair runs with fires FIFO and survive dropped fires', () => {
  const crons = ['35 7 * * 1-5', '10 9 * * 1-5']
  const runs = [
    { event: 'schedule', createdAt: '2026-11-12T15:40:00Z' }, // 07:35 的 +8h05
    { event: 'schedule', createdAt: '2026-11-12T17:10:00Z' }, // 09:10 的 +8h00
    // 11-13 两次触发都被 GitHub 丢弃
    { event: 'schedule', createdAt: '2026-11-16T15:40:00Z' }, // 11-16 07:35 的 +8h05，不应错配到 11-13
    { event: 'workflow_dispatch', createdAt: '2026-11-16T16:00:00Z' },
  ]
  const delays = scheduleDelays(crons, runs)
  assert.deepEqual(delays.map(d => d.delayMinutes), [485, 480, 485])
  // 8 小时一触发、丢掉一次后不会把后续运行都错配到更早的触发
  const keep = scheduleDelays(['23 0,8,16 * * *'], [
    { event: 'schedule', createdAt: '2026-11-13T06:50:00Z' },
    { event: 'schedule', createdAt: '2026-11-14T06:47:00Z' },
  ])
  assert.deepEqual(keep.map(d => d.delayMinutes), [387, 384])
})

test('judgeWorkflow: failure without a dated product warns, recovered failure notes, disabled alarms, missed schedule warns', () => {
  const wf = { file: 'demo.yml', name: 'Demo', crons: ['40 10 * * 1-5'] }
  const run = (createdAt, conclusion, event = 'schedule') => ({ createdAt, conclusion, status: 'completed', event, url: `u/${createdAt}` })
  const failed = judgeWorkflow(wf, [run('2026-11-13T18:00:00Z', 'failure'), run('2026-11-12T18:00:00Z', 'success')], NOW)
  assert.equal(failed.status, 'warn')
  assert.match(failed.detail, /未登记可核对/)
  assert.equal(failed.delay.last, 440)
  const recovered = judgeWorkflow(wf, [run('2026-11-13T18:00:00Z', 'success'), run('2026-11-12T18:35:00Z', 'failure')], NOW)
  assert.equal(recovered.status, 'ok')
  assert.match(recovered.detail, /失败 1 次/)
  assert.equal(judgeWorkflow(wf, [run('2026-11-13T18:00:00Z', 'success')], NOW, { state: 'disabled_inactivity' }).status, 'stale')
  const missed = judgeWorkflow(wf, [run('2026-11-11T18:00:00Z', 'success')], new Date('2026-11-14T12:00:00Z'))
  assert.equal(missed.status, 'warn')
  assert.match(missed.detail, /2026-11-13T10:40Z/)
  const brandNew = judgeWorkflow({ ...wf, crons: ['0 6 16 * *'] }, [], NOW, { state: 'active', createdAt: '2026-10-25T10:00:00Z' })
  assert.equal(brandNew.status, 'ok')
})

test('末次失败核对本工作流的应到产物：T+1 到期内只提示，过期或缺文件告警', async () => {
  const workflow = 'jixing-tabs.yml'
  const alarmId = 'workflow.' + workflow
  const file = 'public/data/jixing-table.json'
  const files = { ...healthyFiles(), ['.github/workflows/' + workflow]: "name: Jixing\non:\n  schedule:\n    - cron: '0 12 * * 1-5'\n" }
  let conclusion = 'failure'
  let step = 'Run actions/checkout@v7'
  const gh = args => {
    if (args[0] === 'api') return JSON.stringify([{ path: '.github/workflows/' + workflow, state: 'active' }])
    if (args[1] === 'view') return JSON.stringify({ jobs: [{ steps: [{ name: step, conclusion }] }] })
    return JSON.stringify([{ createdAt: '2026-11-13T22:00:00Z', event: 'schedule', status: 'completed', conclusion, databaseId: 42 }])
  }
  await withRepo(files, async root => {
    const path = join(root, file)
    const check = async () => {
      const result = await runFreshnessCheck({ root, now: NOW, gh })
      return [result.alarmIds.includes(alarmId), result.workflows.find(w => w.file === workflow)]
    }
    writeFileSync(path, JSON.stringify({ asOf: '2026-11-12' }))
    let [alarm, wf] = await check()
    assert.equal(alarm, false)
    assert.equal(wf.status, 'warn')
    assert.match(wf.detail, /基础设施步骤失败.*产物日期均在应到范围内/)
    step = 'Check workflow outputs'
    writeFileSync(path, JSON.stringify({ asOf: '2026-11-11' }))
    ;[alarm, wf] = await check()
    assert.equal(alarm, true)
    assert.match(wf.detail, /脚本步骤失败.*jixing-table.*2026-11-11.*2026-11-13/)
    rmSync(path)
    assert.equal((await check())[0], true)
    conclusion = 'success'
    const recovered = await runFreshnessCheck({ root, now: NOW, gh })
    assert.ok(!recovered.alarmIds.includes(alarmId))
    assert.ok(recovered.alarmIds.includes('jixing.load'), '缺产物独立于运行结论告警')
  })
})

test('checkWorkflows skips gracefully without gh and flags workflows missing on the default branch', () => withRepo(healthyFiles(), root => {
  assert.match(checkWorkflows(root, NOW, { gh: noGh }).skipped, /gh 不可用/)
  assert.equal(checkWorkflows(root, NOW, { skip: true }).workflows.length, 0)
  const notPushed = checkWorkflows(root, NOW, { gh: args => (args[0] === 'api' ? '[]' : '[]') })
  assert.equal(notPushed.workflows.length, 1, 'data-freshness.yml itself is excluded')
  assert.match(notPushed.workflows[0].detail, /远端默认分支尚无/)
}))

test('Vercel Cron dispatch: vercel.json crons map to workflows, dispatch delays pair within 2h, on-time dispatch satisfies the schedule check', () => withRepo({
  ...healthyFiles(),
  'vercel.json': { crons: [
    { path: '/api/market-data/cron-dispatch?workflow=demo.yml', schedule: '0 22 * * 1-5' },
    { path: '/api/market-data/cron-dispatch?workflow=only-vercel.yml', schedule: '0 8 * * 1-5' },
    { path: '/api/other', schedule: '0 1 * * *' },
  ] },
  '.github/workflows/only-vercel.yml': 'name: Only Vercel\non:\n  workflow_dispatch:\n',
}, root => {
  const listed = listScheduledWorkflows(root)
  assert.deepEqual(listed.map(w => [w.file, w.crons, w.dispatchCrons]), [
    ['demo.yml', ['40 10 * * 1-5'], ['0 22 * * 1-5']],
    ['only-vercel.yml', [], ['0 8 * * 1-5']],
  ])
  const crons = ['0 22 * * 1-5']
  const delays = dispatchDelays(crons, [
    { event: 'workflow_dispatch', createdAt: '2026-11-12T22:41:00Z' }, // Hobby 小时内抖动
    { event: 'workflow_dispatch', createdAt: '2026-11-13T15:00:00Z' }, // 手动触发，配不上
    { event: 'schedule', createdAt: '2026-11-13T04:00:00Z' },
    { event: 'workflow_dispatch', createdAt: '2026-11-13T22:03:00Z' },
  ])
  assert.deepEqual(delays.map(d => d.delayMinutes), [41, 3])
  assert.deepEqual(dispatchDelays([], [{ event: 'workflow_dispatch', createdAt: '2026-11-13T22:03:00Z' }]), [])

  const wf = { file: 'demo.yml', name: 'Demo', crons: ['0 22 * * 1-5'], dispatchCrons: crons }
  const run = (createdAt, event, conclusion = 'success') => ({ createdAt, event, conclusion, status: 'completed', url: `u/${createdAt}` })
  // GitHub 兜底排程被丢弃，但 Vercel 准点派发了：不提示
  const onTime = judgeWorkflow(wf, [run('2026-11-13T22:04:00Z', 'workflow_dispatch'), run('2026-11-12T22:02:00Z', 'workflow_dispatch')], NOW)
  assert.equal(onTime.status, 'ok', onTime.detail)
  assert.deepEqual(onTime.dispatchDelay, { last: 4, median: 2, max: 4, samples: 2 })
  // Vercel 没派发（环境变量未配置），只有迟到的 GitHub 兜底排程：提示去看 Vercel 日志
  const missing = judgeWorkflow(wf, [run('2026-11-14T05:30:00Z', 'schedule'), run('2026-11-13T05:10:00Z', 'schedule')], NOW)
  assert.equal(missing.status, 'warn')
  assert.match(missing.detail, /Vercel Cron 2026-11-13T22:00Z/)
  // 派发端因 30 分钟内已成功而跳过时，触发前的运行也算数；更早的盘中运行不能顶替收盘后那次
  const skipped = judgeWorkflow(wf, [run('2026-11-13T21:40:00Z', 'workflow_dispatch')], NOW)
  assert.doesNotMatch(skipped.detail ?? '', /Vercel Cron/)
  assert.match(judgeWorkflow(wf, [run('2026-11-13T19:00:00Z', 'workflow_dispatch')], NOW).detail, /Vercel Cron 2026-11-13T22:00Z/)
  // 没配 Vercel Cron 的工作流：手动 workflow_dispatch 不能顶替定时运行
  const plain = judgeWorkflow({ ...wf, dispatchCrons: [] }, [run('2026-11-14T10:00:00Z', 'workflow_dispatch')], NOW)
  assert.match(plain.detail, /24 小时内没有定时运行/)
  assert.match(renderMarkdown({ checkedAt: NOW.toISOString(), alarm: false, counts: {}, items: [], workflows: [onTime], workflowsSkipped: null, fingerprint: 'x' }), /0 22 \* \* 1-5 · 0h02m \/ 0h04m/)
}))

// ---------------------------------------------------------------- end to end on fixture repos

test('healthy fixture: no alarm; known source stops are acknowledged, not alarmed', async () => {
  await withRepo(healthyFiles(), async root => {
    const gh = args => (args[1]?.includes('/compare/') ? JSON.stringify({ status: 'identical', ahead_by: 0, commits: [] }) : args[0] === 'api'
      ? JSON.stringify([{ path: '.github/workflows/demo.yml', state: 'active', createdAt: '2026-10-01T00:00:00Z' }])
      : JSON.stringify([{ createdAt: '2026-11-13T18:03:00Z', conclusion: 'success', status: 'completed', event: 'schedule', url: 'u' }]))
    const result = await runFreshnessCheck({ root, now: NOW, gh })
    const bad = result.items.filter(i => i.status === 'stale' || i.status === 'error')
    assert.deepEqual(bad.map(i => `${i.id}: ${i.detail}`), [])
    assert.equal(result.alarm, false)
    const known = result.items.filter(i => i.status === 'known').map(i => i.id).sort()
    // envelope.national-team/etf：etf.json 外壳数据日即实名持有人报告期，与 nationalTeam.etfHolders 同一停更
    assert.deepEqual(known, ['envelope.national-team/etf', 'nationalTeam.etfHolders'])
    assert.equal(result.items.find(i => i.id === 'cycle.fact.all.hkd').status, 'ok')
    assert.equal(result.items.find(i => i.id === 'portfolioPrices.index').status, 'ok')
    assert.equal(result.items.find(i => i.id === 'jixing.table').status, 'ok')
    assert.equal(result.items.find(i => i.id === 'etfFlow.series').status, 'ok')
    for (const id of ['usNews.latest', 'financeNews.latest', 'macroCalendar.fetched', 'memoryPrices.dram', 'memoryPrices.weekly']) assert.equal(result.items.find(i => i.id === id).status, 'ok', id)
    assert.equal(result.workflows[0].delay.last, 443)
    const md = renderMarkdown(result)
    assert.match(md, /结论：正常/)
    assert.match(md, /已知停更/)
    assert.match(md, /freshness-fingerprint: [0-9a-f]{12}/)
  })
})

test('2026-11-12 style incident: missing daily snapshot, stale quotes and broken file raise an alarm', async () => {
  const files = healthyFiles()
  files['public/data/daily-analysis.json'].snapshots = files['public/data/daily-analysis.json'].snapshots.filter(s => s.dataDate !== '2026-11-12')
  files['public/data/us.json'] = [{ code: 'AAA', metrics: anchor('2026-11-06') }]
  files['public/data/lynch.json'] = '{not json'
  files['public/data/macro-us.json'].series.vix.latest.date = '2026-10-01'
  await withRepo(files, async root => {
    const result = await runFreshnessCheck({ root, now: NOW, skipGh: true })
    assert.equal(result.alarm, true)
    const status = Object.fromEntries(result.items.map(i => [i.id, i.status]))
    assert.equal(status['dailyAnalysis.latest'], 'ok')
    assert.equal(status['dailyAnalysis.gaps'], 'stale')
    assert.equal(status['quotes.us'], 'stale')
    assert.equal(status['lynch.load'], 'error')
    assert.equal(status['macro.us.vix'], 'stale')
    assert.ok(result.alarmIds.includes('dailyAnalysis.gaps'))
    const md = renderMarkdown(result)
    assert.match(md, /结论：告警/)
    assert.match(md, /缺 2026-11-12/)
    assert.match(md, /未查询：已按 --no-gh 跳过/)
  })
})

test('daily analysis behind the latest A-share session alarms even when nothing else is wrong', async () => {
  const files = healthyFiles()
  files['public/data/daily-analysis.json'].snapshots = files['public/data/daily-analysis.json'].snapshots.filter(s => s.dataDate !== '2026-11-13')
  await withRepo(files, async root => {
    const result = await runFreshnessCheck({ root, now: NOW, skipGh: true })
    const latest = result.items.find(i => i.id === 'dailyAnalysis.latest')
    assert.deepEqual([latest.status, latest.observed, latest.expected, latest.lag], ['stale', '2026-11-12', '2026-11-13', 1])
  })
})

test('FRED HKD uses its weekly-release lag; a missed Monday release still alarms', async () => {
  const files = healthyFiles()
  files['public/data/market-cycle-auto.json'].facts.find(f => f.metricId === 'hkd').observationDate = '2026-10-30'
  await withRepo(files, async root => {
    const result = await runFreshnessCheck({ root, now: NOW, gh: null })
    assert.equal(result.items.find(i => i.id === 'cycle.fact.all.hkd').status, 'stale')
  })
})

test('HK official PE: the frozen archive seed is extended by live official months in the auto snapshot', async () => {
  const later = new Date('2026-11-21T08:00:00Z')
  const files = healthyFiles()
  files['public/data/market-cycle-hk-pe-history.json'] = { rows: [{ date: '2026-09-30' }] }
  await withRepo(files, async root => {
    const item = (await runFreshnessCheck({ root, now: later, gh: null })).items.find(i => i.id === 'cycle.hkPeHistory')
    assert.deepEqual([item.status, item.observed], ['stale', '2026-09-30'], 'without a live month the seed alone is judged')
  })
  files['public/data/market-cycle-auto.json'].facts.push({ market: 'hstech', metricId: 'pe_official_5y_percentile', frequency: 'monthly', kind: 'observed', observationDate: '2026-10-30' })
  await withRepo(files, async root => {
    const item = (await runFreshnessCheck({ root, now: later, gh: null })).items.find(i => i.id === 'cycle.hkPeHistory')
    assert.deepEqual([item.status, item.observed], ['ok', '2026-10-30'])
    assert.match(item.detail, /归档种子止于 2026-09-30/)
  })
})

test('earnings calendar: each source fetchedAt within 3 days; a failed source keeps its old date and goes stale', async () => {
  const files = healthyFiles()
  files['public/data/earnings-calendar.json'].sources.hkex = { ok: false, fetchedAt: '2026-11-10T12:00:00Z', error: 'HTTP 503' }
  files['public/data/earnings-calendar.json'].sources.cnAppoint = { ok: true, fetchedAt: '2026-11-11T23:10:00Z', error: null }
  await withRepo(files, async root => {
    const result = await runFreshnessCheck({ root, now: NOW, gh: noGh })
    const byId = id => result.items.find(i => i.id === id)
    assert.deepEqual([byId('earnings.yahoo').status, byId('earnings.yahoo').lag], ['ok', 0])
    assert.deepEqual([byId('earnings.cnAppoint').status, byId('earnings.cnAppoint').lag], ['ok', 3])
    assert.deepEqual([byId('earnings.hkex').status, byId('earnings.hkex').lag], ['stale', 4])
    assert.match(byId('earnings.hkex').detail, /HTTP 503/)
    assert.ok(result.alarmIds.includes('earnings.hkex'))
    assert.equal(result.items.some(i => i.id === 'earnings.cnConsensus'), false)
  })
  delete files['public/data/earnings-calendar.json']
  await withRepo(files, async root => {
    const result = await runFreshnessCheck({ root, now: NOW, gh: noGh })
    assert.equal(result.items.find(i => i.id === 'earnings.load').status, 'error')
  })
})

test('method reviews: rating review lagging the ledger warns; a stale backtest alarms', async () => {
  const files = healthyFiles()
  files['public/data/market-cycle-backtest.json'] = { schemaVersion: 1, asOf: '2026-10-23' }
  // Saturday 2026-11-14 before the review weekend has passed: the 11-13 period is not yet due, 11-06 is.
  files['public/data/rating-review.json'] = { schemaVersion: 1, asOf: '2026-11-06' }
  await withRepo(files, async root => {
    assert.equal((await runFreshnessCheck({ root, now: NOW, gh: noGh })).items.find(i => i.id === 'review.rating').status, 'ok')
    const afterWeekend = (await runFreshnessCheck({ root, now: new Date('2026-11-15T23:30:00Z'), gh: noGh })).items.find(i => i.id === 'review.rating')
    assert.equal(afterWeekend.status, 'warn', 'once the Sunday backstop has passed, the Friday period is due')
    assert.match(afterWeekend.detail, /落后于上个复盘周末前的台账一期 2026-11-13/)
  })
  files['public/data/rating-review.json'] = { schemaVersion: 1, asOf: '2026-11-13' }
  files['public/data/signal-ledger-2026.json'].snapshots['2026-11-19'] = {}
  await withRepo(files, async root => {
    // 2026-11-21 incident: a Thursday mid-week ledger period ahead of the Saturday review is the normal state.
    const result = await runFreshnessCheck({ root, now: new Date('2026-11-20T21:48:00Z'), gh: noGh })
    const byId = id => result.items.find(i => i.id === id)
    assert.equal(byId('review.signalLedger').status, 'ok')
    assert.equal(byId('review.rating').status, 'ok')
    assert.equal(byId('review.cycleBacktest').status, 'stale')
    assert.ok(result.alarmIds.includes('review.cycleBacktest'))
  })
})

test('China PMI dated at month start is not stale before the next month-end NBS release', async () => {
  // 2026-11-28 告警：pmi/nmpmi 停在 2026-10-01（10 月读数，10-31 发布），11 月读数 11-30 才发布——属正常。
  const at = async (date, now) => {
    const files = healthyFiles()
    files['public/data/macro-cn.json'].series.pmi.latest.date = date
    files['public/data/macro-cn.json'].series.nmpmi.latest.date = date
    let status
    await withRepo(files, async root => {
      const result = await runFreshnessCheck({ root, now: new Date(now), skipGh: true })
      status = Object.fromEntries(result.items.map(i => [i.id, i.status]))
    })
    return status
  }
  const nov28 = await at('2026-10-01', '2026-11-28T04:47:00Z')
  assert.equal(nov28['macro.cn.pmi'], 'ok')
  assert.equal(nov28['macro.cn.nmpmi'], 'ok')
  const missedRelease = await at('2026-10-01', '2026-12-06T04:47:00Z')
  assert.equal(missedRelease['macro.cn.pmi'], 'stale')
  assert.equal(missedRelease['macro.cn.nmpmi'], 'stale')
})

test('US saving (PSAVERT) matches corePce BEA cadence: Oct reading ok on Dec 17, truly stale/invalid still alarm; no allowlist', async () => {
  // PSAVERT 与 corePce 同批；10 月数据 11-25 发布，11 月数据 12-23 才发布。阈值已对齐 95，不靠白名单。
  assert.ok(!ALLOWLIST.some(a => a.id === 'macro.us.saving'), 'saving 不应再进白名单')
  const at = async (date, value, now) => {
    const files = healthyFiles()
    files['public/data/macro-us.json'].series.saving.latest = { date, value }
    let item
    await withRepo(files, async root => {
      const result = await runFreshnessCheck({ root, now: new Date(now), skipGh: true })
      item = result.items.find(i => i.id === 'macro.us.saving')
    })
    return item
  }
  const okOct = await at('2026-10-01', 4.1, '2026-12-17T04:00:00Z')
  assert.equal(okOct.status, 'ok')
  const staleSep = await at('2026-09-01', 4.1, '2026-12-17T04:00:00Z')
  assert.equal(staleSep.status, 'stale')
  const stalePastMax = await at('2026-10-01', 4.1, '2027-01-06T04:00:00Z')
  assert.equal(stalePastMax.status, 'stale')
  const invalid = await at('2026-10-01', 99, '2026-12-17T04:00:00Z')
  assert.equal(invalid.status, 'error')
})

test('shadow records: stale readings and frozen months alarm with the monitor panel rules; a missing file is an error', async () => {
  const files = healthyFiles()
  delete files['public/data/vol-target-shadow.json']
  files['public/data/defensive-tilt-shadow.json'] = { since: '2026-12', until: '2027-11', current: { period: ['2026-11-01', '2026-11-03'] }, rows: [] }
  files['public/data/style-rotation-shadow.json'] = { since: '2026-12', until: '2027-11', radar: { month: '2026-09' }, rows: [] }
  await withRepo(files, async root => {
    const result = await runFreshnessCheck({ root, now: NOW, skipGh: true })
    const by = id => result.items.find(i => i.id === id)
    assert.equal(by('shadow.load')?.status, 'error')            // vol-target-shadow.json 读不到
    assert.match(by('shadow.load').label, /vol-target-shadow/)
    assert.equal(by('shadow.defensive.0').status, 'stale')       // 2026-11-03 → 落后 8 个交易日（> 3）
    assert.equal(by('shadow.defensive.0').observed, '2026-11-03')
    assert.equal(by('shadow.defensive.0').unit, 'trading')
    assert.equal(by('shadow.defensive.1').status, 'ok')          // 2026-12 才开始冻结
    assert.equal(by('shadow.style.0').status, 'stale')           // 截至 2026-08-31，超过 45 天
    assert.equal(by('shadow.sector.0').status, 'ok')             // 首月未开始
    assert.equal(result.alarm, true)
    assert.ok(result.alarmIds.includes('shadow.defensive.0') && result.alarmIds.includes('shadow.style.0'))
    assert.match(renderMarkdown(result), /影子记录 · 防守倾斜 ETF 影子运行 · 当月预估/)
  })
})

test('shadow records: frozen month overdue alarms (no new row 45 days after the month end)', async () => {
  const files = healthyFiles()
  files['public/data/vol-target-shadow.json'] = { since: '2026-08', current: { date: '2026-11-13' }, rows: [{ month: '2026-08' }] }
  await withRepo(files, async root => {
    const result = await runFreshnessCheck({ root, now: NOW, skipGh: true })
    const it = result.items.find(i => i.id === 'shadow.vt3.1')
    assert.equal(it.status, 'stale')
    assert.equal(it.observed, '2026-08')
  })
})

test('ETF shadow: an incomplete latest snapshot alarms; past gaps and incomplete snapshots only warn', async () => {
  const files = healthyFiles()
  files['public/data/etf-timing.json'] = {
    latest: { asOf: '2026-11-13', complete: false, summary: { n: 51, missing: 25 }, missing: [] },
    history: [
      { asOf: '2026-11-06', complete: true }, { asOf: '2026-11-09', complete: false },
      // 2026-11-10 没有快照
      { asOf: '2026-11-11', complete: true }, { asOf: '2026-11-12', complete: true }, { asOf: '2026-11-13', complete: false },
    ],
  }
  await withRepo(files, async root => {
    const result = await runFreshnessCheck({ root, now: NOW, skipGh: true })
    const by = id => result.items.find(i => i.id === id)
    assert.equal(by('shadow.etf.0').status, 'ok')
    assert.equal(by('shadow.etf.1').status, 'stale')
    assert.match(by('shadow.etf.1').detail, /不完整：25 只/)
    assert.ok(result.alarmIds.includes('shadow.etf.1'))
    const recent = by('shadow.etf.recent')
    assert.equal(recent.status, 'warn')
    assert.match(recent.detail, /缺快照 2026-11-10/)
    assert.match(recent.detail, /快照不完整 2026-11-09、2026-11-13/)
    assert.doesNotMatch(recent.detail, /2026-11-05/)              // 第一份快照之前不算缺
  })
  // 完整的最新快照：不告警
  files['public/data/etf-timing.json'].latest = { asOf: '2026-11-13', complete: true, summary: { n: 76, missing: 0 } }
  await withRepo(files, async root => {
    const result = await runFreshnessCheck({ root, now: NOW, skipGh: true })
    assert.equal(result.items.find(i => i.id === 'shadow.etf.1').status, 'ok')
  })
})

test('macro-snapshot workflow: shadow step failures are deferred to a final failing step after commit and deploy', () => {
  const yml = readFileSync(new URL('../.github/workflows/macro-snapshot.yml', import.meta.url), 'utf8')
  const steps = yml.split('\n      - name: ').slice(1).map(b => ({ name: b.split('\n')[0], body: b }))
  const idx = name => steps.findIndex(s => s.name.startsWith(name))
  for (const name of ['Update defensive-tilt', 'Update sector-rotation', 'Update style-rotation']) {
    const s = steps[idx(name)]
    assert.match(s.body, /if \[ "\$code" -eq 2 \]; then exit 1; fi/, `${name}: frozen-row rewrite must still fail immediately`)
    assert.match(s.body, /SHADOW_FAILED=.*>> "\$GITHUB_ENV"/, `${name}: other failures must be recorded`)
    assert.doesNotMatch(s.body, /::warning::/, `${name}: failures must not be warning-only`)
  }
  // 档位读数要用当天收盘：标普收盘先刷新，再算宏观攻守，并随本次提交
  assert.ok(idx('Refresh S&P closes') >= 0 && idx('Refresh S&P closes') < idx('Fetch FRED'))
  assert.match(steps[idx('Commit if changed')].body, /git add .*us-market-slices\.json/)
  const fail = idx('Fail if a shadow refresh failed')
  assert.equal(fail, steps.length - 1, 'the deferred failure must be the last step')
  assert.ok(idx('Commit if changed') < fail && idx('Deploy GitHub Pages') < fail)
  assert.match(steps[fail].body, /if: env\.SHADOW_FAILED != ''/)
  assert.match(steps[fail].body, /exit 1/)
})

test('A 股实验页：今天几星估值表与 ETF 资金流停更超过 3 个交易日即告警', async () => {
  const files = healthyFiles()
  files['public/data/jixing-table.json'] = { version: 1, asOf: '2026-11-03', rows: [] }
  files['public/data/etf-flow.json'] = { updated: '2026-11-04T07:00:00Z', series: [{ date: '2026-11-03', flow_all: 1 }] }
  await withRepo(files, async root => {
    const gh = args => (args[0] === 'api' ? '[]' : '[]')
    const result = await runFreshnessCheck({ root, now: NOW, gh })
    assert.equal(result.items.find(i => i.id === 'jixing.table').status, 'stale')
    assert.equal(result.items.find(i => i.id === 'etfFlow.series').status, 'stale')
  })
})

test('美股数据页：成交量激增与期权成交异常按美股交易日判断，超过 3 个交易日即告警', async () => {
  await withRepo(healthyFiles(), async root => {
    const result = await runFreshnessCheck({ root, now: NOW, gh: () => '[]' })
    for (const id of US_SCAN_FILES.map(([key]) => key)) {
      const it = result.items.find(i => i.id === id)
      assert.equal(it.status, 'ok', id)
      assert.equal(it.expected, '2026-11-13')
    }
  })
  const files = healthyFiles()
  // 美股 11-26 感恩节休市：11-06 → 11-13 之间 5 个交易日，超过 3
  files['public/data/us-volume-surge.json'] = { schemaVersion: 1, asOf: '2026-11-06', lists: {} }
  // 落后 3 个交易日（11-11、11-12、11-13）仍在阈值内
  files['public/data/us-options-activity.json'] = { schemaVersion: 1, asOf: '2026-11-10' }
  await withRepo(files, async root => {
    const result = await runFreshnessCheck({ root, now: NOW, gh: () => '[]' })
    const surge = result.items.find(i => i.id === 'usScan.volumeSurge')
    assert.equal(surge.status, 'stale')
    assert.equal(surge.lag, 5)
    const options = result.items.find(i => i.id === 'usScan.optionsActivity')
    assert.equal(options.status, 'ok')
    assert.equal(options.lag, 3)
  })
  const missing = healthyFiles()
  delete missing['public/data/us-options-activity.json']
  missing['public/data/us-volume-surge.json'] = { schemaVersion: 1 }
  await withRepo(missing, async root => {
    const result = await runFreshnessCheck({ root, now: NOW, gh: () => '[]' })
    assert.equal(result.items.find(i => i.id === 'usScan.volumeSurge').status, 'error')
    assert.equal(result.items.find(i => i.id === 'usScan.load').status, 'error')
  })
})

test('美股数据中心快照：停更超过 3 个美股交易日告警；某一部分未取到只提示；被拦截的来源不算失败', async () => {
  const files = healthyFiles()
  files['public/data/us-insider-trades.json'] = { asOf: '2026-11-06', sections: { buys: { ok: true, rows: [] } } }
  files['public/data/us-trending.json'] = { asOf: '2026-11-13', sources: { yahoo: { ok: true, rows: [] }, apewisdom: { ok: false, rows: [] }, stocktwits: { ok: false, blocked: true, rows: [] } } }
  delete files['public/data/us-analyst-ratings.json']
  await withRepo(files, async root => {
    const result = await runFreshnessCheck({ root, now: NOW, skipGh: true })
    const by = id => result.items.find(i => i.id === id)
    assert.equal(by('usdc.insider').status, 'stale')
    assert.equal(by('usdc.insider').expected, '2026-11-13')
    assert.equal(by('usdc.trending').status, 'warn')
    assert.match(by('usdc.trending').detail, /本次未取到：apewisdom/)
    assert.doesNotMatch(by('usdc.trending').detail, /stocktwits/)
    const missing = result.items.find(i => i.file === 'public/data/us-analyst-ratings.json')
    assert.equal(missing.status, 'error')
    assert.ok(result.alarmIds.includes('usdc.insider'))
  })
})

test('美股数据中心：新闻 2 天无新条目、DRAM 报价 7 天未更新、周表 21 天未更新即告警', async () => {
  const files = healthyFiles()
  files['public/data/us-market-news.json'] = { schemaVersion: 1, fetchedAt: '2026-11-14T21:17:00Z', items: [{ id: 'a', time: '2026-11-11T20:00:00Z' }] }
  files['public/data/memory-prices.json'] = { schemaVersion: 1, groups: [{ id: 'dram', date: '2026-11-06' }, { id: 'module', date: '2026-10-23' }], items: [] }
  await withRepo(files, async root => {
    const result = await runFreshnessCheck({ root, now: NOW, gh: () => '[]' })
    const status = id => result.items.find(i => i.id === id)
    assert.equal(status('usNews.latest').status, 'stale')
    assert.equal(status('memoryPrices.dram').status, 'stale')
    assert.equal(status('memoryPrices.dram').lag, 8)
    assert.equal(status('memoryPrices.weekly').status, 'stale')
  })
  const broken = healthyFiles()
  broken['public/data/us-market-news.json'] = { items: [] }
  delete broken['public/data/memory-prices.json']
  await withRepo(broken, async root => {
    const result = await runFreshnessCheck({ root, now: NOW, gh: () => '[]' })
    assert.equal(result.items.find(i => i.id === 'usNews.latest').status, 'error')
    assert.equal(result.items.find(i => i.id === 'memoryPrices.load').status, 'error')
  })
})

test('FINRA 做空比例按美股交易日（3 天）判断，暗池周度按最新一周周一距今 38 天判断', async () => {
  await withRepo(healthyFiles(), async root => {
    const result = await runFreshnessCheck({ root, now: NOW, gh: () => '[]' })
    const status = id => result.items.find(i => i.id === id)
    assert.equal(status('finra.shortVolume').status, 'ok')
    assert.equal(status('finra.atsWeekly').status, 'ok')
    assert.equal(status('finra.atsWeekly').lag, 19)
  })
  const files = healthyFiles()
  files['public/data/finra-short-volume.json'] = { schemaVersion: 1, asOf: '2026-11-06', rows: [] }
  files['public/data/finra-ats-weekly.json'] = { schemaVersion: 1, latestWeek: '2026-10-05', rows: [] }
  await withRepo(files, async root => {
    const result = await runFreshnessCheck({ root, now: NOW, gh: () => '[]' })
    const status = id => result.items.find(i => i.id === id)
    assert.equal(status('finra.shortVolume').status, 'stale')
    assert.equal(status('finra.shortVolume').lag, 5)
    assert.equal(status('finra.atsWeekly').status, 'stale')
    assert.equal(status('finra.atsWeekly').lag, 40)
    assert.ok(result.alarmIds.includes('finra.atsWeekly'))
  })
  const broken = healthyFiles()
  delete broken['public/data/finra-ats-weekly.json']
  broken['public/data/finra-short-volume.json'] = { rows: [] }
  await withRepo(broken, async root => {
    const result = await runFreshnessCheck({ root, now: NOW, gh: () => '[]' })
    assert.equal(result.items.find(i => i.id === 'finra.shortVolume').status, 'error')
    assert.equal(result.items.find(i => i.id === 'finra.load').status, 'error')
  })
})

// ---------------------------------------------------------------- 统一外壳自动发现

test('index-history body.warnings（含 keepRewrittenRefOwn）立刻出 warn，不等 asOf 过期', async () => {
  await withRepo({
    ...healthyFiles(),
    'public/data/index-history.json': {
      indexes: {
        spx: { group: '美股', latest: { date: '2026-11-13' }, fpe: [['2026-11-01', 17]] },
        hsi: { group: '港股', latest: { date: '2026-11-13' }, fpe: [] },
        csi300: { group: 'A 股', latest: { date: '2026-11-13' } },
      },
      warnings: ['标普 500：spx 自算Forward PE 历史观测被改写，沿用旧 refOwn'],
    },
  }, async root => {
    const result = await runFreshnessCheck({ root, now: NOW, skipGh: true })
    const w = result.items.find(i => i.id === 'index.warnings')
    assert.equal(w?.status, 'warn')
    assert.match(w.detail, /沿用旧 refOwn/)
    assert.equal(result.items.find(i => i.id === 'index.spx.price')?.status, 'ok')
  })
})

test('ETF 主升浪历史按周重建，周五收盘后正常，漏更至下周一告警', async () => {
  const file = 'etf-uptrend/reconstructed.json'
  const payload = { source_as_of: '2026-12-11', periods: {}, checks: [], built_at: '2026-12-13T00:44:21+08:00' }
  const wrapped = envelopeFor(file, payload)
  assert.equal(wrapped.asOf, payload.source_as_of)
  assert.equal(wrapped.frequency, 'weekly')
  assert.equal(wrapped.calendar, 'cn')
  assert.equal(wrapped.expectedLagDays, 5)

  await withRepo({ ['public/data/' + file]: wrapped }, async root => {
    const check = date => checkEnvelopes(root, new Date(date + 'T12:00:00Z')).find(i => i.id === 'envelope.etf-uptrend/reconstructed')
    for (const [date, lag, status] of [['2026-12-17', 4, 'ok'], ['2026-12-18', 5, 'ok'], ['2026-12-21', 6, 'stale']]) {
      const item = check(date)
      assert.deepEqual([item.status, item.lag, item.unit], [status, lag, 'trading'], date)
    }
  })
})

// 只在临时仓库造发布历史，覆盖生产环境的 git 读取路径。
function fixtureGit(root, args, date) {
  return execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.org',
    '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], {
    cwd: root, encoding: 'utf8', env: date ? { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : process.env,
  }).trim()
}

test('决策文件 partial 连续第三个交易日告警，同日曾恢复则重新起算', async () => {
  const file = 'public/data/macro-posture.json'
  const newVersion = (asOf, status) => ({
    ...envelopeFor(file, {}, { status }), asOf, failedSources: ['股债利差'], issues: ['接口超时'],
  })
  await withRepo(healthyFiles(), async root => {
    fixtureGit(root, ['init', '-q'])
    const save = (date, status) => {
      writeFileSync(join(root, file), JSON.stringify(newVersion(date.slice(0, 10), status)))
      fixtureGit(root, ['add', file])
      fixtureGit(root, ['commit', '-qm', status], date)
    }
    save('2026-11-11T20:00:00Z', 'partial')
    save('2026-11-12T20:00:00Z', 'partial')
    const check = now => runFreshnessCheck({ root, now: new Date(now), skipGh: true })
    const id = 'envelope.macro-posture'
    const second = await check('2026-11-13T02:00:00Z')
    assert.equal(second.items.find(i => i.id === id).status, 'warn')
    assert.ok(!second.alarmIds.includes(id))
    save('2026-11-13T20:00:00Z', 'partial')
    const third = await check(NOW)
    assert.ok(third.alarmIds.includes(id))
    assert.match(renderMarkdown(third), /连续 partial 至少 3 个交易日.*股债利差.*接口超时/)
    save('2026-11-13T21:00:00Z', 'complete')
    save('2026-11-13T22:00:00Z', 'partial')
    const reset = await check(NOW)
    assert.ok(!reset.alarmIds.includes(id))
    assert.match(reset.items.find(i => i.id === id).detail, /已计 1 个交易日/)
    rmSync(join(root, file))
    const missing = await check(NOW)
    assert.ok(missing.alarmIds.includes(id))
    assert.match(missing.items.find(i => i.id === id).detail, /缺少决策文件/)
  })
})

test('周报宽限 7 个自然日；Actions 浅检出只读回查对应 SHA；离线不误判', () => {
  const rel = 'public/data/market-cycle-report.json'
  const body = { ...envelopeFor(rel, {}, { status: 'partial' }), asOf: '2026-11-13' }
  return withRepo({ [rel]: body }, root => {
    fixtureGit(root, ['init', '-q'])
    fixtureGit(root, ['add', rel])
    fixtureGit(root, ['commit', '-qm', 'report'], '2026-11-13T20:00:00Z')
    const sha = fixtureGit(root, ['rev-parse', 'HEAD'])
    writeFileSync(join(root, '.git/shallow'), sha + '\n')
    const gh = args => {
      assert.equal(args[0], 'api')
      if (args.at(-1).includes('/commits?')) {
        assert.ok(args.at(-1).includes('sha=' + sha))
        return JSON.stringify([{ sha, commit: { committer: { date: '2026-11-07T22:00:00Z' } } }])
      }
      assert.ok(args.at(-1).endsWith(rel + '?ref=' + sha))
      return JSON.stringify(body)
    }
    const row = (date, api) => checkEnvelopes(root, new Date(date + 'T23:00:00Z'), api).find(i => i.file === rel)
    assert.equal(row('2026-11-13', gh).status, 'warn')
    assert.equal(row('2026-11-14', gh).status, 'stale')
    assert.match(row('2026-11-14', null).detail, /历史版本不可用/)
  })
})

test('宏观任务汇总列出仍 partial 和观测日未推进的文件', () => {
  const names = ['macro-posture', 'silver-physical', 'market-radar']
  const files = Object.fromEntries(names.map(n => ['public/data/' + n + '.json', JSON.stringify({ asOf: '2026-11-12', status: 'complete' })]))
  return withRepo(files, root => {
    fixtureGit(root, ['init', '-q'])
    fixtureGit(root, ['add', 'public/data'])
    fixtureGit(root, ['commit', '-qm', 'before'])
    const write = (name, fields) => writeFileSync(join(root, 'public/data/' + name + '.json'), JSON.stringify(fields))
    write('macro-posture', { asOf: '2026-11-13', status: 'partial', failedSources: ['股债利差'] })
    write('market-radar', { asOf: '2026-11-13', status: 'complete' })
    const notes = macroRunWarnings(root, 'HEAD', NOW)
    assert.equal(notes.length, 2)
    assert.match(notes[0], /macro-posture.*partial.*股债利差/)
    assert.match(notes[1], /silver-physical.*观测日未推进/)
    fixtureGit(root, ['add', 'public/data'])
    fixtureGit(root, ['commit', '-qm', 'already current'])
    const rerun = macroRunWarnings(root, 'HEAD', NOW)
    assert.equal(rerun.length, 2)
    assert.match(rerun[0], /macro-posture.*partial/)
    assert.doesNotMatch(rerun[0], /未推进/)
    assert.ok(!rerun.some(note => note.includes('market-radar')))
  })
})

test('envelope discovery: every enveloped file is judged by its own asOf / calendar / expectedLagDays', async () => {
  const meta = over => ({
    schemaVersion: 1, source: [{ id: 's', url: null, fetchedAt: null }], generatedAt: '2026-11-14T00:00:00Z',
    frequency: 'daily', expectedLagDays: 3, calendar: 'us', units: {}, currency: null, status: 'complete', ...over,
  })
  const files = {
    'public/data/fresh-thing.json': { ...meta({ asOf: '2026-11-13' }), rows: [] },
    'public/data/stale-thing.json': { ...meta({ asOf: '2026-11-03' }), rows: [] },
    'public/data/partial-thing.json': { ...meta({ asOf: '2026-11-13', status: 'partial' }), data: [] },
    'public/data/weekly-thing.json': { ...meta({ asOf: '2026-11-01', calendar: 'days', expectedLagDays: 10, frequency: 'weekly' }), rows: [] },
    'public/data/bad-thing.json': { ...meta({ asOf: '2026/11/13' }), rows: [] },
    'public/data/sub/nested-thing.json': { ...meta({ asOf: '2026-11-13' }), rows: [] },
    'public/data/legacy-thing.json': { rows: [] },
    // 冻结研究快照：不判过期
    'public/data/frozen-thing.json': { ...meta({ asOf: '2026-10-13', frequency: 'static', calendar: 'days', expectedLagDays: 0 }), rows: [] },
    // 已登记外壳规则却写成旧格式（字符串原样落盘，绕过 fixture 的自动加外壳）
    'public/data/lynch.json': JSON.stringify({ 'us:AAA': { peAsOf: '2026-11-13' } }),
  }
  await withRepo(files, async root => {
    const items = Object.fromEntries(checkEnvelopes(root, NOW).map(i => [i.id, i]))
    assert.equal(items['envelope.fresh-thing'].status, 'ok')
    assert.deepEqual([items['envelope.stale-thing'].status, items['envelope.stale-thing'].lag], ['stale', 8])
    assert.equal(items['envelope.partial-thing'].status, 'warn')
    assert.deepEqual([items['envelope.weekly-thing'].status, items['envelope.weekly-thing'].unit], ['stale', 'days'])
    assert.equal(items['envelope.bad-thing'].status, 'error')
    assert.equal(items['envelope.sub/nested-thing'].status, 'ok')
    assert.equal(items['envelope.lynch'].status, 'error')
    assert.equal(items['envelope.legacy-thing'], undefined)
    assert.deepEqual([items['envelope.frozen-thing'].status, items['envelope.frozen-thing'].observed], ['ok', '2026-10-13'])
    assert.equal(items['envelope.coverage'].status, 'warn')
    assert.match(items['envelope.coverage'].detail, /legacy-thing\.json/)
  })
})

test('页签产物：连续 2 个交易日没更新才告警，两融等 T+1 多给 1 天，partial 算过期，已知降级只提示', () => withRepo({
  ...healthyTabOutputs('2026-11-13'),
  'public/data/kpl-funds.json': { asOf: '2026-11-12' }, // 落后 1 个交易日：工作流当天已标红，巡检不重复告警
  'public/data/kpl-auction.json': { asOf: '2026-11-11' }, // 落后 2 个交易日 → 过期
  'public/data/kpl-holders.json': { asOf: '2026-11-11' }, // 两融 T+1：允许 2
  // ths-mood 已登记统一外壳：partial 写在外壳里（生产脚本按规则推算，这里直接给）
  'public/data/ths-mood.json': envelopeFor('public/data/ths-mood.json', { asOf: '2026-11-13' }, { status: 'partial', generatedAt: '2026-11-14T00:00:00.000Z' }),
  'public/data/ths-tab-etf.json': { asOf: '2026-11-13', exchanges: { szse: { status: 'unavailable', reason: '深交所站点不可达' } } },
}, root => {
  const items = checkTabOutputs(root, NOW)
  const by = id => items.find(i => i.id === id)
  assert.equal(by('tabs.kpl-tabs.kpl-funds').status, 'ok')
  assert.equal(by('tabs.kpl-tabs.kpl-auction').status, 'stale')
  assert.equal(by('tabs.kpl-tabs.kpl-holders').status, 'ok')
  assert.equal(by('tabs.ths-mood.ths-mood').status, 'stale')
  assert.match(by('tabs.ths-mood.ths-mood').detail, /partial/)
  assert.equal(by('tabs.ths-tabs.ths-tab-etf').status, 'warn')
  assert.equal(by('tabs.cn-market.cn-market-data.cnMarginBalance').status, 'ok')
  // 已有专门检查（jixing.table、etfFlow.series）的文件不再重复出条目
  assert.ok(!items.some(i => /jixing-table|etf-flow/.test(i.id)))
  // 覆盖范围：开盘啦、同花顺页签、短线情绪、同花顺情绪、中国市场
  for (const prefix of ['tabs.kpl-tabs.', 'tabs.ths-tabs.ths-tab-', 'tabs.market-mood.', 'tabs.ths-mood.', 'tabs.cn-market.cn-market-']) {
    assert.ok(items.some(i => i.id.startsWith(prefix)), prefix)
  }
}))

test('市场雷达计分项超过最长沿用期 → warn（L-118 文案），未超期不出条目', async () => {
  const detail = radarScoredOverdueDetail('行业宽度（10 个月均线）', 130, 100)
  assert.match(detail, /超过最长沿用期 100 天/)
  assert.match(detail, /L-118/)

  await withRepo({
    'public/data/market-radar.json': {
      indicators: [
        { id: 'breadth', label: '行业宽度（10 个月均线）', inScore: true, observedOn: '2026-07-07' },
        { id: 'pe', label: '过去 12 个月市盈率', inScore: true, observedOn: '2026-10-01' },
        { id: 'hy', label: '高收益债利差', inScore: false, observedOn: '2025-01-01' },
      ],
    },
  }, root => {
    const items = checkRadarScoredStale(root, NOW)
    assert.equal(items.length, 1)
    assert.equal(items[0].id, 'radar.scored.breadth')
    assert.equal(items[0].status, 'warn')
    assert.equal(items[0].lag, 130)
    assert.equal(items[0].max, 100)
    assert.equal(items[0].detail, detail)
  })

  await withRepo({
    'public/data/market-radar.json': {
      indicators: [
        { id: 'breadth', label: '行业宽度（10 个月均线）', inScore: true, observedOn: '2026-09-30' },
        { id: 'pe', label: '过去 12 个月市盈率', inScore: true, observedOn: '2026-10-31' },
      ],
    },
  }, root => {
    assert.deepEqual(checkRadarScoredStale(root, NOW), [])
  })
})

test('财经热点巡检按北京时间和最新发布日期计算自然日滞后', async () => {
  const files = healthyFiles()
  files['public/data/finance-news/week.json'] = { fetchedAt: '2026-11-14T12:00:00Z', items: [
    { publishedAt: '2026-11-11T16:00:00Z' }, { publishedAt: '2026-11-09T12:00:00Z' },
  ] }
  await withRepo(files, async root => {
    const now = new Date('2026-11-14T15:59:00Z')
    const result = await runFreshnessCheck({ root, now, skipGh: true })
    const current = result.items.find(i => i.id === 'financeNews.latest')
    assert.equal(current.observed, '2026-11-12')
    assert.equal(current.lag, 2)
    assert.equal(current.status, 'ok')
    const later = await runFreshnessCheck({ root, now: new Date('2026-11-14T16:00:00Z'), skipGh: true })
    assert.equal(later.items.find(i => i.id === 'financeNews.latest').status, 'stale')
  })
})

test('宏观数据日历巡检看抓取日，不看条目日期', async () => {
  const files = healthyFiles()
  files['public/data/macro-calendar.json'] = { fetchedAt: '2026-11-12T03:00:00Z', items: [{ day: '2026-12-20' }] }
  await withRepo(files, async root => {
    const result = await runFreshnessCheck({ root, now: new Date('2026-11-14T15:59:00Z'), skipGh: true })
    const row = result.items.find(i => i.id === 'macroCalendar.fetched')
    assert.equal(row.observed, '2026-11-12')
    assert.equal(row.status, 'ok')
    const later = await runFreshnessCheck({ root, now: new Date('2026-11-14T16:00:00Z'), skipGh: true })
    assert.equal(later.items.find(i => i.id === 'macroCalendar.fetched').status, 'stale')
  })
})

test('发布管线：Pages 连续失败满 3 次才告警，取消与运行中的不计', () => {
  const run = (hour, conclusion, status = 'completed') => ({ createdAt: `2026-11-14T${hour}:00:00Z`, conclusion, status, url: `u${hour}` })
  assert.equal(judgePages([run('12', 'success'), run('11', 'failure')]).status, 'ok')
  assert.equal(judgePages([run('12', null, 'in_progress'), run('11', 'failure'), run('10', 'cancelled'), run('09', 'failure'), run('08', 'success')]).status, 'warn')
  const down = judgePages([run('12', 'cancelled'), run('11', 'failure'), run('10', 'timed_out'), run('09', 'failure'), run('08', 'success')])
  assert.equal(down.status, 'stale')
  assert.match(down.detail, /连续 3 次失败，始于 2026-11-14T09.*上次成功 2026-11-14T08/)
  assert.match(judgePages([run('11', 'failure'), run('10', 'failure'), run('09', 'failure')]).detail, /至少 3 次/)
})

test('发布管线：deploy 落后按最早未发布提交的等待时间判断，历史分叉直接告警', () => {
  const ahead = date => ({ status: 'ahead', ahead_by: 4, commits: [{ commit: { committer: { date } } }] })
  assert.equal(judgeDeployLag({ status: 'identical' }, NOW).status, 'ok')
  assert.equal(judgeDeployLag(ahead('2026-11-14T17:30:00Z'), NOW).status, 'ok')
  const late = judgeDeployLag(ahead('2026-11-14T11:00:00Z'), NOW)
  assert.equal(late.status, 'stale')
  assert.match(late.detail, /4 个提交.*12\.5 小时/)
  assert.equal(judgeDeployLag({ status: 'diverged' }, NOW).status, 'error')
})

test('发布管线：接口查询失败只提示；故障会进入巡检告警项', async () => {
  assert.deepEqual(checkRelease(NOW, noGh).map(i => i.status), ['warn', 'warn'])
  assert.deepEqual(checkRelease(NOW, null), [])
  await withRepo(healthyFiles(), async root => {
    const gh = args => {
      if (args[1].includes('/compare/')) return JSON.stringify({ status: 'ahead', ahead_by: 1, commits: [{ commit: { committer: { date: '2026-11-13T00:00:00Z' } } }] })
      if (args.includes('pages.yml')) return JSON.stringify(['12', '11', '10'].map(h => ({ createdAt: `2026-11-14T${h}:00:00Z`, conclusion: 'failure', status: 'completed', url: 'u' })))
      return '[]'
    }
    const { alarmIds } = await runFreshnessCheck({ root, now: NOW, gh })
    assert.deepEqual(alarmIds.filter(id => id.startsWith('release.')), ['release.deploy', 'release.pages'])
  })
})

test('长假首日提前收到的美股收盘有效，未来日期按纽约当地判断', () => {
  const judge = (observed, now) => judgeDate({ observed, market: 'us', unit: 'trading', max: 0, now: new Date(now) })
  assert.equal(judge('2027-01-04', '2027-01-04T21:30Z').status, 'ok')
  assert.equal(judge('2027-01-05', '2027-01-05T01:00Z').status, 'error')
})

test('往年台账停止计龄；元旦三天容许等待，北京四日起必须有上月底正式比例', async () => {
  const meta = { schemaVersion: 1, generatedAt: '2027-01-01T01:00:00Z', asOf: '2026-12-31',
    frequency: 'weekly', expectedLagDays: 10, calendar: 'days', status: 'complete', currency: null,
    source: [{ id: 'fixture', url: null, fetchedAt: null }], units: {} }
  await withRepo({
    'public/data/signal-ledger-2026.json': { ...meta, snapshots: {} },
    'public/data/combined-strategy.json': { ...meta, current: { official: { month: '2026-12', tier: null } } },
  }, root => {
    for (const day of ['01', '02', '03', '04', '05', '12']) {
      const items = checkEnvelopes(root, new Date('2027-01-' + day + 'T00:01:00+08:00'))
      assert.equal(items.find(i => i.id === 'envelope.signal-ledger-2026').status, 'ok')
      assert.equal(items.find(i => i.id === 'envelope.combined-strategy').status, day < '04' ? 'ok' : 'stale')
    }
  })
  await withRepo({ 'public/data/ths-mood.json': { asOf: '2027-01-01' } }, root => {
    assert.equal(checkTabOutputs(root, new Date('2027-01-02T04:00Z')).find(i => i.id === 'tabs.ths-mood.ths-mood').status, 'error')
    assert.equal(checkEnvelopes(root, new Date('2027-01-02T04:00Z')).find(i => i.id === 'envelope.combined-strategy').status, 'error')
  })
  assert.deepEqual(holidayCoverageGaps(new Date('2028-01-03T12:00:00Z')).map(g => g.need), [2028, 2028, 2028])
})
