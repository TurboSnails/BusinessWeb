import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import RefillShadowRecord, { type ShadowFile } from './RefillShadowRecord'

import { refill, through } from '../strategy-health/managedDecisions.fixtures'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function mockFile(response: Response): void {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))
}

const signal = { close: 7400.12, sma10: 7300, panicMax: 0.8667, ddMin6: -0.1162, fadeRatio: 0.62 }
const weights = (eq: number, mf: number) => ({ eq, mf, cash: Math.round((1 - eq - mf) * 100) / 100 })

const file: ShadowFile = {
  readings: [
    { m: '2026-10', phase: 'pre', ...signal, P: 0, D: 0, F: 0, T: 1, S: 0 },
    {
      m: '2026-11', phase: 'start', ...signal, P: 0, D: 0, F: 0, T: 1, S: 0, tier: 'lean-offense', tierStatus: 'official', w: 0.85,
      next: { t: '2026-12', refill: 0, refillFrom: null, R2: weights(0.85, 0.15), B: weights(0.85, 0), E1: weights(0.85, 0.15) },
    },
    {
      m: '2026-12', phase: 'forward', ...signal, P: 1, D: 1, F: 1, T: 1, S: 1, tier: 'neutral', tierStatus: 'official', w: 0.7,
      next: { t: '2027-01', refill: 1, refillFrom: '2026-12', R2: weights(1, 0), B: weights(0.7, 0), E1: weights(0.7, 0.15) },
    },
  ],
  months: [{
    t: '2026-12', tier: 'lean-offense', w: 0.85, refill: 0,
    weights: { R2: weights(0.85, 0.15), B: weights(0.85, 0), E1: weights(0.85, 0.15) },
    sleeve: { eq: 0.02, mf: -0.01, cash: 0.003 },
    net: { R2: 0.0155, B: 0.0175, E1: 0.0155, H: 0.02 },
  }],
  summary: {
    stats: {
      R2: { cum: 0.0155, cagr: null, mdd: 0, sharpe: null },
      B: { cum: 0.0175, cagr: null, mdd: 0, sharpe: null },
      E1: { cum: 0.0155, cagr: null, mdd: 0, sharpe: null },
      H: { cum: 0.02, cagr: null, mdd: 0, sharpe: null },
    },
    mf: { months: 1, verdict: 'accumulating' },
    refill: { segments: [], complete: 0, verdict: 'accumulating' },
  },
}

describe('谷底回补 + 管理期货前推影子记录（L-086）', () => {
  it('有记录时显示最新月末读数、下月目标、判定进度和逐月收益', async () => {
    mockFile(new Response(JSON.stringify(file)))
    render(<RefillShadowRecord />)

    const latest = await screen.findByTestId('refill-shadow-latest')
    expect(latest.textContent).toContain('2026-12 月末')
    expect(latest.textContent).toContain('v2.2 档位 中性（股票 70%）')
    expect(latest.textContent).toContain('恐慌 是（近 6 个月最高波动分位 86.7%）')
    expect(latest.textContent).toContain('2027-01：回补中（信号月 2026-12）')
    expect(latest.textContent).toContain('目标股票 100%、管理期货 0%、现金 0%')
    expect(screen.getByTestId('refill-shadow-progress').textContent).toContain('管理期货部分：1 / 36 个月（积累中）')

    const table = screen.getByTestId('refill-shadow-months')
    const row = within(table).getByRole('row', { name: /2026-12/ })
    expect(row.textContent).toContain('偏进攻')
    expect(row.textContent).toContain('85% / 15%')
    expect(row.textContent).toContain('+1.55%')
    expect(row.textContent).toContain('-1.00%')
    expect(within(table).getByText('累计（最大回撤）')).toBeTruthy()
  })

  it('展示有完整月度证据的正式判词', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(through + 'T18:00:00Z'))
    mockFile(new Response(JSON.stringify(refill([0, 2, 4], [], 36))))
    render(<RefillShadowRecord />)

    const progress = await screen.findByTestId('refill-shadow-progress')
    expect(progress.textContent).toContain('管理期货部分：36 / 36 个月（前推确认）')
    expect(progress.textContent).toContain('回补部分：已结束 3 / 3 段（前推确认）')
  })

  it('月度收益缺行时隐藏正式判词', async () => {
    const complete = refill([0, 2, 4], [], 36)
    const bad = { ...complete, months: complete.months.slice(0, 1) }
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(through + 'T18:00:00Z'))
    mockFile(new Response(JSON.stringify(bad)))
    render(<RefillShadowRecord />)

    expect((await screen.findByRole('alert')).textContent).toContain('前推判定待核对')
    expect(screen.queryByTestId('refill-shadow-progress')).toBeNull()
  })

  it('只有起点前读数时说明起点读数何时写入', async () => {
    mockFile(new Response(JSON.stringify({ readings: [file.readings[0]], months: [] })))
    render(<RefillShadowRecord />)

    const latest = await screen.findByTestId('refill-shadow-latest')
    expect(latest.textContent).toContain('起点读数（2026-11 月末）')
    expect(latest.textContent).toContain('起点前 1 个月（2026-10 至 2026-10）没有回补信号')
    expect(screen.queryByTestId('refill-shadow-months')).toBeNull()
  })

  it('文件还不存在时按空记录显示', async () => {
    mockFile(new Response(null, { status: 404 }))
    render(<RefillShadowRecord />)

    expect((await screen.findByTestId('refill-shadow-progress')).textContent).toContain('0 / 36 个月')
  })

  it('读取失败时给出提示', async () => {
    mockFile(new Response(null, { status: 500 }))
    render(<RefillShadowRecord />)

    expect((await screen.findByRole('alert')).textContent).toContain('影子记录暂时取不到')
  })
})
