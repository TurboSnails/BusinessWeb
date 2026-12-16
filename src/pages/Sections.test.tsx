import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import InvestHub from './InvestHub'
import { INVEST_DESKS } from '../data/siteMap'

afterEach(cleanup)
const open = (url = '/invest') => render(<MemoryRouter initialEntries={[url]}><InvestHub /></MemoryRouter>)

describe('InvestHub', () => {
  it('默认展示计划与组合，个人计划和作者持仓分开标明', () => {
    const { container } = open()
    expect([...container.querySelectorAll('.ss-hero a')].map(a => a.getAttribute('href'))).toEqual(['/invest/my-plan?view=local', '/invest/strategy'])
    expect(screen.getByText('个人计划')).toBeTruthy()
    expect(screen.getByText('作者公开组合')).toBeTruthy()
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
