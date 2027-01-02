import { describe, expect, it } from 'vitest'
import { MONITOR_RECORDS } from './records'
import { SHADOW_FILES, etfSnapshotCompleteness, shadowChecks, type ShadowKey } from './shadowChecks'

// 周六 2026-11-28 12:00 UTC：美股最近已落地交易日 11-27，A 股 11-27
const NOW = new Date('2026-11-28T12:00:00Z')

const RECORD_OF: Record<ShadowKey, string> = {
  vt3: 'vol-target', defensive: 'defensive-tilt', sector: 'sector-rotation', style: 'style-rotation', late: 'late-cycle', etf: 'etf-timing',
}

const FIXTURES: Record<ShadowKey, unknown> = {
  vt3: { since: '2026-11', current: { date: '2026-11-20', k: 1 }, rows: [] },
  defensive: { since: '2026-12', until: '2027-11', current: { month: '2026-11', period: ['2026-11-03', '2026-11-27'] }, rows: [] },
  sector: { since: '2026-12', until: '2027-11', upcoming: { month: '2026-12', picks: {} }, rows: [] },
  style: { since: '2026-12', until: '2027-11', radar: { month: '2026-09' }, rows: [] },
  late: { since: '2026-11', current: { month: '2026-11' }, rows: [] },
  etf: { latest: { asOf: '2026-11-27', complete: false, summary: { n: 51, missing: 25 } }, history: [{ asOf: '2026-11-26', complete: false }, { asOf: '2026-11-27', complete: false }] },
}

describe('影子记录检查：面板与数据新鲜度巡检共用一份规则', () => {
  it('面板每条影子记录的检查项就是 shadowChecks 的输出', () => {
    for (const key of Object.keys(SHADOW_FILES) as ShadowKey[]) {
      const record = MONITOR_RECORDS.find(r => r.id === RECORD_OF[key])!
      expect(record.sources).toEqual([key])
      const evaluation = record.evaluate({ [key]: { data: FIXTURES[key] } }, NOW)
      const expected = shadowChecks(key, FIXTURES[key], NOW)
      expect(evaluation.checks).toEqual(expected)
    }
  })

  it('读数滞后超过两倍阈值为中断，并带出观测日', () => {
    const [reading] = shadowChecks('vt3', FIXTURES.vt3, NOW)
    expect(reading.observed).toBe('2026-11-20')
    expect(reading.status).toBe('lagging') // 落后 5 个交易日：超过 3，不超过 6
    const [style] = shadowChecks('style', FIXTURES.style, NOW)
    expect(style.observed).toBe('2026-08-31')
    expect(style.status).toBe('lagging') // 截至 08-31，落后 89 天：超过 45，不超过 90
    const [, frozen] = shadowChecks('vt3', { since: '2026-08', current: { date: '2026-11-27' }, rows: [{ month: '2026-08' }] }, NOW)
    expect(frozen.observed).toBe('2026-08')
    expect(frozen.status).toBe('lagging') // 08-31 起 89 天未冻结下一行
  })

  it.each([['style', 'radar'], ['late', 'current']] as const)(
    '%s 只把有效且已经开始的读数月份换算为上月底',
    (key, field) => {
      const read = (month: string, at: string) => shadowChecks(key, { [field]: { month } }, new Date(at))[0]
      expect(read('2026-13', '2027-01-01T00:00:00Z')).toMatchObject({ observed: null, status: 'broken' })
      expect(read('2027-00', '2027-01-01T00:00:00Z')).toMatchObject({ observed: null, status: 'broken' })
      expect(read('2027-01', '2026-12-31T23:59:59Z')).toMatchObject({ observed: null, status: 'broken' })
      expect(read('2027-01', '2027-01-01T00:00:00Z')).toMatchObject({ observed: '2026-12-31', status: 'ok', lag: 1 })
    },
  )

  it('A 股 ETF：最新快照不完整算中断，面板状态随之变差', () => {
    const checks = shadowChecks('etf', FIXTURES.etf, NOW)
    expect(checks.map(c => c.label)).toEqual(['每日快照', '快照完整'])
    expect(checks[0].status).toBe('ok')
    expect(checks[1].status).toBe('broken')
    expect(checks[1].detail).toContain('25 只')
    const record = MONITOR_RECORDS.find(r => r.id === 'etf-timing')!
    expect(record.evaluate({ etf: { data: FIXTURES.etf } }, NOW).status).toBe('broken')
    const complete = { ...FIXTURES.etf as object, latest: { asOf: '2026-11-27', complete: true, summary: { n: 76, missing: 0 } } }
    expect(shadowChecks('etf', complete, NOW)[1].status).toBe('ok')
  })

  it('完整性统计：不完整日期与已有快照日期按日期排序', () => {
    const c = etfSnapshotCompleteness({
      latest: { asOf: '2026-11-27', complete: true, missing: [] },
      history: [{ asOf: '2026-11-23', complete: false }, { asOf: '2026-11-16', complete: false }, { asOf: '2026-11-17', complete: true }],
    })
    expect(c.latestIncomplete).toBe(false)
    expect(c.incomplete).toEqual(['2026-11-16', '2026-11-23'])
    expect(c.dates).toEqual(['2026-11-16', '2026-11-17', '2026-11-23'])
    expect(etfSnapshotCompleteness({ latest: { asOf: '2026-11-27', missing: [{ code: '1' }] } }).latestIncomplete).toBe(true)
  })
})
