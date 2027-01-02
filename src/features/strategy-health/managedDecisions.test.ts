import { describe, expect, it } from 'vitest'
import { summarize as summarizeRefill } from '../../../scripts/lib/refill-shadow.mjs'
import refillSnapshot from '../../../public/data/refill-shadow/l086.json'
import turbulenceSnapshot from '../../../public/data/turbulence-mf-forward/l138.json'
import k2Snapshot from '../../../public/data/l077k2-forward/l141.json'
import { managedDecisions } from './managedDecisions'

import { through, session, monthly, refill } from './managedDecisions.fixtures'

const blocked = (result: ReturnType<typeof managedDecisions>) => {
  expect(result.results).toEqual([])
  expect(result.issue).toMatch(/[\u4e00-\u9fff]/)
}

describe('managedDecisions', () => {
  it('accepts published ledgers only from their generation date and ignores current observations', () => {
    for (const [key, data] of [['refill', refillSnapshot], ['turbMf', turbulenceSnapshot], ['l077k2', k2Snapshot]] as const) {
      const day = data.generatedAt.slice(0, 10)
      const previous = new Date(Date.parse(day) - 86400000).toISOString().slice(0, 10)
      blocked(managedDecisions(key, data, previous))
      const published = managedDecisions(key, data, day)
      expect(published.issue, key).toBeNull()
      if (!data.months.length) expect(published.results).toEqual([])
      expect(managedDecisions(key, { ...data, current: { verdict: 'rejected' } }, day)).toEqual(published)
    }
  })

  it.each(['turbMf', 'l077k2'] as const)('accepts only the %s registered windows and maps a final uncertain outcome to partial', key => {
    expect(managedDecisions(key, monthly(key, 35), through)).toEqual({ results: [], issue: null })
    expect(managedDecisions(key, monthly(key, 59), through)).toEqual({
      results: [{ label: '不确定', failed: false, date: session('2029-12') }], issue: null,
    })
    expect(managedDecisions(key, monthly(key, 60), through)).toEqual({
      results: [{ label: '前推部分成立', failed: false, date: session('2031-12') }], issue: null,
    })
  })

  it.each(['turbMf', 'l077k2'] as const)('rejects forged, missing, early and post-terminal %s decisions', key => {
    const data = monthly(key, 60, () => -0.01)
    const { judgement } = data.summary
    expect(managedDecisions(key, data, through)).toEqual({
      results: [{ label: '前推不成立', failed: true, date: session('2029-12') }], issue: null,
    })
    for (const replacement of [
      { ...judgement, verdict: 'confirmed' },
      { ...judgement, first: null },
      { ...judgement, first: { ...judgement.first, through: '2029-11' } },
      { ...judgement, first: { ...judgement.first, [key === 'turbMf' ? 'D1' : 'P1']: true } },
      { ...judgement, final: { ...judgement.first, through: '2031-12' } },
    ]) blocked(managedDecisions(key, { ...data, summary: { ...data.summary, judgement: replacement } }, through))
    const early = monthly(key, 35)
    blocked(managedDecisions(key, { ...early, summary: { ...early.summary, judgement } }, through))
  })

  it('keeps a terminal first decision fixed and uses the last window only after uncertainty', () => {
    const fixed = monthly('l077k2', 60, index => index < 36 ? 0.01 : -0.04)
    expect(managedDecisions('l077k2', fixed, through)).toEqual({
      results: [{ label: '前推确认', failed: false, date: session('2029-12') }], issue: null,
    })
    const settled = monthly('l077k2', 60, index => index < 36 ? 0 : 0.01)
    expect(managedDecisions('l077k2', settled, through)).toEqual({
      results: [{ label: '前推确认', failed: false, date: session('2031-12') }], issue: null,
    })
  })

  it('blocks month gaps, repeated months, missing support and unfinished market months', () => {
    const data = monthly('turbMf', 36)
    for (const months of [
      [...data.months.slice(0, 35), data.months[34]],
      [...data.months.slice(0, 35), { ...data.months[35], days: ['2029-11-01', '2029-12-03'] }],
      [...data.months.slice(0, 35), { ...data.months[35], net: { X4: 0, B: 0, H: 0 } }],
      [...data.months.slice(0, 35), { ...data.months[35], turbulent: 0 }],
    ]) blocked(managedDecisions('turbMf', { ...data, months }, through))
    const { asOf } = data
    blocked(managedDecisions('turbMf', { ...data, generatedAt: asOf + 'T16:00:00.000Z' }, asOf))
  })

  it('rejects internally consistent returns calculated with different weights or an altered frozen allocation', () => {
    const data = monthly('turbMf', 36, () => 0.01)
    const [first, ...rest] = data.months
    const weights = { ...first.weights, C2: { eq: 0.6, mf: 0.4, cash: 0 } }
    const net = { ...first.net, C2: 0.004 }
    const readings = data.readings.map((reading, i) => i ? reading : { ...reading, w: 0.85 })
    blocked(managedDecisions('turbMf', { ...data, months: [{ ...first, weights, net }, ...rest] }, through))
    blocked(managedDecisions('turbMf', { ...data, readings }, through))
    const missingTargetWeight = data.readings.map((reading, i) => i ? reading : {
      ...reading, next: { ...reading.next, C2: { eq: 0.5, cash: 0.5 } },
    })
    blocked(managedDecisions('turbMf', { ...data, readings: missingTargetWeight }, through))
  })

  it('rejects a K2 momentum window that uses the current reading month or changed settled picks', () => {
    const data = monthly('l077k2', 36)
    const [first, ...rest] = data.months
    const readings = data.readings.map((reading, i) => i ? reading : { ...reading, momTo: reading.m })
    blocked(managedDecisions('l077k2', { ...data, readings }, through))
    blocked(managedDecisions('l077k2', { ...data, months: [{ ...first, picks: ['XLK', 'XLP', 'XLU'] }, ...rest] }, through))
  })

  it('accepts a settled fixed-window return when the latest available reading is from the prior month', () => {
    const data = monthly('l077k2', 36, () => 0.01)
    const readings = data.readings.slice(0, -1)
    expect(managedDecisions('l077k2', { ...data, readings, asOf: readings.at(-1)!.lastDay }, through)).toEqual({
      results: [{ label: '前推确认', failed: false, date: session('2029-12') }], issue: null,
    })
  })

  it('requires refill returns through the latest frozen reading month', () => {
    const initial = refill([], [], 0)
    expect(managedDecisions('refill', { ...initial, generatedAt: '2026-12-08T12:00:00Z' }, '2026-12-08'))
      .toEqual({ results: [], issue: null })

    const data = refill([], [], 2)
    const readings = data.readings.slice(0, -1)
    const withoutLatestTier = { ...data, readings, asOf: readings.at(-1)!.lastDay }
    expect(managedDecisions('refill', withoutLatestTier, through)).toEqual({ results: [], issue: null })

    const months = data.months.slice(0, -1)
    const truncated = { ...data, months, summary: summarizeRefill(data.readings, months) }
    expect(managedDecisions('refill', truncated, through)).toMatchObject({
      results: [], issue: expect.stringContaining('2027-01'),
    })

    const withGap = data.months.slice(1)
    expect(managedDecisions('refill', { ...data, months: withGap, summary: summarizeRefill(data.readings, withGap) }, through))
      .toMatchObject({ results: [], issue: expect.stringContaining('2026-12') })
  })

  it('requires verified independent completed refill segments and allows an early segment floor failure', () => {
    const data = refill([0, 2, 4, 6])
    expect(managedDecisions('refill', data, through)).toEqual({
      results: [{ label: '谷底回补 · 前推确认', failed: false, date: session('2027-04') }], issue: null,
    })
    const early = refill([0], [0], 1)
    expect(managedDecisions('refill', early, through)).toEqual({
      results: [{ label: '谷底回补 · 前推不成立', failed: true, date: session('2026-12') }], issue: null,
    })
    const duplicate = [data.summary.refill.segments[0], ...data.summary.refill.segments.slice(0, -1)]
    blocked(managedDecisions('refill', { ...data, summary: { ...data.summary, refill: { ...data.summary.refill, segments: duplicate } } }, through))

    const readings = early.readings.slice(0, -1)
    const open = { ...early, readings, asOf: readings.at(-1)!.lastDay }
    blocked(managedDecisions('refill', open, through))
    expect(managedDecisions('refill', { ...open, summary: summarizeRefill(readings, open.months) }, through)).toEqual({ results: [], issue: null })
  })

  it('allows a later refill floor breach after the initial three segments', () => {
    const before = refill([0, 2, 4], [], 6)
    expect(managedDecisions('refill', before, through)).toEqual({
      results: [{ label: '谷底回补 · 前推确认', failed: false, date: session('2027-04') }], issue: null,
    })
    const data = refill([0, 2, 4, 6], [6])
    expect(managedDecisions('refill', data, through)).toEqual({
      results: [{ label: '谷底回补 · 前推不成立', failed: true, date: session('2027-06') }], issue: null,
    })
  })

  it('uses the fixed first 36 returns for the MF side and preserves the actual decision month', () => {
    const initial = refill([], [], 36)
    const data = refill([], [], 39, -0.60)
    expect(data.summary.stats.E1.cum).toBeLessThan(data.summary.stats.B.cum!)
    const decision = managedDecisions('refill', data, through)
    expect(decision).toEqual(managedDecisions('refill', initial, through))
    expect(decision).toEqual({
      results: [{ label: '管理期货 · 前推确认', failed: false, date: session('2029-11') }], issue: null,
    })
    const mf = { ...data.summary.mf, verdict: 'rejected' }
    blocked(managedDecisions('refill', { ...data, summary: { ...data.summary, mf } }, through))
  })
})
