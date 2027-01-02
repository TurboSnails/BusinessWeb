import React from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import LimitdownForwardRecord, { type LimitdownForwardFile } from './LimitdownForwardRecord'

// 线上文件会被工作流不断追加读数；这里保留它的元数据、把记录部分清空，模拟初始文件。
const INITIAL = JSON.stringify({
  ...JSON.parse(readFileSync(resolve(__dirname, '../../../public/data/limitdown-forward/l087.json'), 'utf8')),
  readings: [], missing: [], closes: [], latest: null, summary: null, current: null, decision: null, events: [], daily: [],
  state: { asOf: null, exposureNext: 1, exposureAfter: 1, lastTrigger: null, halfDaysLeft: 0 },
})

function stub(responses: Array<() => Response>): ReturnType<typeof vi.fn> {
  let i = 0
  const fn = vi.fn(async () => responses[Math.min(i++, responses.length - 1)]())
  vi.stubGlobal('fetch', fn)
  return fn
}
const json = (body: unknown): Response => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const SAMPLE: LimitdownForwardFile = {
  since: '2026-12-01',
  readings: [
    ['2026-12-01', 0.0021, 11, 5100, 0, 12],
    ['2027-02-04', 0.0712, 363, 5098, 1, 360],
  ],
  missing: ['2026-12-02'],
  state: { asOf: '2027-02-04', exposureNext: 1, exposureAfter: 0.5, lastTrigger: '2027-02-04', halfDaysLeft: 20 },
  summary: {
    from: '2026-12-01', through: '2027-02-04', days: 2, strategyAnnual: 0.08, holdAnnual: 0.09, constantAnnual: 0.09, avgExposure: 1,
    strategyMaxDrawdown: -0.03, holdMaxDrawdown: -0.03, closedEvents: 1,
  },
  current: { bigDrop: false, E1: true, D1: false, D2: true, D3: false, events: 1, relative: 0.0123 },
  decision: null,
  events: [
    { firstTrigger: '2027-01-04', lastTrigger: '2027-01-04', triggers: 1, start: '2027-01-06', end: '2027-02-02', restored: '2027-02-03', days: 20, status: 'closed', through: '2027-02-02', remainingDays: 0, strategyReturn: -0.021, holdReturn: -0.04, diff: 0.019 },
    { firstTrigger: '2027-02-04', lastTrigger: '2027-02-04', triggers: 1, start: null, end: null, restored: null, days: 20, status: 'open', through: null, remainingDays: 20, strategyReturn: null, holdReturn: null, diff: null },
  ],
}

describe('L-087 跌停潮半仓前推记录', () => {
  it('没有冻结证据的判词不能在详情页展示', async () => {
    stub([() => json({ ...SAMPLE, state: { ...SAMPLE.state, exposureNext: 0.5, halfDaysLeft: 7 }, decision: { ...SAMPLE.current!, kind: 'first', date: '2031-05-06', verdict: '前推确认' } })])
    render(<LimitdownForwardRecord />)
    expect((await screen.findByRole('alert')).textContent).toContain('前推判定与冻结记录不符')
    expect(screen.queryByTestId('lab-limitdown-forward-decision')).toBeNull()
  })

  it('初始文件：还没有读数，满仓，写明判定时点', async () => {
    stub([() => json(INITIAL)])
    render(<LimitdownForwardRecord />)
    await waitFor(() => expect(screen.getByTestId('lab-limitdown-forward')).toBeTruthy())
    expect(screen.getByTestId('lab-limitdown-forward-latest').textContent).toContain('2026-12-01 起每个 A 股交易日收盘后记录一行')
    expect(screen.getByTestId('lab-limitdown-forward-position').textContent).toContain('满仓')
    expect(screen.getByTestId('lab-limitdown-forward-position').textContent).toContain('满 10 个时判定')
    expect(screen.queryByTestId('lab-limitdown-forward-events')).toBeNull()
  })

  it('有读数：显示最新跌停占比、是否处于半仓窗口、漏记日与逐次窗口表', async () => {
    stub([() => json(SAMPLE)])
    render(<LimitdownForwardRecord />)
    await waitFor(() => expect(screen.getByTestId('lab-limitdown-forward-events')).toBeTruthy())
    const latest = screen.getByTestId('lab-limitdown-forward-latest').textContent
    expect(latest).toContain('2027-02-04')
    expect(latest).toContain('7.12%')
    expect(latest).toContain('363')
    expect(latest).toContain('触发')
    expect(screen.getByTestId('lab-limitdown-forward-position').textContent).toContain('下一交易日收盘把仓位降到 50%')
    expect(screen.getByTestId('lab-limitdown-forward-missing').textContent).toContain('2026-12-02')
    expect(screen.getByTestId('lab-limitdown-forward-summary').textContent).toContain('不下结论')
    const rows = screen.getByTestId('lab-limitdown-forward-events').querySelectorAll('tbody tr')
    expect(rows.length).toBe(2)
    expect(rows[0].textContent).toContain('+1.90')
    expect(rows[0].textContent).toContain('已结束')
    expect(rows[1].textContent).toContain('进行中，还剩 20 个交易日')
  })

  it('半仓窗口中的剩余交易日', async () => {
    stub([() => json({ ...SAMPLE, state: { ...SAMPLE.state, exposureNext: 0.5, halfDaysLeft: 7 } })])
    render(<LimitdownForwardRecord />)
    await waitFor(() => expect(screen.getByTestId('lab-limitdown-forward-position')).toBeTruthy())
    expect(screen.getByTestId('lab-limitdown-forward-position').textContent).toContain('半仓窗口中')
    expect(screen.getByTestId('lab-limitdown-forward-position').textContent).toContain('还有 7 个交易日')
  })

  it('加载失败有提示，重试后恢复', async () => {
    const fn = stub([() => new Response('err', { status: 500 }), () => json(SAMPLE)])
    render(<LimitdownForwardRecord />)
    await waitFor(() => expect(screen.getByTestId('lab-limitdown-forward-error')).toBeTruthy())
    expect(screen.getByRole('alert').textContent).toContain('L-087 前推记录暂时取不到')
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await waitFor(() => expect(screen.getByTestId('lab-limitdown-forward-events')).toBeTruthy())
    expect(fn).toHaveBeenCalledTimes(2)
  })
})
