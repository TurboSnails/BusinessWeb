import React from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { erpRecord } from '../strategy-health/erpRsrsDecision.fixtures'
import ErpRsrsForwardRecord, { monthlyReturns, type ErpRsrsForwardFile } from './ErpRsrsForwardRecord'

// 线上文件会被工作流不断追加；这里保留它的元数据、把记录部分清空，模拟初始文件。
const FILE = JSON.parse(readFileSync(resolve(__dirname, '../../../public/data/erp-rsrs-forward/l140.json'), 'utf8'))
const INITIAL = JSON.stringify({
  ...FILE, days: [], erp: [], nav: { dates: [], E9: [], RSRS: [], HOLD: [], K: [] }, summary: null, current: null, decision: null,
  state: { ...FILE.state, ...FILE.warmupState, asOf: FILE.warmupState.date, fromWarmup: true, positionNext: FILE.warmupState.signal, positionAfter: null },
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
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const stat = (total: number, mdd: number) => ({ total, annual: null, maxDrawdown: mdd })
const SAMPLE: ErpRsrsForwardFile = {
  basePoint: '2026-12-07',
  days: [
    ['2026-12-07', 4050, 4000, 4020, 6050, 1.01, 0.9, -0.3, 0, '2026-11', -0.13, 0, 0, ['base']],
    ['2026-12-31', 4150, 4100, 4120, 6200, 1.02, 0.92, 0.75, 1, '2026-12', 1.12, 1, 1, ['late']],
    ['2027-01-04', 4180, 4120, 4170, 6260, 1.03, 0.93, 0.8, 1, '2026-12', 1.12, 1, 1, []],
  ],
  erp: [{ month: '2026-12', decisionDate: '2026-12-31', z: 1.12, cheap: 1, status: 'ok' }],
  nav: { dates: ['2026-12-07', '2026-12-31', '2027-01-04'], E9: [1, 0.999, 1.008], RSRS: [1, 0.999, 1.008], HOLD: [1, 1.0248, 1.0347], K: [1, 1.01, 1.02] },
  summary: {
    from: '2026-12-07', through: '2027-01-04', tradingDays: 2, months: 0,
    strategies: { E9: stat(0.008, -0.001), RSRS: stat(0.008, -0.001), HOLD: stat(0.0347, 0), K: stat(0.02, 0) },
    avgPosition: 0.5, trades: 1, cheapDays: 2, lateRows: 1, erpMissingMonths: 0,
  },
  current: { bigDrop: false, D1: false, D2: true, D3: false, fails: false, verdict: '不确定' },
  decision: null,
  state: { asOf: '2027-01-04', fromWarmup: false, score: 0.8, rsrs: 1, erpMonth: '2026-12', erpZ: 1.12, cheap: 1, signal: 1, positionNext: 1, positionAfter: 1 },
}

describe('L-140 ERP + RSRS 前推记录', () => {
  it('复算吻合的首判和以后新增的当前读数分开展示', async () => {
    const file = erpRecord('2029-12-10')
    vi.useFakeTimers({toFake:['Date']})
    vi.setSystemTime(new Date(file.asOf + 'T12:00Z'))
    stub([() => json(file)])
    render(<ErpRsrsForwardRecord />)
    expect((await screen.findByTestId('lab-erp-rsrs-forward-decision')).textContent).toContain('第一次判定（2029-12-07）：前推不成立')
    expect(screen.getByTestId('lab-erp-rsrs-forward-summary').textContent).toContain('判定以冻结日为准')
  })

  it('没有冻结证据的判词不能在详情页展示', async () => {
    stub([() => json({ ...SAMPLE, decision: { kind: 'first', date: '2029-12-07', verdict: '前推不成立' } })])
    render(<ErpRsrsForwardRecord />)
    expect((await screen.findByRole('alert')).textContent).toContain('前推判定与冻结记录不符')
    expect(screen.queryByTestId('lab-erp-rsrs-forward-decision')).toBeNull()
  })

  it('初始文件：还没有前推读数，显示冻结起点与判定时点', async () => {
    stub([() => json(INITIAL)])
    render(<ErpRsrsForwardRecord />)
    await waitFor(() => expect(screen.getByTestId('lab-erp-rsrs-forward')).toBeTruthy())
    const latest = screen.getByTestId('lab-erp-rsrs-forward-latest').textContent ?? ''
    expect(latest).toContain('2026-12-07 起每个 A 股交易日收盘后记录一行')
    expect(latest).toContain('2026-12-04')
    expect(latest).toContain('空仓')
    expect(screen.getByTestId('lab-erp-rsrs-forward-position').textContent).toContain('2029-12-07')
    expect(screen.queryByTestId('lab-erp-rsrs-forward-summary')).toBeNull()
    expect(screen.queryByTestId('lab-erp-rsrs-forward-months')).toBeNull()
  })

  it('有记录：显示最新信号、持仓、迟写日、汇总读数与逐月收益', async () => {
    stub([() => json(SAMPLE)])
    render(<ErpRsrsForwardRecord />)
    await waitFor(() => expect(screen.getByTestId('lab-erp-rsrs-forward-latest')).toBeTruthy())
    const latest = screen.getByTestId('lab-erp-rsrs-forward-latest').textContent ?? ''
    expect(latest).toContain('2027-01-04')
    expect(latest).toContain('便宜，满仓')
    expect(screen.getByTestId('lab-erp-rsrs-forward-flags').textContent).toContain('2026-12-31')
    const summary = screen.getByTestId('lab-erp-rsrs-forward-summary').textContent ?? ''
    expect(summary).toContain('单独 RSRS')
    expect(summary).toContain('同平均仓位（50%）')
    expect(summary).toContain('未到判定时点')
    const rows = screen.getByTestId('lab-erp-rsrs-forward-months').querySelectorAll('tbody tr')
    expect(rows.length).toBe(2)
    expect(rows[0].textContent).toContain('2027-01')
  })

  it('逐月收益按月末净值点计算', () => {
    const m = monthlyReturns(SAMPLE.nav)
    expect(m.map(x => x.month)).toEqual(['2026-12', '2027-01'])
    expect(m[0].HOLD).toBeCloseTo(0.0248, 10)
    expect(m[1].E9).toBeCloseTo(1.008 / 0.999 - 1, 10)
  })

  it('读取失败可重试', async () => {
    const fn = stub([() => new Response('x', { status: 500 }), () => json(SAMPLE)])
    render(<ErpRsrsForwardRecord />)
    await waitFor(() => expect(screen.getByTestId('lab-erp-rsrs-forward-error')).toBeTruthy())
    fireEvent.click(screen.getByRole('button'))
    await waitFor(() => expect(screen.getByTestId('lab-erp-rsrs-forward-latest')).toBeTruthy())
    expect(fn).toHaveBeenCalledTimes(2)
  })
})
