// @vitest-environment jsdom
import React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { parseBackup, serializeBackup, STORAGE_KEY } from '../features/return-attribution/storage'
import { example } from '../features/return-attribution/book'
import InvestmentReturns from './InvestmentReturns'

const mount = () => render(<MemoryRouter><InvestmentReturns /></MemoryRouter>)
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const change = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const saved = () => parseBackup(localStorage.getItem(STORAGE_KEY) ?? '')
afterEach(() => { cleanup(); localStorage.removeItem(STORAGE_KEY) })

describe('个人收益归因', () => {
  it('只读演示不会写账本', () => {
    mount()
    click('查看演示')
    expect(screen.getAllByText('+1,584.80').length).toBeGreaterThan(0)
    expect(screen.queryByText('删除')).toBeNull()
    click('返回我的账本')
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
  })

  it('从入金、买入到估值可跨重载，阻止移除已使用的本金', () => {
    mount()
    click('记第一笔转入的钱')
    change(/入金毛额/, '1000')
    click('保存')
    click('记一笔')
    change(/^类型$/, 'buy')
    change(/买入毛额/, '800')
    change(/^证券代码$/, 'test')
    change(/^份额$/, '10')
    click('保存')
    expect(screen.getByText(/TEST 缺少期末市值/)).toBeTruthy()
    click('更新期末估值')
    change(/期末总市值/, '850')
    click('保存')
    expect(saved().marks[0].amount).toBe('850.00')
    cleanup()
    mount()
    expect(screen.getByText('1,050.00')).toBeTruthy()
    fireEvent.click(screen.getAllByText('删除')[1])
    click('确认删除')
    expect(screen.getByRole('alert').textContent).toMatch(/现金不足/)
    expect(saved().entries).toHaveLength(2)
  })

  it('另一页面写入后不会覆盖，并保护损坏的原文', () => {
    mount()
    click('记第一笔转入的钱')
    change(/入金毛额/, '100')
    localStorage.setItem(STORAGE_KEY, 'broken')
    click('保存')
    expect(screen.getByRole('alert').textContent).toMatch(/冲突/)
    cleanup()
    mount()
    expect(screen.queryByText('记第一笔转入的钱')).toBeNull()
    click('备份与恢复')
    expect(screen.getByText('下载异常账本原文')).toBeTruthy()
    expect(localStorage.getItem(STORAGE_KEY)).toBe('broken')
  })

  it('备份预览通过且确认后才写入，编辑原流水沿用同一笔', async () => {
    mount()
    click('备份与恢复')
    fireEvent.change(screen.getByLabelText(/选择 JSON/), { target: { files: [{ size: 1500, text: async () => JSON.stringify(example) }] } })
    await screen.findByText('确认替换账本')
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
    click('确认替换账本')
    fireEvent.click(screen.getAllByText('编辑')[0])
    change(/卖出毛额/, '361')
    click('保存')
    expect(saved().entries).toHaveLength(5)
    expect(saved().entries[4].amount).toBe('361.00')
    // 多卖得 1 美元，按卖出日贡献 7.20 元，留在现金中另有 0.10 元汇兑。
    expect(screen.getAllByText('+1,592.10').length).toBeGreaterThan(0)
  })
})

it('空账本直达期初持仓，按证券查看原币成本和折合净收益', () => {
  mount()
  expect(screen.getByText(/从开始记账那天起/)).toBeTruthy()
  click('记下我已有的股票或基金')
  expect(screen.getByLabelText(/期初市值/)).toBeTruthy()
  expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
  cleanup()
  mount()
  click('查看演示')
  const positions = screen.getByRole('region', { name: '按证券查看收益' })
  expect(positions.textContent).toContain('37.81%')
  expect(positions.textContent).toContain('+1,485.60')
  fireEvent.click(positions.querySelector('summary')!)
  expect(positions.querySelector('details[open]')?.textContent).toContain('成本（USD）480.00')
  change(/搜索持仓代码或币种/, 'xyz')
  expect(positions.textContent).toContain('没有匹配')
  click('重置筛选')
  expect(positions.textContent).toContain('ABC')
  expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
})

it('清仓、盈亏与缺估值筛选保持总资产分母，不写回账本', () => {
  const buy = { ...example.entries[2], date:'2026-06-01', currency:'CNY' as const, rate:'1', amount:'100.00', fee:'0.00', shares:'1' }
  const ledger = {
    ...example, entries:[...example.entries,
      {...buy, id:'f', symbol:'DEF'}, {...buy, id:'g', symbol:'GHI'},
      {...buy, id:'h', symbol:'GHI', kind:'sell' as const, amount:'98.00'},
    ],
    marks:[...example.marks, { currency:'CNY' as const, symbol:'DEF', shares:'1', amount:'50.00' }],
  }
  const raw = serializeBackup(ledger)
  localStorage.setItem(STORAGE_KEY, raw)
  const {container} = mount()
  const symbols = () => [...container.querySelectorAll('.ra-security b')].map(el => el.textContent)
  expect(symbols()).toEqual(['ABC','DEF','GHI'])
  const allocation = container.querySelector('.ra-allocation')!.textContent
  change(/持仓排序/, 'loss')
  expect(symbols()).toEqual(['DEF','GHI','ABC'])
  click('已清仓 1')
  expect(symbols()).toEqual(['GHI'])
  expect(container.querySelector('.ra-allocation')!.textContent).toBe(allocation)
  expect(localStorage.getItem(STORAGE_KEY)).toBe(raw)
  cleanup()
  localStorage.setItem(STORAGE_KEY, serializeBackup({...ledger, marks:example.marks}))
  mount()
  click('待补数据 1')
  expect(screen.getByText('待估值')).toBeTruthy()
  expect(document.querySelector('.ra-allocation')).toBeNull()
  expect(document.querySelector('.ra-net')!.textContent).toBe('—')
})

it('切换拆解口径和持仓流水筛选时保持全账本收益', () => {
  mount()
  click('查看演示')
  const origin = screen.getByRole('region', { name: '收益来源' })
  expect(origin.querySelectorAll('.ra-bar')).toHaveLength(4)
  click('八项明细')
  expect(origin.querySelectorAll('.ra-bar')).toHaveLength(8)
  expect(origin.textContent).toContain('未实现价差')
  fireEvent.click(document.querySelector('.ra-position summary')!)
  click('查看 ABC 的流水 →')
  const count = () => screen.getByRole('region', { name: '交易流水' }).querySelectorAll('.ra-item').length
  expect(count()).toBe(3)
  click('分红 1')
  expect(count()).toBe(1)
  change(/查找流水/, '不存在')
  expect(count()).toBe(0)
  click('清除筛选')
  expect(count()).toBe(3)
  click('查看全账本流水')
  expect(count()).toBe(5)
  expect(document.querySelector('.ra-kpis strong')?.textContent).toBe('+1,584.80')
  expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
})

it('期末市值缺失时保留净投入，不把缺失数据计作零', () => {
  localStorage.setItem(STORAGE_KEY, serializeBackup({ ...example, marks: [] }))
  mount()
  expect(Array.from(document.querySelectorAll('.ra-kpis strong'), n => n.textContent)).toEqual(['—', '—', '10,000.00'])
  expect(screen.queryByRole('region', { name: '收益来源' })).toBeNull()
  expect(screen.getByRole('button', { name: '更新期末估值' })).toBeTruthy()
})

it('买入预览含附带税费，取消后不写入本机', () => {
  mount()
  click('记第一笔转入的钱')
  change(/^类型$/, 'buy')
  change(/^证券代码$/, 'abc')
  change(/^份额$/, '10')
  change(/买入毛额/, '800')
  change(/^手续费（同币/, '1.23')
  change(/^税费（同币/, '2')
  expect(screen.getByRole('status').textContent).toContain('CNY −803.23')
  click('取消')
  expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
})
