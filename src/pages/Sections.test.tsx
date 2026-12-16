import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import InvestHub from './InvestHub'
import { INVEST_DESKS } from '../data/siteMap'

afterEach(cleanup)
const open = (url = '/invest') => render(<MemoryRouter initialEntries={[url]}><InvestHub /></MemoryRouter>)

describe('InvestHub', () => {
  it('默认先看我的持仓，个人规划工具收在最后', () => {
    const { container } = open()
    expect([...container.querySelectorAll('.ss-hero a')].map(a => a.getAttribute('href'))).toEqual(['/invest/my-plan', '/invest/strategy'])
    expect(container.querySelector('.ss-hero .ss-btn--primary')?.textContent).toContain('我的持仓')
    expect(container.querySelector('.inv-group a')?.getAttribute('href')).toBe('/invest/my-plan')
    expect(container.querySelector('.inv-group:last-child')?.id).toBe('invest-personal')
    const tools = container.querySelector('#invest-personal details') as HTMLDetailsElement
    expect(tools.open).toBe(false)
    fireEvent.click(tools.querySelector('summary')!)
    expect(tools.open).toBe(true)
    expect(within(tools).getByText('本机计划')).toBeTruthy()
    expect(within(tools).getByText('财富自由计算器')).toBeTruthy()
    expect(screen.queryByText('因子实验室')).toBeNull()
  })

  it('切换八项任务可到达每个入口，包含静态工具和带查询参数的页签', () => {
    const { container } = open()
    const nav = within(screen.getByRole('navigation', { name: '投资分类' }))
    for (const desk of INVEST_DESKS) {
      fireEvent.click(nav.getByRole('link', { name: desk.title }))
      for (const group of desk.groups) {
        const section = container.querySelector('#invest-' + group.id)!
        expect([...section.querySelectorAll('a')].map(a => a.getAttribute('href'))).toEqual(group.links.map(l => l.path))
      }
    }
  })

  it('旧的面包屑能定位，搜索跨分类，清空后回到原分类', () => {
    const { container } = open('/invest#invest-verify')
    expect(container.querySelector('#invest-verify')).toBeTruthy()
    const input = screen.getByRole('searchbox')
    fireEvent.change(input, { target: { value: 'gzgzt' } })
    expect(screen.getByText('估值工作台').closest('a')?.getAttribute('href')).toBe('/valuation')
    fireEvent.change(input, { target: { value: 'zz-not-found' } })
    expect(screen.getByRole('status').textContent).toContain('没有找到')
    fireEvent.click(screen.getByRole('button', { name: '清空搜索' }))
    expect(container.querySelector('#invest-verify')).toBeTruthy()
  })
})

it('个人规划的旧锚点会展开工具，搜索仍能直达本机计划', () => {
  const { container } = open('/invest#invest-personal')
  expect(container.querySelector('#invest-personal details[open]')).toBeTruthy()
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '本机计划' } })
  expect(screen.getByText('本机计划').closest('a')?.getAttribute('href')).toBe('/invest/my-plan?view=local')
})
