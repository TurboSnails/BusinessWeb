import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SectorMfForwardRecord, { type K2File } from './SectorMfForwardRecord'

import { monthly, through } from '../strategy-health/managedDecisions.fixtures'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function mockFile(response: Response): void {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))
}

const stat = (cum: number) => ({ cum, cagr: null, mdd: -0.01, sharpe: null })
const weights = {
  K2: { sec: 0.85, eq: 0, mf: 0.15, cash: 0 },
  K1: { sec: 0.85, eq: 0, mf: 0, cash: 0.15 },
  B: { sec: 0, eq: 0.85, mf: 0, cash: 0.15 },
}
const file: K2File = {
  readings: [
    {
      m: '2026-12', picks: ['XLE', 'XLK', 'XLB'], tier: 'lean-offense', tierStatus: 'official', w: 0.85,
      next: { t: '2027-01', picks: ['XLE', 'XLK', 'XLB'], ...weights },
    },
  ],
  months: [{
    t: '2027-01', tier: 'lean-offense', w: 0.85, picks: ['XLE', 'XLK', 'XLB'], weights,
    sleeve: { sec: -0.02, eq: -0.03, mf: 0.02, cash: 0.003 },
    net: { K2: -0.014, K1: -0.0166, B: -0.0251, H: -0.03 },
  }],
  summary: {
    months: 1,
    stats: { K2: stat(-0.014), K1: stat(-0.0166), B: stat(-0.0251), H: stat(-0.03) },
    judgement: { verdict: 'accumulating', first: null, final: null },
  },
}

describe('板块轮动 + 管理期货前推记录（L-141）', () => {
  it('有记录时显示最新入选板块、下月目标、判定进度和逐月收益', async () => {
    mockFile(new Response(JSON.stringify(file)))
    render(<SectorMfForwardRecord />)

    const latest = await screen.findByTestId('l141-latest')
    expect(latest.textContent).toContain('2026-12 月末')
    expect(latest.textContent).toContain('能源（XLE）、科技（XLK）、原材料（XLB）')
    expect(latest.textContent).toContain('v2.2 档位 偏进攻（股票 85%）')
    expect(latest.textContent).toContain('2027-01 目标：3 个板块合计 85%（各 28.3%）、管理期货 15%、现金 0%')
    expect(latest.textContent).toContain('现行是 SPY 85%、现金 15%')
    expect(screen.getByTestId('l141-progress').textContent).toContain('判定进度：1 / 36 个月（积累中）')

    const table = screen.getByTestId('l141-months')
    const row = within(table).getByRole('row', { name: /2027-01/ })
    expect(row.textContent).toContain('偏进攻')
    expect(row.textContent).toContain('XLE XLK XLB')
    expect(row.textContent).toContain('85% / 15%')
    expect(row.textContent).toContain('-1.40%')
    expect(row.textContent).toContain('-3.00%')
  })

  it('展示有完整月度证据的正式判词', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(through + 'T18:00:00Z'))
    mockFile(new Response(JSON.stringify(monthly('l077k2', 36, () => -0.01))))
    render(<SectorMfForwardRecord />)

    const progress = await screen.findByTestId('l141-progress')
    expect(progress.textContent).toContain('前推不成立')
    expect(progress.textContent).toContain('至 2029-12：对持有 SPY 年化差 -11.36 个百分点')
    expect(progress.textContent).toContain('主检验 不过')
    expect(progress.textContent).toContain('年化护栏 不过')
    expect(progress.textContent).toContain('次检验 不过')
  })

  it('月度收益缺行时隐藏正式判词', async () => {
    const judged: K2File = {
      ...file,
      summary: {
        ...file.summary!,
        months: 36,
        judgement: {
          verdict: 'rejected',
          first: { through: '2029-12', P1: true, P2: false, S1: false, verdict: 'rejected', gainH: 0.012, gainB: -0.015, dCagrH: -0.025, dMddH: -0.037 },
          final: null,
        },
      },
    }
    const complete = monthly('l077k2', 36, () => -0.01)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(through + 'T18:00:00Z'))
    mockFile(new Response(JSON.stringify({ ...complete, ...judged })))
    render(<SectorMfForwardRecord />)
    expect((await screen.findByRole('alert')).textContent).toContain('前推判定待核对')
    expect(screen.queryByTestId('l141-progress')).toBeNull()
  })

  it('还没有起点读数时说明何时写入', async () => {
    mockFile(new Response(JSON.stringify({ readings: [], months: [] })))
    render(<SectorMfForwardRecord />)
    const latest = await screen.findByTestId('l141-latest')
    expect(latest.textContent).toContain('起点读数（2026-12 月末）')
    expect(screen.queryByTestId('l141-months')).toBeNull()
  })

  it('文件取不到时提示', async () => {
    mockFile(new Response('oops', { status: 500 }))
    render(<SectorMfForwardRecord />)
    expect(await screen.findByRole('alert')).toBeTruthy()
  })
})
