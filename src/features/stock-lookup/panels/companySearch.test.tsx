import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import StockLookup from '../StockLookup'
import { createDemoApi } from './demoApi'
import { SymbolSearch } from './SymbolSearch'

vi.mock('../chart/ChartWorkbench', () => ({ default: () => <div /> }))

const items = [
  { c: 'TME', n: '腾讯音乐', m: 'adr' },
  { c: '00700', n: '腾讯控股', m: 'hk' },
  { c: '600519', n: '贵州茅台', m: 'cn' },
  { c: '03750', n: '宁德时代', m: 'hk' },
  { c: '300750', n: '宁德时代', m: 'cn' },
  { c: 'AAPL', n: '苹果', m: 'us' },
]

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ items }), { headers: { 'content-type': 'application/json' } })))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const down = async (): Promise<never> => { throw new Error('上游搜索挂了') }

describe('按中文名查公司', () => {
  it.each([
    ['腾讯', 'hk00700'],
    ['茅台', 'sh600519'],
    ['贵州茅台', 'sh600519'],
    ['苹果', 'AAPL'],
    ['宁德时代', 'sz300750'],
  ])('输入「%s」马上回车查到 %s，上游搜索挂了也行', async (name, symbol) => {
    const onSelect = vi.fn()
    render(<SymbolSearch api={createDemoApi({ search: down })} onSelect={onSelect} />)
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: name } })
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }) })
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith(symbol, expect.any(String)))
  })

  it('上游搜索挂了仍列出站内候选', async () => {
    render(<SymbolSearch api={createDemoApi({ search: down })} onSelect={vi.fn()} />)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '腾讯' } })
    await waitFor(() => expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual([
      'hk00700腾讯控股港股', 'TME腾讯音乐美股',
    ]))
  })

  it('查不到时提示试试代码，回车不去查行情', async () => {
    const onSelect = vi.fn()
    render(<SymbolSearch api={createDemoApi({ search: async () => [] })} onSelect={onSelect} />)
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: '不存在的公司' } })
    await screen.findByText(/没找到，试试代码/, {}, { timeout: 2000 })
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }) })
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('网址里带中文名但查不到：只提示，不请求行情', async () => {
    const quote = vi.fn()
    render(
      <MemoryRouter initialEntries={['/research-notes?tab=lookup&s=不存在']}>
        <StockLookup api={createDemoApi({ search: async () => [], quote })} />
      </MemoryRouter>,
    )
    await screen.findByText('没找到“不存在”，试试代码。')
    expect(quote).not.toHaveBeenCalled()
    expect(screen.queryByText('数据暂时取不到')).toBeNull()
  })

  it('换一家公司后，上一家的期权到期日不留在页面上', async () => {
    const base = createDemoApi()
    render(
      <MemoryRouter initialEntries={['/research-notes?tab=lookup&s=MRVL']}>
        <StockLookup api={createDemoApi({
          options: (s, d, signal) => (s === 'MRVL' ? base.options(s, d, signal) : down()),
        })} />
      </MemoryRouter>,
    )
    await screen.findByLabelText('到期日', {}, { timeout: 3000 })
    const input = screen.getByLabelText('查询代码或名称')
    fireEvent.change(input, { target: { value: '苹果' } })
    await act(async () => { fireEvent.keyDown(input, { key: 'Enter' }) })
    await screen.findByText(/上游搜索挂了/, {}, { timeout: 3000 })
    expect(screen.queryByLabelText('到期日')).toBeNull()
  })
})
