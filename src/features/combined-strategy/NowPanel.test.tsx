import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { OWNER_LINES } from '../investment-plan/ownerPortfolio'
import { OWNER_RESCORE } from '../investment-plan/ownerRescore'
import NowPanel, { ownerVerdict } from './NowPanel'
import { combinedStrategyFixture, combinedStrategyNoCellFixture } from './fixture'

afterEach(cleanup)

function wrap(ui: React.ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>)
}

describe('NowPanel', () => {
  it('指令最醒目，三件事与上限输入', () => {
    localStorage.removeItem('mp-equity-cap')
    wrap(<NowPanel data={combinedStrategyFixture()} />)
    const calculator = screen.getByRole('heading', { name: '换算股票比例' })
    for (const before of [screen.getByRole('heading', { name: '不用动，照原来的拿着' }), screen.getByText(/能看到结果/)])
      expect(before.compareDocumentPosition(calculator) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const title = screen.getByTestId('cs-instruction').textContent ?? ''
    expect(title).toContain('股票放约 85%')
    expect(title).toContain('你的上限 100%')
    expect(title).toContain('当前档位 85%')
    expect(title).toContain('本月不用调')
    expect(screen.getByTestId('mp-equity-cap-recommend').textContent).toBe('上限为什么建议 100%（不设上限）')
    expect(screen.getByTestId('cs-now-scope').textContent).toContain('这是按月调整的那部分钱里的股票比例')
    expect(within(screen.getByTestId('cs-now-scope')).getByRole('link', { name: '风险预算阶段' }).getAttribute('href')).toBe('/monitor?tab=method')
    expect(screen.getByTestId('cs-steps').textContent).toContain('10 月底定档为偏进攻')
    expect(screen.getByTestId('cs-step-仓位').querySelector('strong')?.textContent).toBe('仓位')
    expect(screen.getByTestId('cs-step-做法').textContent).toContain('比例变低，卖标普基金，钱转到货币基金')
    expect(screen.getByTestId('cs-step-下次定档').textContent).toContain('11 月 30 日')
    expect(screen.getByTestId('mp-equity-cap')).toBeTruthy()
    expect(screen.queryByTestId('cs-macro-chip')).toBeNull()
    expect(screen.queryByTestId('cs-now-cell')).toBeNull()
    expect(document.getElementById('cs-input-dates')?.contains(screen.getByTestId('cs-dates'))).toBe(true)
  })

  it('偏热时显示纪律与损失预期，不偏热时不显示', () => {
    wrap(<NowPanel data={combinedStrategyFixture()} />)
    const box = screen.getByTestId('cs-discipline')
    expect(box.textContent).toContain('按月调整的那部分钱大约跌 17%')
    expect(box.textContent).toContain('不融资')
    expect(within(box).getByRole('link', { name: '说明书第十章' }).getAttribute('href')).toBe('/invest/strategy/spec')
    cleanup()
    const mid = combinedStrategyFixture()
    wrap(<NowPanel data={{ ...mid, current: { ...mid.current, heat: 'mid' } }} />)
    expect(screen.queryByTestId('cs-discipline')).toBeNull()
  })

  it('换算卡：大号显示上限 × 档位，改上限即时更新；标题跟着变；月底提醒可选', () => {
    localStorage.removeItem('mp-equity-cap')
    wrap(<NowPanel data={combinedStrategyFixture()} watch={{ text: '11 月剩下 3 个交易日，标普均价如果低于 6,861 点，月底降一档到中性（股票 70%）。', gap: -0.047, close: false }} />)
    expect(screen.getByTestId('mp-equity-cap-implied').textContent).toContain('85')
    expect(screen.getByTestId('cs-instruction').textContent).toContain('约 85%')
    // 「为什么」里有 100 / 80 / 70 / 60 对照表，只有 100% 守住护栏
    const why = screen.getByTestId('cap-compare')
    expect(within(why).getAllByRole('row')).toHaveLength(1 + 4 + 1)
    expect(why.querySelector('tr.is-highlight th')?.textContent).toBe('100%')
    expect(within(why).getAllByText('守住')).toHaveLength(1)
    fireEvent.change(screen.getByLabelText('上限'), { target: { value: '70' } })
    expect(screen.getByTestId('mp-equity-cap-implied').textContent).toContain('60')
    expect(screen.getByTestId('cs-instruction').textContent).toContain('约 60%')
    expect(screen.getByRole('meter').getAttribute('value')).toBe('60')
    expect(screen.getByText('管理期货或现金 40%')).toBeTruthy()
    expect(screen.getByTestId('cs-instruction').textContent).toContain('你的上限 70%')
    expect(screen.getByTestId('mp-equity-cap-recommend').textContent).toBe('上限建议 100%（不设上限），为什么')
    expect(screen.getByRole('button', { name: '改回 100%' })).toBeTruthy()
    expect(screen.getByTestId('cs-now-watch').textContent).toContain('月底前留意')
    expect(screen.getByTestId('cs-now-tier').textContent).toBe('偏进攻 · 85%')
    localStorage.removeItem('mp-equity-cap')
    cleanup()
    wrap(<NowPanel data={combinedStrategyFixture()} />)
    expect(screen.queryByTestId('cs-now-watch')).toBeNull()
  })

  it('读数缺失时仍显示 instruction 与 steps', () => {
    wrap(<NowPanel data={combinedStrategyNoCellFixture()} />)
    expect(screen.getByTestId('cs-instruction').textContent).toContain('暂不给出仓位')
    expect(screen.getByTestId('cs-step-做法').textContent).toContain('雷达读数暂缺')
  })

  it('情况 3：大字按官方档，注明月底可能变为读数档', () => {
    localStorage.removeItem('mp-equity-cap')
    const mid = combinedStrategyFixture()
    const data = {
      ...mid,
      current: {
        ...mid.current,
        macroTier: 'lean-offense' as const,
        equityShare: 0.85,
        official: { month: '2026-10', tier: 'neutral' as const, previousTier: 'neutral' as const },
        instruction: '股票仓位先保持在你上限的 70%；按目前数据，月底可能变为 85%，等月底定档再调。',
      },
    }
    wrap(<NowPanel data={data} />)
    const title = screen.getByTestId('cs-instruction').textContent ?? ''
    expect(title).toContain('先保持约 70%')
    expect(title).toContain('官方档位 70%')
    expect(title).toContain('变为约 85%')
    expect(screen.getByTestId('mp-equity-cap-implied').textContent).toContain('70')
    expect(screen.getByTestId('mp-equity-cap-pending').textContent).toContain('月底可能变为约 85%')
    expect(screen.getByTestId('mp-equity-cap').textContent).toContain('官方档位 70%')
  })
})

it('历史读数不沿用当月均线提示，标明换算仅供回看', () => {
  wrap(<NowPanel data={combinedStrategyFixture()} outdated watch={{ close: true, text: '月底降档', gap: 0 }}/>)
  expect(screen.getByText('历史档位换算')).toBeTruthy()
  expect(screen.queryByTestId('cs-now-watch')).toBeNull()
  expect(screen.queryByText('按原档位持有')).toBeNull()
})

describe('你自己的持仓一行：读现组合的重算结果', () => {
  const withStatus = (real: 'pass' | 'fail' | 'guard', beta: 'pass' | 'fail' | 'guard') => ({
    ...OWNER_RESCORE,
    real: { ...OWNER_RESCORE.real, status: real },
    pureBeta: { ...OWNER_RESCORE.pureBeta, status: beta },
  })
  const row = (): string => screen.getByTestId('cs-now-plan-owner').textContent ?? ''

  it.each([
    ['pass', 'pass', '两种算法都过线'],
    ['fail', 'guard', '两种算法都不过线'],
    ['pass', 'fail', '按真实走势回测过线，去掉选股成分后不过线'],
    ['fail', 'pass', '按真实走势回测不过线'],
  ] as const)('%s + %s', (real, beta, want) => {
    expect(ownerVerdict(withStatus(real, beta))).toContain(want)
    wrap(<NowPanel data={combinedStrategyFixture()} owner={withStatus(real, beta)} />)
    expect(row()).toContain(want)
  })

  it('日期与 2008 级别读数取现组合，链接保留', () => {
    wrap(<NowPanel data={combinedStrategyFixture()} />)
    const gfc = OWNER_RESCORE.crises.find(c => c.id === 'gfc2008')!
    expect(row()).toContain(OWNER_RESCORE.pricesAsOf)
    expect(row()).toContain(`估计最深跌 ${Math.abs(gfc.mdd).toFixed(0)}%`)
    expect(within(screen.getByTestId('cs-now-plan-owner')).getByRole('link').getAttribute('href')).toBe('/invest/my-plan#ip-owner-objective-title')
  })

  it('持仓在重算后变过写明待重算，没变不提示', () => {
    wrap(<NowPanel data={combinedStrategyFixture()} owner={{ ...OWNER_RESCORE, holdings: { AVGO: 1 } }} />)
    expect(row()).toContain('待重算')
    cleanup()
    const holdings = Object.fromEntries(OWNER_LINES.map(l => [l.code, Number(l.shares)]))
    wrap(<NowPanel data={combinedStrategyFixture()} owner={{ ...OWNER_RESCORE, holdings }} />)
    expect(row()).not.toContain('待重算')
  })
})

it('一月未正式冻结时，换算卡不显示月内预估比例', () => {
  const data = combinedStrategyFixture()
  data.current.official = { month: '2026-12', tier: null, previousTier: 'lean-offense' }
  data.current.instruction = '上月底正式档位待确认，暂不给出仓位。'
  data.current.macroTier = 'neutral'
  data.current.equityShare = 0.7
  wrap(<NowPanel data={data}/>)
  expect(screen.getByTestId('mp-equity-cap-implied').textContent).toBe('暂不换算')
  expect(screen.getByTestId('cs-now-tier').textContent).toContain('预估')
  expect(screen.queryByText('2026 年 12 月底定档')).toBeNull()
})
