import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createEmptyPlan, type PlanDocument } from '../types'
import { parsePlanDocument } from '../validation'
import { DAY, DAY1, TEST_FX } from './modelPortfolioTestData'
import { ResearchImportPanel } from './ResearchImportPanel'

vi.mock('../../portfolio-rebalance/data', async () => (await import('./modelPortfolioTestData')).priceDataMock)
vi.mock('../../../utils/fx', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../utils/fx')>()
  const { TEST_FX: fx } = await import('./modelPortfolioTestData')
  return { ...actual, loadFxTable: vi.fn(async () => ({ data: fx, meta: null, freshness: null })) }
})
vi.mock('../../../utils/dataJson', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../utils/dataJson')>()
  return { ...actual, loadDataJson: vi.fn(async () => ({ items: [] })) }
})

afterEach(() => cleanup())

const NOW = '2026-11-28T12:00:00.000Z'
const TODAY = '2026-11-28'

function setup() {
  let doc: PlanDocument = createEmptyPlan(NOW, 'plan-1')
  const onPatch = vi.fn(async (change: (d: PlanDocument) => PlanDocument) => {
    const parsed = parsePlanDocument(change(doc), TODAY)
    if (parsed.ok) doc = parsed.value
    return { ok: parsed.ok, reason: parsed.ok ? undefined : 'invalid' }
  })
  render(<ResearchImportPanel doc={doc} onPatch={onPatch} />)
  return { onPatch, get doc() { return doc } }
}
const paste = (text: string) => fireEvent.change(screen.getByLabelText('持仓清单'), { target: { value: text } })

describe('批量添加：按比例建模型组合', () => {
  it('10 万美元 40/30/20/10：默认建仓日 = 最新共同收盘日，整股 + 比特币零碎份额，剩余现金记一行', async () => {
    const user = userEvent.setup()
    const s = setup()
    paste('MSFT 微软 | 云 | 40%\nGOOGL | 搜索 | 30%\nGLD | 防守 | 20%\nBTC | 加密 | 10%\n00700 | 互联网')
    const capital = await screen.findByLabelText('总资金（美元）')
    fireEvent.change(capital, { target: { value: '100000' } })
    await waitFor(() => expect((screen.getByLabelText('建仓日') as HTMLInputElement).value).toBe(DAY))
    const table = screen.getByRole('table', { name: '预览（还没保存）' })
    await waitFor(() => expect(within(table).getByText(/97 股 × \$412\.35 = \$39,997\.95/)).toBeTruthy())
    expect(within(table).getByText(/0\.1051 份 × \$95123\.4 = \$9,997\.47/)).toBeTruthy()
    const sum = screen.getByTestId('ip-import-sum')
    expect(sum.textContent).toContain('比例合计 100%')
    expect(sum.textContent).toContain('买入 $99,716.32')
    expect(sum.textContent).toContain('剩余现金 $283.68')
    expect(screen.getByText(/1 美元 = 7\.1 元/)).toBeTruthy()

    await user.click(screen.getByRole('button', { name: '添加 5 条 + 现金' }))
    await waitFor(() => expect(s.onPatch).toHaveBeenCalledTimes(1))
    const rows = s.doc.research
    expect(rows.map(r => r.label)).toEqual(['MSFT 微软', 'GOOGL', 'GLD', 'BTC', '00700', '美元现金（建仓余数）'])
    expect(rows[0].holding).toEqual({ currency: 'USD', amount: '39997.95', cost: '39997.95', shares: '97', fx: { rate: '7.1', asOf: DAY, source: 'cfets-ccpr' } })
    expect(rows[0].mark).toMatchObject({ value: { currency: 'CNY', amount: '283985.45' }, asOf: DAY, source: 'manual' })
    expect(rows[3]).toMatchObject({ instrument: null, holding: { shares: '0.1051', amount: '9997.47' } })
    expect(rows[4].holding).toBeNull()
    expect(rows[5]).toMatchObject({ instrument: null, holding: { currency: 'USD', amount: '283.68', shares: null }, mark: { value: { amount: '2014.13' } } })
  })

  it('比例合计超过 100% 提醒；自选建仓日按那天收盘价；不记现金行可取消', async () => {
    const user = userEvent.setup()
    const s = setup()
    paste('MSFT | 云 | 60%\nGLD | 防守 | 50%')
    fireEvent.change(await screen.findByLabelText('总资金（美元）'), { target: { value: '10,000' } })
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('比例合计超过 100%'))
    paste('MSFT | 云 | 50%\nGLD | 防守 | $2000')
    await waitFor(() => expect((screen.getByLabelText('建仓日') as HTMLInputElement).value).toBe(DAY))
    fireEvent.change(screen.getByLabelText('建仓日'), { target: { value: DAY1 } })
    // 405 一股：5000 / 405 = 12 股；2000 / 249 = 8 股
    await waitFor(() => expect(screen.getByText(/12 股 × \$405 = \$4,860\.00/)).toBeTruthy())
    expect(screen.getByText(/8 股 × \$249 = \$1,992\.00/)).toBeTruthy()
    await user.click(screen.getByLabelText(/剩余现金也记一行/))
    await user.click(screen.getByRole('button', { name: '添加 2 条' }))
    await waitFor(() => expect(s.doc.research).toHaveLength(2))
    expect(s.doc.research[0].mark.asOf).toBe(DAY1)
  })

  it('写了比例没填总资金：提示，添加时金额留空', async () => {
    const user = userEvent.setup()
    const s = setup()
    paste('MSFT | 云 | 40%')
    await screen.findByText(/写了比例的行要填总资金才能算股数/)
    await user.click(screen.getByRole('button', { name: '添加 1 条' }))
    await waitFor(() => expect(s.doc.research).toHaveLength(1))
    expect(s.doc.research[0].holding).toBeNull()
    expect(TEST_FX.rates.USD.cny).toBe(7.1)
  })
})
