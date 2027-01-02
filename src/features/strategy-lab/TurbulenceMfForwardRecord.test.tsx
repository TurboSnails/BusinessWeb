import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import TurbulenceMfForwardRecord, { type TurbFile } from './TurbulenceMfForwardRecord'

import { monthly, through } from '../strategy-health/managedDecisions.fixtures'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function mockFile(response: Response): void {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))
}

const stat = (cum: number) => ({ cum, cagr: null, mdd: -0.01, sharpe: null })
const file: TurbFile = {
  readings: [
    {
      m: '2026-12', d: 3.1234, threshold: 1.9, nD: 216, turbulent: 1, tier: 'lean-offense', tierStatus: 'official', w: 0.85,
      next: { t: '2027-01', X4: { eq: 0.425, mf: 0.425, cash: 0.15 }, B: { eq: 0.85, mf: 0, cash: 0.15 }, C2: { eq: 0.425, mf: 0, cash: 0.575 } },
    },
  ],
  months: [{
    t: '2027-01', tier: 'lean-offense', w: 0.85, turbulent: 1,
    weights: { X4: { eq: 0.425, mf: 0.425, cash: 0.15 }, B: { eq: 0.85, mf: 0, cash: 0.15 }, C2: { eq: 0.425, mf: 0, cash: 0.575 } },
    sleeve: { eq: -0.03, mf: 0.02, cash: 0.003 },
    net: { X4: -0.0039, B: -0.0251, C2: -0.0110, H: -0.03 },
  }],
  summary: {
    months: 1,
    turbulentMonths: 1,
    stats: { X4: stat(-0.0039), B: stat(-0.0251), C2: stat(-0.011), H: stat(-0.03), Bs: stat(-0.011) },
    judgement: { verdict: 'accumulating', first: null, final: null },
  },
}

describe('湍流减半放管理期货前推记录（L-138）', () => {
  it('有记录时显示最新湍流读数、下月目标、判定进度和逐月收益', async () => {
    mockFile(new Response(JSON.stringify(file)))
    render(<TurbulenceMfForwardRecord />)

    const latest = await screen.findByTestId('turb-mf-latest')
    expect(latest.textContent).toContain('2026-12 月末')
    expect(latest.textContent).toContain('板块湍流读数 3.12')
    expect(latest.textContent).toContain('湍流；v2.2 档位 偏进攻（股票 85%）')
    expect(latest.textContent).toContain('2027-01 目标：SPY 42.5%、管理期货 42.5%、现金 15%（现行是 SPY 85%）')
    expect(screen.getByTestId('turb-mf-progress').textContent).toContain('判定进度：1 / 36 个月（积累中）；其中湍流 1 个月')

    const table = screen.getByTestId('turb-mf-months')
    const row = within(table).getByRole('row', { name: /2027-01/ })
    expect(row.textContent).toContain('偏进攻')
    expect(row.textContent).toContain('42.5% / 42.5%')
    expect(row.textContent).toContain('-0.39%')
    expect(row.textContent).toContain('-2.51%')
  })

  it('展示有完整月度证据的正式判词', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(through + 'T18:00:00Z'))
    mockFile(new Response(JSON.stringify(monthly('turbMf', 36, () => 0.001))))
    render(<TurbulenceMfForwardRecord />)

    const progress = await screen.findByTestId('turb-mf-progress')
    expect(progress.textContent).toContain('不确定（继续到 60 个月）')
    expect(progress.textContent).toContain('至 2029-12：回撤比现行浅 0.00 个百分点（D1 不过）')
    expect(progress.textContent).toContain('D2 过')
    expect(progress.textContent).toContain('D3 过')
  })

  it('月度收益缺行时隐藏正式判词', async () => {
    const judged: TurbFile = {
      ...file,
      summary: {
        ...file.summary!,
        months: 36,
        judgement: { verdict: 'uncertain', first: { through: '2029-12', D1: false, D2: true, D3: true, verdict: 'uncertain', dCagr: 0.004, dMdd: 0.012 }, final: null },
      },
    }
    const complete = monthly('turbMf', 36, () => 0.001)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(through + 'T18:00:00Z'))
    mockFile(new Response(JSON.stringify({ ...complete, ...judged })))
    render(<TurbulenceMfForwardRecord />)
    expect((await screen.findByRole('alert')).textContent).toContain('前推判定待核对')
    expect(screen.queryByTestId('turb-mf-progress')).toBeNull()
  })

  it('还没有起点读数时说明何时写入', async () => {
    mockFile(new Response(JSON.stringify({ readings: [], months: [] })))
    render(<TurbulenceMfForwardRecord />)
    const latest = await screen.findByTestId('turb-mf-latest')
    expect(latest.textContent).toContain('起点读数（2026-12 月末）')
    expect(screen.queryByTestId('turb-mf-months')).toBeNull()
  })

  it('文件取不到时提示', async () => {
    mockFile(new Response('oops', { status: 500 }))
    render(<TurbulenceMfForwardRecord />)
    expect(await screen.findByRole('alert')).toBeTruthy()
  })
})
