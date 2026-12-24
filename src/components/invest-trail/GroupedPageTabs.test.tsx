import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import GroupedPageTabs from './GroupedPageTabs'
import KplTabs from '../../features/market-mood/KplTabs'
import ThsTabs from '../../features/ths-tabs/ThsTabs'
import JixingTabs from '../../features/jixing-tabs/JixingTabs'

afterEach(cleanup)

function Where(): JSX.Element {
  return <output data-testid="where">{useLocation().pathname}</output>
}
const at = (path: string, ui: JSX.Element) => render(<MemoryRouter initialEntries={[path]}>{ui}<Where /></MemoryRouter>)

describe('分组页签（开盘啦 / 同花顺 / 今天几星）', () => {
  it('子路由替换整个页面后键盘焦点跟随新页签，可以连续切换', () => {
    function RoutedTabs() {
      return <KplTabs key={useLocation().pathname} />
    }
    at('/market-mood/lhb', <RoutedTabs />)
    const first = screen.getByRole('tab', { name: '龙虎榜' })
    first.focus()
    fireEvent.keyDown(first, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: '持仓两融' }))
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: '龙虎榜' }))
  })
  it('开盘啦：分组按钮直接列出四组，14 个页签都在，当前页签选中且所在分组带「当前」标记', () => {
    at('/market-mood/lhb', <KplTabs />)
    const groups = within(screen.getByRole('group', { name: '开盘啦页签分组' })).getAllByRole('button')
    expect(groups.map(b => b.textContent)).toEqual(['盘面', '资金', '板块', '个股事件'])
    expect(groups.find(b => b.dataset.current !== undefined)?.textContent).toBe('资金')
    expect(screen.getAllByRole('tab')).toHaveLength(14)
    expect(screen.getAllByRole('tab').filter(t => t.tabIndex === 0).map(t => t.textContent)).toEqual(['龙虎榜'])
    expect(screen.getByRole('tab', { name: '龙虎榜' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getAllByRole('tab').filter(t => t.getAttribute('aria-selected') === 'true')).toHaveLength(1)
  })

  it('点另一组只翻看那一组，不跳页；当前分组的标记保留；换页后回到当前页所在分组', () => {
    at('/market-mood/lhb', <KplTabs />)
    const groups = within(screen.getByRole('group', { name: '开盘啦页签分组' }))
    fireEvent.click(groups.getByRole('button', { name: '个股事件' }))
    expect(screen.getByTestId('where').textContent).toBe('/market-mood/lhb')
    expect(groups.getByRole('button', { name: '个股事件' }).getAttribute('aria-pressed')).toBe('true')
    expect(groups.getByRole('button', { name: '资金' }).dataset.current).toBeDefined()
    const open = screen.getByRole('tab', { name: '财报避雷' }).parentElement!
    expect(open.dataset.open).toBeDefined()
    expect(screen.getAllByRole('tab').filter(t => t.tabIndex === 0).map(t => t.textContent)).toEqual(['个股'])
    fireEvent.click(screen.getByRole('tab', { name: '财报避雷' }))
    expect(screen.getByTestId('where').textContent).toBe('/market-mood/disclosure')
    expect(groups.getByRole('button', { name: '个股事件' }).dataset.current).toBeDefined()
    expect(groups.getByRole('button', { name: '资金' }).dataset.current).toBeUndefined()
  })

  it('组内方向键移动焦点并循环，Home / End 到组首尾', () => {
    at('/market-mood/funds', <KplTabs />)
    const funds = screen.getByRole('tab', { name: '资金' })
    funds.focus()
    fireEvent.keyDown(funds, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: '龙虎榜' }))
    expect(screen.getByTestId('where').textContent).toBe('/market-mood/lhb')
    expect(document.activeElement?.getAttribute('aria-selected')).toBe('true')
    fireEvent.keyDown(document.activeElement!, { key: 'End' })
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: '持仓两融' }))
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' })
    expect(document.activeElement).toBe(funds)
    fireEvent.keyDown(funds, { key: 'ArrowLeft' })
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: '持仓两融' }))
  })

  it('同花顺 8 个、今天几星 7 个页签齐全，当前项选中', () => {
    at('/ths-mood/etf', <ThsTabs />)
    expect(screen.getAllByRole('tab')).toHaveLength(8)
    expect(within(screen.getByRole('group', { name: '同花顺页签分组' })).getAllByRole('button').map(b => b.textContent)).toEqual(['盘面', '品种与资金', '选股'])
    expect(screen.getByRole('tab', { name: 'ETF资金' }).getAttribute('aria-selected')).toBe('true')
    cleanup()
    at('/jixing/map', <JixingTabs />)
    expect(screen.getAllByRole('tab')).toHaveLength(7)
    expect(screen.getByRole('tab', { name: '指数地图' }).getAttribute('aria-selected')).toBe('true')
    fireEvent.click(screen.getByRole('tab', { name: '牛熊信号板' }))
    expect(screen.getByTestId('where').textContent).toBe('/jixing/signals')
  })
})

describe('行情页签：同址不重复写历史', () => {
  function Probe(): JSX.Element {
    const l = useLocation()
    return <output data-testid="loc">{l.pathname}|{l.search}|{window.history.length}</output>
  }
  const mount = (entry: string) => render(
    <MemoryRouter initialEntries={['/x', entry]} initialIndex={1}>
      <Routes>
        <Route path="/market-mood/*" element={<><KplTabs /><Probe /></>} />
      </Routes>
    </MemoryRouter>,
  )
  const idx = () => screen.getByTestId('loc').textContent
  it('已选中项点击/回车（含尾部斜杠）不新增历史，返回仍回到上一条', () => {
    function Nav(): JSX.Element {
      const n = useNavigate()
      return <button onClick={() => n(-1)}>back</button>
    }
    render(
      <MemoryRouter initialEntries={['/x', '/market-mood/lhb/']} initialIndex={1}>
        <Routes>
          <Route path="/x" element={<output data-testid="x">x</output>} />
          <Route path="/market-mood/*" element={<><KplTabs /><Nav /></>} />
        </Routes>
      </MemoryRouter>,
    )
    const tab = screen.getByRole('tab', { name: '龙虎榜' })
    fireEvent.click(tab)
    fireEvent.click(tab, { detail: 0 })
    fireEvent.click(screen.getByText('back'))
    expect(screen.getByTestId('x')).toBeTruthy()
  })
  it('切到别的页签仍正常导航', () => {
    mount('/market-mood/lhb')
    fireEvent.click(screen.getByRole('tab', { name: '持仓两融' }))
    expect(idx()).toContain('/market-mood/')
    expect(screen.getByRole('tab', { name: '持仓两融' }).getAttribute('aria-selected')).not.toBeNull()
  })

  it('组里只有一个同名页签：点组名直接打开，不用再点第二行', () => {
    const onChange = vi.fn()
    const items = [{ id: 'all', label: '总览', group: '总览' }, { id: 'a', label: '价格', group: '需求' }, { id: 'b', label: '用量', group: '需求' }]
    const { container } = render(<GroupedPageTabs<string> label="维度" items={items} value="a" onChange={onChange} />)
    expect(container.querySelectorAll('.gtabs__set[data-solo]')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: '总览' }))
    expect(onChange).toHaveBeenCalledWith('all', expect.any(Boolean))
    onChange.mockClear()
    fireEvent.click(screen.getByRole('button', { name: '需求' }))
    expect(onChange).not.toHaveBeenCalled()
  })
})
