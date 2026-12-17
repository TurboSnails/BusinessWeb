// @vitest-environment jsdom
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { ScenarioLab, combine, parsePct } from './ScenarioLab'

afterEach(cleanup)
const group = (name: string) => within(screen.getByRole('group', { name }))
const type = (g: string, field: string, v: string) =>
  fireEvent.change(group(g).getByLabelText(field), { target: { value: v } })

describe('ScenarioLab', () => {
  it('默认折叠，输入全空，不预填', () => {
    const { container } = render(<ScenarioLab />)
    expect((container.querySelector('details') as HTMLDetailsElement).open).toBe(false)
    const inputs = container.querySelectorAll('input')
    expect(inputs.length).toBe(6)
    inputs.forEach(i => expect(i.value).toBe(''))
    expect(screen.getAllByText('两项都填后显示。').length).toBe(3)
  })

  it('乘法分解：EPS+10%、PE−5% = +4.5%，含交叉项', () => {
    render(<ScenarioLab />)
    type('6 个月基准', 'EPS 变化 %', '10')
    type('6 个月基准', 'PE 变化 %', '-5')
    const g = group('6 个月基准')
    expect(g.getByText('+4.5%')).toBeTruthy()
    expect(g.getByText(/交叉 −0\.5%/)).toBeTruthy()
    expect(combine(10, -5)).toBeCloseTo(4.5)
  })

  it('切期保留各期隔离输入', () => {
    render(<ScenarioLab />)
    type('6 个月乐观', 'EPS 变化 %', '20')
    fireEvent.click(screen.getByRole('button', { name: '12 个月' }))
    expect((group('12 个月乐观').getByLabelText('EPS 变化 %') as HTMLInputElement).value).toBe('')
    type('12 个月乐观', 'EPS 变化 %', '5')
    fireEvent.click(screen.getByRole('button', { name: '6 个月' }))
    expect((group('6 个月乐观').getByLabelText('EPS 变化 %') as HTMLInputElement).value).toBe('20')
    fireEvent.click(screen.getByRole('button', { name: '12 个月' }))
    expect((group('12 个月乐观').getByLabelText('EPS 变化 %') as HTMLInputElement).value).toBe('5')
  })

  it('无效数给提示且不出结果', () => {
    render(<ScenarioLab />)
    type('6 个月悲观', 'EPS 变化 %', 'abc')
    expect(screen.getByRole('alert').textContent).toMatch(/大于 −100/)
    fireEvent.click(screen.getByRole('button', { name: '3 个月' }))
    expect(screen.queryByRole('alert')).toBeNull()
    type('3 个月悲观', 'EPS 变化 %', '-100')
    type('3 个月悲观', 'PE 变化 %', '5')
    expect(screen.getByRole('alert').textContent).toMatch(/大于 −100/)
    expect(parsePct('1e3').state).toBe('invalid')
    expect(parsePct('Infinity').state).toBe('invalid')
    expect(parsePct('5%')).toEqual({ state: 'ok', value: 5 })
  })

  it('说明为示例并声明不含股息、不建议；不存储不联网', () => {
    const fetchSpy = vi.fn(); vi.stubGlobal('fetch', fetchSpy)
    const { container } = render(<ScenarioLab />)
    type('6 个月基准', 'EPS 变化 %', '3')
    expect(container.textContent).toMatch(/演示，不是实测或预测/)
    expect(container.textContent).toMatch(/不含股息/)
    expect(localStorage.length).toBe(0)
    expect(fetchSpy).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})
