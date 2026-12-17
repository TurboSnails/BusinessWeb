import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { EVIDENCE_META, StressEvidence } from './StressEvidence'
import type { EvidenceRow } from './stressEvidenceModel'

afterEach(() => cleanup())

const row = (patch: Partial<EvidenceRow> & Pick<EvidenceRow, 'id'>): EvidenceRow => ({
  date: '2026-12-16',
  start: '2026-11-18',
  value: 1.25,
  stale: false,
  carried: false,
  ...patch,
})

const fixture: EvidenceRow[] = [
  row({ id: 'eem', value: -2.5 }),
  row({ id: 'hyg', value: 0.8 }),
  row({ id: 'ieac', value: 0.35 }),
  row({ id: 'ihyg', value: -0.12 }),
  row({ id: 'de', value: 115.2 }),
  row({ id: 'cash', value: 0.0416 }),
  row({ id: 'swap', value: 121, date: '2026-12-09', start: null }),
]

describe('StressEvidence', () => {
  it('两组分区、单位、含义限制与一手链接', () => {
    render(<StressEvidence rows={fixture} />)
    const region = screen.getByRole('region', { name: '压力旁证观察' })
    expect(within(region).getByText('以下数据不计入主版和扩充版。日期为各来源的观测日，公布时间可能更晚。')).toBeTruthy()
    expect(within(region).getByRole('region', { name: '4 项替代观察' })).toBeTruthy()
    expect(within(region).getByRole('region', { name: '3 项独立参考' })).toBeTruthy()

    expect(within(region).getByText('−2.50%')).toBeTruthy()
    expect(within(region).getByText('+0.80%')).toBeTruthy()
    expect(within(region).getByText('+0.35 百分点')).toBeTruthy()
    expect(within(region).getByText('−0.12 百分点')).toBeTruthy()
    expect(within(region).getByText('115.2 bp')).toBeTruthy()
    expect(within(region).getByText('0.0416')).toBeTruthy()
    expect(within(region).getByText(/121\s*百万美元/)).toBeTruthy()

    expect(within(region).getByRole('link', { name: 'iShares EEM（239637）' }).getAttribute('href')).toBe(
      'https://www.ishares.com/us/products/239637/ishares-msci-emerging-markets-etf',
    )
    expect(within(region).getByRole('link', { name: 'iShares HYG（239565）' }).getAttribute('href')).toBe(
      'https://www.ishares.com/us/products/239565/ishares-iboxx-high-yield-corporate-bond-etf',
    )
    expect(within(region).getByRole('link', { name: 'iShares IEAC（251726）' }).getAttribute('href')).toBe(
      'https://www.ishares.com/uk/individual/en/products/251726/ishares-core-corp-bond-ucits-etf-ieac',
    )
    expect(within(region).getByRole('link', { name: 'iShares IHYG（251843）' }).getAttribute('href')).toBe(
      'https://www.ishares.com/uk/individual/en/products/251843/ishares-euro-high-yield-corporate-bond-ucits-etf',
    )
    expect(within(region).getAllByRole('link', { name: 'iShares IBGX（251736）' }).length).toBe(2)
    expect(within(region).getByRole('link', { name: 'FRED SWPT' }).getAttribute('href')).toBe(
      'https://fred.stlouisfed.org/series/SWPT',
    )
    expect(within(region).getByRole('link', { name: 'ECB CISS SS_MMN.CON' }).getAttribute('href')).toContain(
      'D.U2.Z0Z.4F.EC.SS_MMN.CON',
    )
    expect(within(region).getByText(/无法代表整个新兴市场/)).toBeTruthy()
    expect(within(region).getByText(/不能据此反推信用违约互换/)).toBeTruthy()
    expect(within(region).getByText(/跨币种基差报价/)).toBeTruthy()
    expect(region.textContent).not.toMatch(/触线|算一票|加仓|减仓/)
    expect(within(region).getAllByText(/不计入主版/).length).toBeGreaterThan(0)
  })

  it('空值显示暂缺；stale 仅旧值；carried 明示沿用', () => {
    render(
      <StressEvidence
        rows={[
          row({ id: 'eem', date: null, start: null, value: null }),
          row({ id: 'de', stale: true, carried: false, value: 90 }),
          row({ id: 'cash', stale: false, carried: true, value: 0.01 }),
        ]}
      />,
    )
    const region = screen.getByRole('region', { name: '压力旁证观察' })
    const eem = region.querySelector('[data-id="eem"]')
    expect(eem).toBeTruthy()
    expect(within(eem as HTMLElement).getAllByText('暂缺').length).toBeGreaterThanOrEqual(3)
    expect(within(region).getByText('旧值')).toBeTruthy()
    expect(within(region).queryByText('过期')).toBeNull()
    expect(within(region).getByText('沿用')).toBeTruthy()
    expect(region.querySelector('[data-id="de"]')?.getAttribute('data-stale')).toBe('true')
    expect(region.querySelector('[data-id="cash"]')?.getAttribute('data-carried')).toBe('true')
  })

  it('夹具覆盖七个 id 的元数据键与产品号注释', () => {
    const ids = Object.keys(EVIDENCE_META)
    expect(ids.sort()).toEqual(['cash', 'de', 'eem', 'hyg', 'ieac', 'ihyg', 'swap'].sort())
    expect(EVIDENCE_META.eem.links[0]!.href).toContain('/239637/')
    expect(EVIDENCE_META.hyg.links[0]!.href).toContain('/239565/')
    expect(EVIDENCE_META.ieac.links[0]!.href).toContain('/251726/')
    expect(EVIDENCE_META.ihyg.links[0]!.href).toContain('/251843/')
    expect(EVIDENCE_META.ieac.links.some(l => l.href.includes('/251736/'))).toBe(true)
  })
})
