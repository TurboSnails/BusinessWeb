import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { DataTable, matchSymbol, nextSort, sortRows, type Col } from './DataTable'
import { PanelGuide } from './PanelGuide'

interface Row { symbol: string; name: string; change: number | null }
const rows: Row[] = [
  { symbol: 'AAA', name: 'Alpha Corp', change: 1.5 },
  { symbol: 'BRK.B', name: '伯克希尔', change: null },
  { symbol: 'CCC', name: 'Charlie Inc', change: -3 },
  { symbol: 'DDD', name: 'Delta Ltd', change: 7 },
]
const cols: Col<Row>[] = [
  { id: 'symbol', head: '代码', sortValue: row => row.symbol, render: row => row.symbol },
  { id: 'change', head: '涨跌幅', num: true, hint: '相对上一交易日收盘的涨跌。', sortValue: row => row.change, render: row => (row.change === null ? '—' : String(row.change)) },
  { id: 'name', head: '名称', render: row => row.name },
]
const order = (): string[] => within(screen.getByRole('table')).getAllByRole('row').slice(1).map(row => within(row).getByRole('rowheader').textContent ?? '')

afterEach(cleanup)

describe('排序与匹配工具', () => {
  it('sortRows：缺值不论升降都排最后，同值保持原顺序', () => {
    expect(sortRows(rows, row => row.change, 'desc').map(row => row.symbol)).toEqual(['DDD', 'AAA', 'CCC', 'BRK.B'])
    expect(sortRows(rows, row => row.change, 'asc').map(row => row.symbol)).toEqual(['CCC', 'AAA', 'DDD', 'BRK.B'])
  })

  it('nextSort：首次按默认方向，再点反向，第三次恢复默认顺序', () => {
    expect(nextSort(null, 'change', 'desc')).toEqual({ id: 'change', dir: 'desc' })
    expect(nextSort({ id: 'change', dir: 'desc' }, 'change', 'desc')).toEqual({ id: 'change', dir: 'asc' })
    expect(nextSort({ id: 'change', dir: 'asc' }, 'change', 'desc')).toBeNull()
    expect(nextSort({ id: 'change', dir: 'asc' }, 'symbol', 'asc')).toEqual({ id: 'symbol', dir: 'asc' })
  })

  it('matchSymbol：代码前缀、类别股写法统一；名称至少 2 个字符或中文才比较', () => {
    expect(matchSymbol('BRK.B', null, 'brk-b')).toBe(true)
    expect(matchSymbol('AAPL', 'Apple Inc', 'aa')).toBe(true)
    expect(matchSymbol('MSFT', 'Microsoft', 'i')).toBe(false)
    expect(matchSymbol('MSFT', 'Microsoft', 'micro')).toBe(true)
    expect(matchSymbol('BRK.B', '伯克希尔', '伯')).toBe(true)
  })
})

describe('DataTable', () => {
  it('表头按钮排序并更新 aria-sort 与状态说明，第三次点击恢复默认顺序', () => {
    render(<DataTable rows={rows} cols={cols} rowKey={row => row.symbol} caption="测试表" defaultOrder="按原排名" />)
    expect(order()).toEqual(['AAA', 'BRK.B', 'CCC', 'DDD'])
    expect(screen.getByText('默认按原排名')).toBeTruthy()
    const header = screen.getByRole('columnheader', { name: /涨跌幅/ })
    expect(header.getAttribute('aria-sort')).toBe('none')
    expect(header.getAttribute('title')).toBe('相对上一交易日收盘的涨跌。')
    const button = within(header).getByRole('button')
    fireEvent.click(button)
    expect(header.getAttribute('aria-sort')).toBe('descending')
    expect(order()).toEqual(['DDD', 'AAA', 'CCC', 'BRK.B'])
    expect(screen.getByText('当前按「涨跌幅」从高到低')).toBeTruthy()
    fireEvent.click(button)
    expect(header.getAttribute('aria-sort')).toBe('ascending')
    expect(order()).toEqual(['CCC', 'AAA', 'DDD', 'BRK.B'])
    fireEvent.click(button)
    expect(header.getAttribute('aria-sort')).toBe('none')
    expect(order()).toEqual(['AAA', 'BRK.B', 'CCC', 'DDD'])
    // 没有 sortValue 的列不出现排序按钮
    expect(within(screen.getByRole('columnheader', { name: '名称' })).queryByRole('button')).toBeNull()
  })

  it('「恢复默认顺序」按钮与表头说明', () => {
    render(<DataTable rows={rows} cols={cols} rowKey={row => row.symbol} caption="测试表" defaultOrder="按原排名" />)
    fireEvent.click(within(screen.getByRole('columnheader', { name: /代码/ })).getByRole('button'))
    fireEvent.click(within(screen.getByRole('columnheader', { name: /代码/ })).getByRole('button'))
    expect(order()[0]).toBe('DDD')
    fireEvent.click(screen.getByRole('button', { name: '恢复默认顺序' }))
    expect(order()[0]).toBe('AAA')
    expect(screen.getByText('表头是什么意思？')).toBeTruthy()
    expect(screen.getByText('相对上一交易日收盘的涨跌。', { selector: 'dd' })).toBeTruthy()
  })

  it('按代码 / 名称筛选，显示筛出行数；无结果时可清空', () => {
    render(<DataTable rows={rows} cols={cols} rowKey={row => row.symbol} caption="测试表" defaultOrder="按原排名"
      search={{ placeholder: '筛选代码', match: (row, q) => matchSymbol(row.symbol, row.name, q) }} />)
    const box = screen.getByRole('searchbox')
    fireEvent.change(box, { target: { value: 'delta' } })
    expect(order()).toEqual(['DDD'])
    expect(screen.getByText(/筛出 1 \/ 4 行/)).toBeTruthy()
    fireEvent.change(box, { target: { value: 'zzz' } })
    expect(screen.queryByRole('table')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '清空筛选' }))
    expect(order()).toHaveLength(4)
  })

  it('行多时分批显示，可再显示或全部显示；固定行不参与排序', () => {
    const many = Array.from({ length: 25 }, (_, i) => ({ symbol: `S${String(i).padStart(2, '0')}`, name: `Name ${i}`, change: i }))
    render(<DataTable rows={many} cols={cols} rowKey={row => row.symbol} caption="测试表" defaultOrder="按原排名" pageSize={10}
      pinned={[{ symbol: 'SPY', name: '对照', change: -99 }]} />)
    expect(order()).toHaveLength(11)
    expect(order()[0]).toBe('SPY')
    fireEvent.click(within(screen.getByRole('columnheader', { name: /涨跌幅/ })).getByRole('button'))
    expect(order().slice(0, 2)).toEqual(['SPY', 'S24'])
    fireEvent.click(screen.getByRole('button', { name: '再显示 10 行' }))
    expect(order()).toHaveLength(21)
    fireEvent.click(screen.getByRole('button', { name: /全部显示（共 25 行）/ }))
    expect(order()).toHaveLength(26)
    expect(screen.queryByRole('button', { name: /再显示/ })).toBeNull()
  })
})

describe('PanelGuide', () => {
  it('三句白话说明与折叠的名词解释', () => {
    render(<PanelGuide what="是什么" how="怎么看" watch="注意事项" terms={[['暗池', '交易所之外的撮合平台']]} />)
    const note = screen.getByRole('note', { name: '新手说明' })
    expect(within(note).getByText('这是什么')).toBeTruthy()
    expect(within(note).getByText('怎么看', { selector: 'dt' })).toBeTruthy()
    expect(within(note).getByText('注意')).toBeTruthy()
    expect(within(note).getByText('名词解释（1）')).toBeTruthy()
    expect(within(note).getByText('交易所之外的撮合平台')).toBeTruthy()
  })
})
