import React from 'react'
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import SignalStrip from './SignalStrip'
import { companySignals } from '../../features/signals/companySignals'
import type { DcfSummary } from '../../features/dcf/filter'
import { dcfOf } from '../../features/candidates/links'
import type { AutoDcf } from '../../features/dcf/autoDcfSummary'
import type { ScenarioPrice } from '../../data/scenarioPrice'

afterEach(cleanup)

const usd = (value: number): ScenarioPrice => ({ status: 'ok', value, currency: 'USD' }) as ScenarioPrice
const dcf = { price: 125, current: 100, mos: 0.25, source: 'auto', currency: 'USD', credibility: 'high' } as unknown as DcfSummary

function cells(input: Partial<Parameters<typeof companySignals>[0]>, d?: DcfSummary, reviewedWait = false) {
  const { signals } = companySignals({ rating: '观察', price: 100, today: '2026-12-25', dcf: d, ...input })
  render(<SignalStrip reviewedWait={reviewedWait} signals={signals} dcf={d} outdated={{}} conflicts={0} />)
  return Object.fromEntries([...document.querySelectorAll('[data-signal]')].map(e => [e.getAttribute('data-signal'), e.textContent]))
}

describe('SignalStrip', () => {
  it('用大白话写：比现在高低多少，方向写看着不错、一般、要小心', () => {
    const c = cells({ scenarios: [{ name: '悲观', price: usd(90) }, { name: '基准', price: usd(130) }], lynch: { type: '缓慢增长型', attention: '低' } }, dcf)
    expect(c.rating).toBe('本站的看法观察一般')
    expect(c.scenario).toBe('按正常情况估比现在高 30%看着不错')
    expect(c.dcf).toBe('按现金流算 · $125比现在高 25%看着不错')
    expect(c.lynch).toBe('公司类型缓慢增长型 · 关注度低要小心')
  })
  it('复核后先不买或先不碰：只把电脑粗算的现金流格改灰', () => {
    const normal = cells({}, dcf)
    cleanup()
    const waiting = cells({}, dcf, true)
    expect(waiting).toEqual({ ...normal, dcf: '按现金流算 · $125电脑粗算，只作参考' })
    expect(document.querySelector('[data-signal="dcf"] .rf-dot')?.className).toBe('rf-dot')
    cleanup()
    expect(cells({}, { ...dcf, source: 'mine' }, true).dcf).not.toContain('电脑粗算')
  })
  it('按现金流算：百分数和旁边的合理价、现价对得上', () => {
    for (const [fair, current, text] of [[40.88, 21.76, '比现在高 88%'], [19, 10, '比现在高 90%'], [80, 100, '比现在低 20%']] as const) {
      const auto = new Map([['hk:02319', { status: 'ok', fair, buyBelow: null, credibility: 'high', current, currency: 'HKD' } as AutoDcf]])
      const d = dcfOf('hk', '02319', { dcf: [], valuation: [], grid: [], auto })
      expect(cells({ price: current }, d).dcf).toContain(text)
      cleanup()
    }
  })
  it('电脑估得离现价太远或靠不住：不给价格，也不说便宜还是贵', () => {
    for (const bad of [{ ...dcf, price: 23, mos: -0.77 }, { ...dcf, price: 260, mos: 1.6 }, { ...dcf, credibility: 'low' as const }]) {
      expect(cells({}, bad).dcf).toBe('按现金流算这种算法不适合这家公司，不看')
      cleanup()
    }
    expect(cells({}, { ...dcf, source: 'mine', price: 23, mos: -0.77 }).dcf).toContain('$23')
  })
  it('估得比现在低、没有估价都照实写', () => {
    expect(cells({ scenarios: [{ name: '基准', price: usd(80) }] }).scenario).toBe('按正常情况估比现在低 20%要小心')
    cleanup()
    const none = cells({})
    expect(none.scenario).toBe('按正常情况估没有估价不算数')
    expect(none.dcf).toContain('不算数')
  })
})
