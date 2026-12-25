import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { SEARCHABLE_PAGES } from '../data/siteMap'
import Directory from './Directory'

afterEach(cleanup)
function openDirectory(url = '/directory') {
  render(<MemoryRouter initialEntries={[url]}><Directory /></MemoryRouter>)
  return within(screen.getByRole('navigation', { name: '目录结果' }))
}

describe('全站目录', () => {
  it('每个登记入口只列一次，保留独立工具和查询串，标出访问条件', () => {
    const list = openDirectory()
    const paths = list.getAllByRole('link').map(a => a.getAttribute('href'))
    const first = within(list.getByRole('region', { name: '持仓与风控' })).getAllByRole('link')[0]
    expect(first.textContent).toBe('第一次来？先用 5 分钟看看自己适合哪条投资路线')
    expect(first.getAttribute('href')).toBe('/invest/start')
    expect(paths.sort()).toEqual(SEARCHABLE_PAGES.map(p => p.path).filter(p => p !== '/directory').sort())
    expect(list.getByRole('link', { name: /知识图谱.*访问码/ })).toBeTruthy()
    expect(list.getByRole('link', { name: /全站蒲公英.*地图/ })).toBeTruthy()
  })
  it('可以按分类、关键词和拼音筛选，保留深链并可清空', () => {
    const list = openDirectory('/directory?section=funds')
    expect(list.queryByText('公司研究')).toBeNull()
    expect(list.getByText('伯格预期收益').closest('a')?.getAttribute('href')).toBe('/invest/index-valuation?tab=bogle')
    const box = screen.getByRole('searchbox')
    fireEvent.change(box, { target: { value: '不存在的页面' } })
    expect(list.queryAllByRole('link')).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: '清空筛选' }))
    fireEvent.change(box, { target: { value: 'gsyj' } })
    expect(list.getByRole('link', { name: '公司研究' }).getAttribute('href')).toBe('/research-notes')
    fireEvent.click(screen.getByRole('button', { name: 'AI实验室' }))
    expect(list.queryByText('公司研究')).toBeNull()
  })
  it('八个投资工作区各有一个目录分类，旧 section=tools / follow 落到公司研究，旧页名可搜', () => {
    openDirectory()
    const filters = within(screen.getByRole('group', { name: '按用途筛选' }))
    for (const name of ['持仓与风控', '公司研究', '产业链', '热门题材', '短线题材', '市场观察', '指数与基金', '策略验证', '方法与档案']) expect(filters.getByRole('button', { name })).toBeTruthy()
    cleanup()
    const legacy = openDirectory('/directory?section=follow')
    expect(legacy.getByText('候选池')).toBeTruthy()
    expect(legacy.getByText('DCF 计算器')).toBeTruthy()
    expect(legacy.queryByText('观察盘')).toBeNull()
    cleanup()
    const old = openDirectory('/directory?q=顶级投资人')
    expect(old.getAllByRole('link').some(a => a.getAttribute('href') === '/invest/macro-masters')).toBe(true)
  })
})
