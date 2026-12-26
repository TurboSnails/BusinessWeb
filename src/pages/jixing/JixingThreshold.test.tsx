import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { thresholdFixture } from '../../features/jixing-threshold/fixtures'
import { asJixingThreshold } from '../../features/jixing-threshold/model'
import JixingThreshold from './JixingThreshold'

function renderPage(body: unknown = thresholdFixture, ok = true) {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok, status: ok ? 200 : 404, json: async () => body })))
  return render(<MemoryRouter initialEntries={['/jixing/threshold']}><JixingThreshold /></MemoryRouter>)
}

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('便宜线', () => {
  it('渲染行、已低估与跳转', async () => {
    renderPage()
    const table = await screen.findByRole('table')
    expect(within(table).getByText('沪深300')).toBeTruthy()
    expect(within(table).getByText('已经便宜')).toBeTruthy()
    expect(within(table).getByRole('link', { name: '沪深300' }).getAttribute('href')).toBe('/jixing/table?code=000300')
  })

  it('先给结论：几个便宜、几个贵；离便宜近的排在前面，点一下反过来', async () => {
    renderPage()
    const table = await screen.findByRole('table')
    expect(screen.getByRole('heading', { name: '3 个指数里，1 个便宜，1 个贵（按 11 月 17 日收盘算）' })).toBeTruthy()
    expect(screen.getByTestId('jx-plain').textContent).toContain('沪深300（估值再降 15%）')
    expect(within(table).getByRole('columnheader', { name: '估值还要降多少' })).toBeTruthy()
    const order = () => within(table).getAllByRole('rowheader').map(h => h.querySelector('a')!.textContent)
    expect(order()).toEqual(['中证银行', '沪深300', '养老产业'])
    expect(within(table).queryByText(/-15/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /离便宜近的在前/ }))
    expect(order()).toEqual(['养老产业', '沪深300', '中证银行'])
  })

  it('分组筛选', async () => {
    renderPage()
    await screen.findByRole('table')
    fireEvent.click(within(screen.getByRole('group', { name: '指数分组' })).getByRole('button', { name: '专题·养老' }))
    const table = screen.getByRole('table')
    expect(within(table).getByText('养老产业')).toBeTruthy()
    expect(within(table).queryByText('沪深300')).toBeNull()
  })

  it('空态显示 LoadError 与重试', async () => {
    renderPage(null, false)
    expect((await screen.findByRole('alert')).textContent).toContain('数据暂时取不到')
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
  })

  it('校验器', () => {
    expect(asJixingThreshold(thresholdFixture)?.rows.length).toBe(3)
    expect(asJixingThreshold({ ...thresholdFixture, rows: [] })).toBeNull()
  })
})
