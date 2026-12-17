// @vitest-environment jsdom
import React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { parseBackup, STORAGE_KEY } from '../features/return-attribution/storage'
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
    click('记一笔')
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
    click('记一笔')
    change(/入金毛额/, '100')
    localStorage.setItem(STORAGE_KEY, 'broken')
    click('保存')
    expect(screen.getByRole('alert').textContent).toMatch(/冲突/)
    cleanup()
    mount()
    expect(screen.queryByText('记一笔')).toBeNull()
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
