import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { BoardLadder, MarketOverview, Rankings, SectorFlows } from './Panels'
import { dailySnapshot } from './fixtures'

afterEach(cleanup)

describe('DailyAnalysis panels 缺源/旧值门禁', () => {
  it('指数源不可用或日期不一致时不把旧指数/成交额当成当日有效值', () => {
    const data = dailySnapshot('2026-12-17')
    data.sources.find(source => source.id === 'indices')!.status = 'unavailable'
    data.metrics.volume = 12345
    data.indices[0] = { ...data.indices[0], date: '2026-12-16', price: 9999, change: 1.23 }
    render(<MarketOverview data={data} />)
    const region = screen.getByRole('region', { name: '市场概况' })
    expect(within(region).queryByText('9,999')).toBeNull()
    expect(region.textContent).toContain('—')
  })

  it('涨停源未就绪时即使有 ladder 载荷也不展示连板梯队', () => {
    const data = dailySnapshot()
    data.sources.find(source => source.id === 'limitUp')!.status = 'unavailable'
    expect(data.ladder.length).toBeGreaterThan(0)
    render(<BoardLadder data={data} />)
    expect(screen.getByText('连板数据暂不可用')).toBeTruthy()
    expect(screen.queryByText('新华传媒')).toBeNull()
  })

  it('榜单源 unavailable 或行日期不匹配时不展示残留行', () => {
    const data = dailySnapshot()
    data.sources.find(source => source.id === 'amountRank')!.status = 'unavailable'
    data.rankings.amount[0] = { ...data.rankings.amount[0], date: '2026-10-09' }
    render(<Rankings data={data} />)
    expect(screen.getAllByText('榜单暂不可用')).toHaveLength(2)
    expect(screen.queryByText('中际旭创')).toBeNull()
  })

  it('session=previous 的 undated 资金流不展示，避免当成该交易日有效数据', () => {
    const data = dailySnapshot('2026-12-17')
    data.session = 'previous'
    expect(data.sources.find(source => source.id === 'flows')!.status).toBe('undated')
    expect(data.flows.inflow.length).toBeGreaterThan(0)
    render(<SectorFlows data={data} />)
    expect(screen.getByText('行业资金流暂不可用')).toBeTruthy()
    expect(screen.getByText(/采集日与交易日不一致/)).toBeTruthy()
    expect(screen.queryByText('银行')).toBeNull()
  })

  it('收盘快照的 undated 资金流仍可展示（同日采集，日期未核验）', () => {
    const data = dailySnapshot('2026-12-17')
    data.session = 'closed'
    render(<SectorFlows data={data} />)
    expect(screen.getByText('银行')).toBeTruthy()
  })
})
