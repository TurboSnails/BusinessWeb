import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import Notes from './Notes'
import { NOTES } from '../data/notes'

afterEach(cleanup)
const renderAt = (path = '/notes') => render(<MemoryRouter initialEntries={[path]}><Notes /></MemoryRouter>)
const titles = () => within(screen.getByRole('region', { name: '笔记列表' })).getAllByRole('heading', { level: 4 }).map(h => h.textContent)

describe('Notes 列表', () => {
  it('跨类筛选后按时间展示，展开所有匹配也保持最新在前', () => {
    const { container } = renderAt('/notes?q=ETF&show=all')
    const dates = [...container.querySelectorAll('.notes-entry time')].map(t => t.textContent)
    expect(dates.length).toBeGreaterThan(12)
    expect(dates).toEqual([...dates].sort().reverse())
  })
  it('按日期倒序列出全部笔记，每篇有日期、摘要、标签，标题链接到详情', () => {
    renderAt()
    // 篇数与标题都从数据推导，新增笔记时不用再改这个测试
    const expected = [...NOTES].sort((a, b) => b.date.localeCompare(a.date)).map(note => note.title)
    // 默认按类分组，每类先列最近 3 篇，不再是一面 12 条的长墙
    const region = screen.getByRole('region', { name: '笔记列表' })
    const groupNames = within(region).getAllByRole('heading', { level: 3 }).map(h => h.firstChild?.textContent)
    expect(groupNames[0]).toBe('宽基 ETF')
    expect(titles().length).toBeLessThan(NOTES.length)
    for (const section of region.querySelectorAll('section.notes-group')) expect(section.querySelectorAll('li').length).toBeLessThanOrEqual(3)
    expect(screen.getByRole('button', { name: new RegExp(`显示全部笔记（另有 ${NOTES.length - titles().length} 篇）`) })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /显示全部笔记/ }))
    expect([...titles()].sort()).toEqual([...expected].sort())
    expect(screen.queryByRole('button', { name: /显示全部笔记/ })).toBeNull()
    const link = screen.getByRole('link', { name: /机器人行业研究/ })
    expect(link.getAttribute('href')).toBe('/notes/robotics-industry-research')
    expect(screen.getByText('2026-09-23')).toBeTruthy()
    expect(screen.getByText(/含完整报告/)).toBeTruthy()
  })

  it('按用途和基金代码组合筛选，类别切换清除不适用的标签', () => {
    renderAt('/notes?tag=行业研究')
    fireEvent.click(screen.getByRole('tab', { name: /宽基 ETF/ }))
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '159941' } })
    expect(titles()).toEqual([expect.stringContaining('纳指ETF广发')])
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('tab', { name: /行业报告/ }))
    expect(titles()).toHaveLength(NOTES.filter(n => n.tags.includes('行业研究')).length)
  })

  it('点击标签只显示带该标签的笔记，点「全部」清除筛选', () => {
    renderAt()
    fireEvent.click(screen.getByText('更多标签'))
    fireEvent.click(screen.getByRole('button', { name: /^行业研究 2$/ }))
    expect(titles()).toHaveLength(2)
    expect(screen.getByRole('button', { name: /^行业研究 2$/ }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^全部 ${NOTES.length}$`) }))
    expect(titles().length).toBeLessThan(NOTES.length)
    expect(screen.getByRole('button', { name: /^全部 \d+$/ }).getAttribute('aria-pressed')).toBe('true')
  })

  it('地址里的 ?tag= 直接生效；没有匹配时提示', () => {
    renderAt('/notes?tag=网格交易')
    expect(titles()).toEqual(['ETF网格交易总方案（含逐只绝对价格网格）'])
    cleanup()
    renderAt('/notes?tag=不存在')
    expect(screen.getByText('没有符合的笔记。')).toBeTruthy()
  })
})
