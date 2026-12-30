import React from 'react'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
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
  it('中文选词时保留原列表，提交后再筛选', () => {
    const list = openDirectory()
    const box = screen.getByRole('searchbox')
    fireEvent.compositionStart(box)
    fireEvent.change(box, { target: { value: 'gongsi' } })
    expect(list.getByText('伯格预期收益')).toBeTruthy()
    fireEvent.compositionEnd(box, { target: { value: '公司研究' } })
    expect(list.queryByText('伯格预期收益')).toBeNull()
    expect(list.getByText('公司研究')).toBeTruthy()
  })

  it('每个登记入口只列一次，保留独立工具和查询串，标出访问条件', () => {
    const list = openDirectory()
    const paths = list.getAllByRole('link').map(a => a.getAttribute('href'))
    const first = within(list.getByRole('region', { name: '方法与档案' })).getAllByRole('link')[0]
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
  it('可单独收起分类或收起全部，搜索时自动展开匹配的入口', () => {
    const list = openDirectory()
    const sections = list.getAllByRole('region')
    const entries = list.getAllByRole('link')
    expect(screen.getByRole('heading', { name: '全站目录', level: 1 })).toBeTruthy()
    expect(screen.getByText(`${sections.length} 个分类，${entries.length} 个入口`)).toBeTruthy()
    fireEvent.click(list.getByRole('button', { name: /选股估值/, expanded: true }))
    expect(list.queryByRole('link', { name: '候选池' })).toBeNull()
    expect(list.getByRole('link', { name: '指数估值' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '收起全部' }))
    expect(list.queryAllByRole('link')).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: '展开全部' }))
    expect(list.getAllByRole('link')).toHaveLength(entries.length)
    fireEvent.click(screen.getByRole('button', { name: '收起全部' }))
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'gsyj' } })
    expect(list.getByRole('link', { name: '公司研究' })).toBeTruthy()
  })

  it('当前分类无结果时可跨分类查看，保留关键词与各分类的匹配数', () => {
    const list = openDirectory('/directory?section=funds&q=gsyj')
    const filters = within(screen.getByRole('group', { name: '按用途筛选' }))
    expect(filters.getByRole('button', { name: '指数基金', pressed: true }).textContent).toContain('0')
    expect(filters.getByRole('button', { name: '选股估值' }).textContent).toContain('1')
    expect(list.queryAllByRole('link')).toHaveLength(0)
    fireEvent.click(list.getByRole('button', { name: /查看其他分类/ }))
    expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe('gsyj')
    expect(list.getByRole('link', { name: '公司研究' }).getAttribute('href')).toBe('/research-notes')
    expect(filters.getByRole('button', { name: '全部分类', pressed: true })).toBeTruthy()
  })

  it('分类菜单可用键盘取消，也可选择分类，清除关键词不会重置分类', () => {
    const list = openDirectory('/directory?q=gsyj')
    const choose = screen.getByRole('button', { name: /选择分类/ })
    choose.focus()
    fireEvent.click(choose)
    expect(screen.getByRole('dialog', { name: '选择分类' })).toBeTruthy()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(document.activeElement).toBe(choose)
    fireEvent.click(choose)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '选股估值' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(list.queryByRole('link', { name: '候选池' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '清除搜索' }))
    expect(document.activeElement).toBe(screen.getByRole('searchbox'))
    expect(list.getByRole('link', { name: '候选池' })).toBeTruthy()
    expect(list.getAllByRole('region')).toHaveLength(1)
  })

  it('连续选择分类和输入拼音时保留两项条件', () => {
    const list = openDirectory()
    const box = screen.getByRole('searchbox') as HTMLInputElement
    const category = screen.getByRole('button', { name: '指数基金' })
    act(() => {
      fireEvent.click(category)
      fireEvent.change(box, { target: { value: 'bgqyys' } })
    })
    expect(category.getAttribute('aria-pressed')).toBe('true')
    expect(box.value).toBe('bgqyys')
    expect(list.getByRole('link', { name: '伯格预期收益' }).getAttribute('href')).toBe('/invest/index-valuation?tab=bogle')
  })

  it('投资工作区各有一个目录分类，旧 section=tools / follow 落到公司研究，旧页名可搜', () => {
    openDirectory()
    const filters = within(screen.getByRole('group', { name: '按用途筛选' }))
    for (const name of ['今日决策', '我的持仓', '选择策略', '市场动态', '短线复盘', '选股估值', '题材跟踪', '指数基金', '回测验证', '方法与档案']) expect(filters.getByRole('button', { name })).toBeTruthy()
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
