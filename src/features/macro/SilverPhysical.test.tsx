import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SilverPhysical, { axisYearMonths, leaseHint, parseLeaseBlock, parsePremiumBlock, parseSilverPhysical, rollingMedian, sliceByRange, withRollingMedian } from './SilverPhysical'
import { loadDataset } from '../../utils/dataJson'

vi.mock('../../utils/dataJson', async original => ({
  ...await original<typeof import('../../utils/dataJson')>(),
  loadDataset: vi.fn(),
}))

const load = vi.mocked(loadDataset)

const leaseFields = ['far', 'lease', 'date', 'front', 'days', 'near', 'sofr', 'forward']
const premFields = ['premiumExVat', 'ny', 'date', 'sge', 'premium', 'fx']

const leaseRow = (date: string, lease: number, front: number, near = 'SIH27', far = 'SIK27') =>
  [far, lease, date, front, 61, near, 4.17, 2.21]

const premRow = (date: string, premium: number, ex: number, sge = 47.44, ny = 42.75) =>
  [ex, ny, date, sge, premium, 6.7038]

const payload = {
  lease: {
    fields: leaseFields,
    rows: [
      leaseRow('2022-06-01', 0.4, 21.5, 'SIN22', 'SIU22'),
      leaseRow('2023-12-18', 0.8, 24.1, 'SIH24', 'SIK24'),
      leaseRow('2025-12-18', 1.2, 30.2, 'SIH26', 'SIK26'),
      ['SIK27', 'bad', '2026-12-17', 42.1, 61, 'SIH27', 4.17, 2.2],
      leaseRow('2026-12-17', 1.5, 42.1),
      leaseRow('2026-12-18', 1.96, 42.75),
    ],
  },
  premium: {
    fields: premFields,
    rows: [
      premRow('2022-06-01', 4.2, -8.1, 22.1, 21.5),
      premRow('2023-12-18', 6.0, -6.5, 25.4, 24.1),
      premRow('2025-12-18', 8.5, -4.0, 32.8, 30.2),
      ['x', 42.1, 'not-a-date', 47, 9, 6.7],
      premRow('2026-12-17', 10.1, -2.4, 46.8, 42.1),
      premRow('2026-12-18', 10.98, -1.79),
    ],
  },
}

beforeEach(() => {
  load.mockResolvedValue({ data: payload, meta: null, freshness: null })
})

afterEach(() => {
  cleanup()
  load.mockReset()
})

describe('白银实物解析', () => {
  it('按 fields 找列，不依赖下标顺序', () => {
    const lease = parseLeaseBlock(payload.lease)
    expect(lease.at(-1)).toMatchObject({ date: '2026-12-18', lease: 1.96, front: 42.75, near: 'SIH27', far: 'SIK27' })
    const prem = parsePremiumBlock(payload.premium)
    expect(prem.at(-1)).toMatchObject({ date: '2026-12-18', premium: 10.98, premiumExVat: -1.79, sge: 47.44, ny: 42.75 })
  })

  it('坏行跳过，缺一段另一段仍能解析', () => {
    expect(parseLeaseBlock(payload.lease)).toHaveLength(5)
    expect(parseSilverPhysical({ lease: payload.lease }).premium).toEqual([])
    expect(parseSilverPhysical({ premium: payload.premium }).lease).toEqual([])
    expect(parseLeaseBlock({ fields: ['date'], rows: [['2026-12-18']] })).toEqual([])
  })

  it('区间按最后日期往回切', () => {
    const rows = parsePremiumBlock(payload.premium)
    expect(sliceByRange(rows, '1y').map(r => r.date)).toEqual(['2025-12-18', '2026-12-17', '2026-12-18'])
    expect(sliceByRange(rows, '3y')[0]?.date).toBe('2023-12-18')
    expect(sliceByRange(rows, 'all')).toHaveLength(5)
  })

  it('5 日中位数在开头不足 5 天时用已有天数', () => {
    expect(rollingMedian([10])).toEqual([10])
    expect(rollingMedian([10, 30])).toEqual([10, 20])
    expect(rollingMedian([1, 3, 2])).toEqual([1, 2, 2])
    expect(rollingMedian([1, 2, 3, 4, 100, 5])).toEqual([1, 1.5, 2, 2.5, 3, 4])
    const rows = parsePremiumBlock(payload.premium)
    const view = withRollingMedian(rows)
    expect(view[0]?.premMed).toBe(rows[0]?.premium)
    expect(view.at(-1)?.premMed).toBe(rollingMedian(rows.map(r => r.premium)).at(-1))
  })

  it('横轴年月含起止和中间点；租赁说明起点取自首行', () => {
    expect(axisYearMonths(['2022-06-01', '2023-12-18', '2025-12-18', '2026-12-17', '2026-12-18'])).toEqual([
      '2022-06-01', '2025-12-18', '2026-12-18',
    ])
    expect(leaseHint('2022-06-01')).toContain('历史从 2022-06-01 起')
    expect(leaseHint('2026-08-31')).toContain('历史从 2026-08-31 起')
    expect(leaseHint('2022-06-01')).not.toContain('历史从 2026-08 起')
  })
})

describe('SilverPhysical', () => {
  it('显示最新值和前值，图有名称，可展开近 20 行表', async () => {
    render(<SilverPhysical />)
    const region = await screen.findByRole('region', { name: '白银实物市场' })
    await waitFor(() => expect(within(region).getAllByText(/最新/).length).toBe(2))
    expect(region.querySelector('.pf-plain')?.textContent).toMatch(/^扣掉税后，上海银价比纽约(贵|便宜) \d/)
    expect(region.querySelector('details')!.open).toBe(false)
    expect(within(region).getAllByText('1.96%').length).toBeGreaterThan(0)
    expect(within(region).getAllByText('1.50%').length).toBeGreaterThan(0)
    expect(within(region).getAllByText(/SIH27→SIK27/).length).toBeGreaterThan(0)
    expect(within(region).getAllByText(/含税原始 10\.98%/).length).toBeGreaterThan(0)
    expect(within(region).getAllByText(/扣税原始 -1\.79%/).length).toBeGreaterThan(0)
    expect(within(region).getAllByText(/5 日中位/).length).toBeGreaterThan(0)
    expect(within(region).getByRole('img', { name: /COMEX 白银期货与期货隐含租赁利率/ })).toBeTruthy()
    expect(within(region).getByRole('img', { name: /上海金交所白银与纽约/ })).toBeTruthy()
    expect(within(region).getByText(/自算近似：COMEX 相邻主力合约价差隐含的远期利率/)).toBeTruthy()
    expect(within(region).getByText(/历史从 2022-06-01 起/)).toBeTruthy()
    const leaseSvg = within(region).getByRole('img', { name: /COMEX 白银期货与期货隐含租赁利率/ })
    expect(leaseSvg.querySelector('[data-tick="lease-min"]')?.textContent).toBe('0.40%')
    expect(leaseSvg.querySelector('[data-tick="lease-max"]')?.textContent).toBe('1.96%')
    expect(leaseSvg.querySelector('[data-tick="lease-zero"]')?.textContent).toBe('0.00%')
    expect(leaseSvg.querySelector('[data-tick="price-min"]')?.textContent).toBe('21.5')
    expect(leaseSvg.querySelector('[data-tick="price-max"]')?.textContent).toBe('42.8')
    expect([...leaseSvg.querySelectorAll('[data-tick="x"]')].map(n => n.textContent)).toEqual(['2022-06', '2025-12', '2026-12'])
    expect(axisYearMonths(['2023-12-18', '2025-12-18', '2026-12-17', '2026-12-18']).length).toBe(3)
    const premSvg = within(region).getByRole('img', { name: /上海金交所白银与纽约/ })
    expect(premSvg.querySelector('[data-tick="px-min"]')).toBeTruthy()
    expect(premSvg.querySelector('[data-tick="px-max"]')).toBeTruthy()
    expect(premSvg.querySelector('[data-tick="prem-min"]')).toBeTruthy()
    expect(premSvg.querySelector('[data-tick="prem-max"]')).toBeTruthy()
    expect(premSvg.querySelector('[data-tick="prem-zero"]')?.textContent).toMatch(/0/)
    expect([...premSvg.querySelectorAll('[data-tick="x"]')].length).toBeGreaterThanOrEqual(3)
    expect(within(region).getAllByText(/不参与阶段打分/).length).toBeGreaterThan(0)

    const summaries = within(region).getAllByText(/查看最近 .* 个交易日数据/)
    fireEvent.click(summaries[0]!)
    expect(within(region).getByRole('columnheader', { name: '租赁利率' })).toBeTruthy()
    expect(within(region).getByRole('row', { name: /2026-12-18 1\.96%/ })).toBeTruthy()
  })

  it('缺租赁段时溢价图照常，坏行不进最新值', async () => {
    load.mockResolvedValue({ data: { premium: payload.premium }, meta: null, freshness: null })
    render(<SilverPhysical />)
    const region = await screen.findByRole('region', { name: '白银实物市场' })
    await waitFor(() => expect(within(region).getByRole('img', { name: /上海金交所白银与纽约/ })).toBeTruthy())
    expect(within(region).getByText('暂缺')).toBeTruthy()
    expect(within(region).queryByRole('img', { name: /COMEX 白银期货/ })).toBeNull()
    expect(within(region).getAllByText(/含税原始 10\.98%/).length).toBeGreaterThan(0)
  })

  it('缺溢价段时租赁图照常', async () => {
    load.mockResolvedValue({ data: { lease: payload.lease }, meta: null, freshness: null })
    render(<SilverPhysical />)
    const region = await screen.findByRole('region', { name: '白银实物市场' })
    await waitFor(() => expect(within(region).getByRole('img', { name: /COMEX 白银期货与期货隐含租赁利率/ })).toBeTruthy())
    expect(within(region).getByText('暂缺')).toBeTruthy()
    expect(within(region).queryByRole('img', { name: /上海金交所/ })).toBeNull()
    expect(within(region).getAllByText('1.96%').length).toBeGreaterThan(0)
  })

  it('区间切换改溢价图起止日期，默认 3 年', async () => {
    render(<SilverPhysical />)
    const region = await screen.findByRole('region', { name: '白银实物市场' })
    const chart = await within(region).findByRole('img', { name: /上海金交所白银与纽约/ })
    expect(chart.getAttribute('aria-label')).toMatch(/2023-12-18 至 2026-12-18/)
    expect(within(region).getByRole('button', { name: '3 年' }).getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(within(region).getByRole('button', { name: '1 年' }))
    expect(within(region).getByRole('img', { name: /上海金交所白银与纽约/ }).getAttribute('aria-label')).toMatch(/2025-12-18 至 2026-12-18/)

    fireEvent.click(within(region).getByRole('button', { name: '全部' }))
    expect(within(region).getByRole('img', { name: /上海金交所白银与纽约/ }).getAttribute('aria-label')).toMatch(/2022-06-01 至 2026-12-18/)
  })

  it('悬停在靠右位置时切到更短区间，不越界崩溃，读数落在新区间最后一天', async () => {
    render(<SilverPhysical />)
    const region = await screen.findByRole('region', { name: '白银实物市场' })
    fireEvent.click(within(region).getByRole('button', { name: '全部' }))
    const chart = within(region).getByRole('img', { name: /上海金交所白银与纽约/ })
    const svg = (chart.tagName.toLowerCase() === 'svg' ? chart : chart.querySelector('svg'))! as SVGSVGElement
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 200, right: 600, bottom: 200, x: 0, y: 0, toJSON: () => ({}) })
    fireEvent.pointerMove(svg, { clientX: 599, clientY: 50 })
    // 不触发 pointerleave（触屏场景），直接切到 1 年：行数从 5 变 3
    fireEvent.click(within(region).getByRole('button', { name: '1 年' }))
    expect(within(region).getByRole('img', { name: /上海金交所白银与纽约/ })).toBeTruthy()
    expect(within(region).getAllByText('2026-12-18').length).toBeGreaterThan(0)
  })

  it('原始溢价超出中位数纵轴时截断并注明假尖峰', async () => {
    load.mockResolvedValue({
      data: {
        premium: {
          fields: premFields,
          rows: [
            premRow('2026-01-26', 8.0, -4.5, 40, 37),
            premRow('2026-01-27', 8.2, -4.3, 40.2, 37.1),
            premRow('2026-01-28', 8.1, -4.4, 40.1, 37.2),
            premRow('2026-01-29', 8.3, -4.2, 40.3, 37.0),
            premRow('2026-01-30', 57.38, 39.27, 123.21, 78.29),
            premRow('2026-02-02', 9.0, -3.8, 41, 37.5),
          ],
        },
      },
      meta: null,
      freshness: null,
    })
    render(<SilverPhysical />)
    const region = await screen.findByRole('region', { name: '白银实物市场' })
    await waitFor(() => expect(within(region).getByRole('img', { name: /上海金交所白银与纽约/ })).toBeTruthy())
    expect(within(region).getByText(/个别剧烈行情日两地收盘时点不同/)).toBeTruthy()
    expect(within(region).getByText(/主线用 5 日中位数/)).toBeTruthy()
    expect(within(region).getAllByText(/含税原始 9\.00%/).length).toBeGreaterThan(0)
    expect(within(region).getAllByText(/5 日中位/).length).toBeGreaterThan(0)
  })
})
