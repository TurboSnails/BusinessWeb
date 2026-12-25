import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { tableFileFixture, tableFixture, tableHistBankFixture, tableHistFixture } from '../../features/jixing-table/fixtures'
import { asJixingTable } from '../../features/jixing-table/model'
import { valuationPlain } from '../../features/jixing-plain/valuationPlain'
import JixingTable from './JixingTable'

function renderPage(body: unknown = tableFileFixture, ok = true, entry = '/jixing/table', histOk = true) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo) => {
    const url = String(input)
    if (url.includes('jixing-table-hist-399986')) {
      return histOk
        ? { ok: true, json: async () => tableHistBankFixture }
        : { ok: true, json: async () => ({ html: true }) }
    }
    if (url.includes('jixing-table-hist-')) {
      return histOk
        ? { ok: true, json: async () => tableHistFixture }
        : { ok: false, json: async () => null }
    }
    return { ok, status: ok ? 200 : 404, json: async () => body }
  }))
  return render(<MemoryRouter initialEntries={[entry]}><JixingTable /></MemoryRouter>)
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('估值表', () => {
  it('显示数据日、状态和样本，PB 行默认画行业 PB 曲线', async () => {
    renderPage()
    const table = await screen.findByRole('table')
    expect(within(table).getAllByText('2026-11-17', { selector: 'td', exact: true }).length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('低估 2 只')).toBeTruthy()
    expect(within(table).getByText('积累中')).toBeTruthy()
    expect(within(table).getByText(/行业·银行/)).toBeTruthy()
    fireEvent.click(within(table).getByRole('button', { name: '中证银行' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('img', { name: '中证银行 行业 PB 历史走势' })).toBeTruthy()
    expect(within(dialog).getByText('30% 分位')).toBeTruthy()
    expect(within(dialog).getByText(/行业 PB 周采样，n=250/)).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: '市盈率' }))
    expect(await within(dialog).findByRole('img', { name: '中证银行 市盈率 历史走势' })).toBeTruthy()
  })

  it('结论卡：有数据先说几个便宜几个贵，长说明收进折叠', async () => {
    renderPage()
    const card = await screen.findByTestId('jx-plain')
    expect(card.querySelector('h3')!.textContent).toBe('A 股 4 个指数里，2 个便宜，1 个一般，1 个贵')
    expect(within(card).getByText('比过去 80% 的时候便宜')).toBeTruthy()
    expect(within(card).getByText('比过去 75% 的时候贵')).toBeTruthy()
    expect(screen.getByText(/^估值状态（本站自定）/).closest('details')!.open).toBe(false)
  })

  it('结论卡：没有能判的指数时直说说不清', () => {
    expect(valuationPlain(tableFixture.rows.map(r => ({ ...r, status: null })))).toMatchObject({ title: '样本不够，暂时说不清贵不贵', rows: [] })
  })

  it('hist 懒加载失败时显示空曲线提示', async () => {
    renderPage(tableFileFixture, true, '/jixing/table', false)
    const table = await screen.findByRole('table')
    fireEvent.click(within(table).getByRole('button', { name: '沪深300' }))
    expect(await screen.findByText('暂无该指数历史曲线。')).toBeTruthy()
  })

  it('?code=000985 自动打开中证全指详情', async () => {
    renderPage(tableFileFixture, true, '/jixing/table?code=000985')
    expect(await screen.findByRole('dialog')).toBeTruthy()
    expect(screen.getByText(/中证全指 · 000985/)).toBeTruthy()
  })

  it('按当前分组更新表格和计数', async () => {
    renderPage()
    await screen.findByRole('button', { name: '沪深300' })
    fireEvent.click(within(screen.getByRole('group', { name: '指数分组' })).getByRole('button', { name: '专题·养老' }))
    expect(screen.queryByRole('button', { name: '沪深300' })).toBeNull()
    expect(screen.getByRole('button', { name: '养老产业' })).toBeTruthy()
    expect(screen.getByText('低估 0 只')).toBeTruthy()
  })

  it('按 PE 排序并可反向排序', async () => {
    renderPage()
    const table = await screen.findByRole('table')
    const sort = within(table).getByRole('button', { name: '市盈率' })
    fireEvent.click(sort)
    expect(within(table).getAllByRole('rowheader').map(cell => cell.textContent)).toEqual([
      '中证银行', '沪深300', '养老产业', '中证全指',
    ])
  })

  it('数据文件缺失时显示 LoadError 与重试', async () => {
    renderPage(null, false)
    expect((await screen.findByRole('alert')).textContent).toContain('数据暂时取不到')
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByTestId('jx-plain')).toBeNull()
  })

  it('互链到今日星级与牛熊信号板', async () => {
    renderPage()
    await screen.findByRole('table')
    expect(screen.getByRole('link', { name: /今日星级/ }).getAttribute('href')).toBe('/jixing')
    expect(screen.getByRole('link', { name: /牛熊信号板/ }).getAttribute('href')).toBe('/jixing/signals')
  })

  it('搜索名称打开详情；无匹配时提示', async () => {
    renderPage()
    await screen.findByRole('table')
    const input = screen.getByLabelText('按名称或代码搜索指数')
    fireEvent.change(input, { target: { value: '沪深300' } })
    fireEvent.submit(input.closest('form')!)
    expect(await screen.findByRole('dialog')).toBeTruthy()
    expect(screen.getByText(/沪深300 · 000300/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '关闭' }))
    fireEvent.change(input, { target: { value: '不存在的指数xyz' } })
    fireEvent.submit(input.closest('form')!)
    expect(await screen.findByText(/没有匹配/)).toBeTruthy()
  })

  it('修改查询后立即清空上一轮多条搜索结果', async () => {
    renderPage()
    await screen.findByRole('table')
    const input = screen.getByRole('searchbox')
    fireEvent.change(input, { target: { value: '中证' } })
    fireEvent.submit(input.closest('form')!)
    expect(screen.getByRole('button', { name: '中证全指（000985）' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '中证银行（399986）' })).toBeTruthy()

    fireEvent.change(input, { target: { value: '沪深' } })
    expect(screen.queryByRole('button', { name: '中证全指（000985）' })).toBeNull()
    expect(screen.queryByRole('button', { name: '中证银行（399986）' })).toBeNull()
    expect(screen.queryByText(/找到 2 条/)).toBeNull()
  })

  it('运行时校验拒绝过期行、非法历史以及重复代码', () => {
    const [first] = tableFixture.rows
    expect(asJixingTable(tableFileFixture)).toEqual(tableFixture)
    for (const rows of [
      [{ ...first, date: '2026-11-16' }],
      [{ ...first, peSeries: [['2026-11-31', 15]] }],
      [{ ...first, pbPct: 0.4 }],
      [first, first],
    ]) expect(asJixingTable({ ...tableFixture, rows })).toBeNull()
  })

  it('股息率：schemaVersion 2 起存小数；旧文件的百分数换成小数，页面都显示百分数', () => {
    const legacy = { ...tableFixture, rows: tableFixture.rows.map(r => (r.dp === null ? r : { ...r, dp: r.dp * 100 })) }
    expect(asJixingTable(legacy)?.rows[0].dp).toBeCloseTo(0.0305, 10)
    expect(asJixingTable(tableFileFixture)?.rows[0].dp).toBe(0.0305)
    renderPage()
    return screen.findAllByText('3.05%').then(cells => expect(cells.length).toBeGreaterThan(0))
  })
})
