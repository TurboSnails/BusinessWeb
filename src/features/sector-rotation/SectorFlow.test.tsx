import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SectorFlow from './SectorFlow'
import { flowFixture } from './flowModel.test'

const stub = (body: unknown, ok = true) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok, status: ok ? 200 : 500, json: async () => body })))

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('板块轮动 · 资金流向', () => {
  it('净流入、净流出两张排行，带占成交额；点板块名切换资金趋势', async () => {
    stub(flowFixture())
    render(<SectorFlow />)
    const [inflow] = await screen.findAllByRole('region', { name: /净流入排行/ })
    expect(within(inflow).getAllByRole('row').map(r => r.textContent)).toEqual([
      expect.stringContaining('占成交额'), expect.stringContaining('1软件20.00 亿+10.00%'), expect.stringContaining('小板块'),
    ])
    expect(within(inflow).getByText('拓尔思')).toBeTruthy()
    const [outflow] = screen.getAllByRole('region', { name: /净流出排行/ })
    expect(within(outflow).getByText('8.00 亿')).toBeTruthy()
    expect(within(outflow).getByText('流出 3 天')).toBeTruthy()
    expect(screen.getByRole('heading', { name: '资金趋势 · 软件' })).toBeTruthy()
    fireEvent.click(within(outflow).getByRole('button', { name: /银行/ }))
    expect(screen.getByRole('heading', { name: '资金趋势 · 银行' })).toBeTruthy()
    expect(screen.getByRole('img', { name: '银行每日净流入' })).toBeTruthy()
    expect(screen.getAllByRole('region', { name: '板块资金排名趋势' }).length).toBeGreaterThan(0)
  })

  it('最上面是结论和「不用跟着买」，算法说明收在折叠里', async () => {
    stub(flowFixture())
    render(<SectorFlow />)
    const card = await screen.findByTestId('sector-flow-plain')
    expect(card.textContent).toContain('钱进得最多的行业是软件。')
    expect(card.textContent).toContain('第 1 名 软件多进了 20.00 亿')
    expect(card.textContent).not.toContain('银行')
    expect(card.textContent).toContain('不用跟着买。')
    expect(card.textContent).toContain('没有检验过能赚钱')
    expect(screen.getByText(/净流入 = 流入资金/).closest('details')!.open).toBe(false)
    fireEvent.click(within(screen.getByRole('group', { name: '板块分类' })).getByText('概念'))
    expect(card.textContent).toContain('钱进得最多的行业是软件。')
  })

  it('切换到 5 日区间与概念分类', async () => {
    stub(flowFixture())
    render(<SectorFlow />)
    await screen.findAllByRole('region', { name: /净流入排行/ })
    fireEvent.click(within(screen.getByRole('group', { name: '统计区间' })).getByText('5 日'))
    expect(screen.getByRole('heading', { name: /净流入排行 · 近 5 个交易日/ })).toBeTruthy()
    fireEvent.click(within(screen.getByRole('group', { name: '板块分类' })).getByText('概念'))
    expect(screen.getByRole('heading', { name: '资金趋势 · 机器人' })).toBeTruthy()
  })

  it('格式不对时显示读取失败，不出排行', async () => {
    stub({ asOf: 'x' })
    render(<SectorFlow />)
    expect(await screen.findByText(/板块资金数据现在拿不到/)).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
  })
})
