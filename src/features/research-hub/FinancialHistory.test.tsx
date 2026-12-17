import React from 'react'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FinancialHistory } from './FinancialHistory.tsx'
import { resetFinancialHistoryCache } from './financialHistory.ts'
import { resetDataJsonCache } from '../../utils/dataJson.ts'
import type { PrefillItem } from '../dcf/autofill.ts'

const YI = 1e8

function prefillBody(items: PrefillItem[]) {
  return {
    schemaVersion: 1,
    source: [{ id: 'test', url: 'https://example.test', fetchedAt: '2026-12-17T00:00:00.000Z' }],
    asOf: '2026-12-16',
    generatedAt: '2026-12-17T00:00:00.000Z',
    frequency: 'daily',
    expectedLagDays: 3,
    calendar: 'us',
    units: { 'items[].px': '上市地币种（见 items[].ccy）' },
    currency: null,
    status: 'complete',
    riskFree: {
      cn: { value: 1.5, date: '2026-12-16', label: '中国10年期国债' },
      us: { value: 4.8, date: '2026-12-15', label: '美国10年期国债' },
    },
    universe: items.length,
    issues: [],
    items,
  }
}

const moutai: PrefillItem = {
  m: 'cn', c: '600519', n: '贵州茅台', g: [], px: 1400, pxDate: '2026-12-16', ccy: 'CNY',
  fy: '2025-12-31',
  years: [
    ['2025', 1688 * YI, 615 * YI, 31 * YI, null, null, 0, 823 * YI, 2446 * YI],
    ['2024', 1709 * YI, 925 * YI, 47 * YI, null, null, null, 800 * YI, 2200 * YI],
  ],
  ttm: { end: '2026-09-30', rev: 1710 * YI, ocf: 1000 * YI, capex: 20 * YI, sbc: null, int: 0, ni: 820 * YI },
  cash: 100 * YI, inv: 0, debt: 0, shares: 12 * YI, interest: 0, pretax: 1000 * YI, tax: 250 * YI,
  ebitda: 900 * YI, ni: 823 * YI, beta: 1, betaRaw: 1, betaWeeks: 52,
  src: 'https://emweb.securities.eastmoney.com/x', at: '2026-12-15', cfc: 'CNY',
}

const bank: PrefillItem = {
  ...moutai,
  m: 'cn', c: '000001', n: '平安银行', fin: true, org: '银行',
  years: [['2025', 130 * YI, 300 * YI, 3 * YI, 4 * YI, null, null, 42 * YI, 450 * YI]],
  ttm: { end: '2026-09-30', rev: 133 * YI, ocf: 500 * YI, capex: 2 * YI, sbc: null, int: null, ni: 43 * YI },
}

describe('FinancialHistory', () => {
  beforeEach(() => {
    resetFinancialHistoryCache()
    resetDataJsonCache()
    vi.stubGlobal('fetch', vi.fn(async (url: RequestInfo) => {
      const href = String(url)
      if (!href.includes('dcf-prefill')) return new Response('no', { status: 404 })
      return new Response(JSON.stringify(prefillBody([moutai, bank])), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })
    }))
    // 测试里强制可见，避免依赖 IntersectionObserver
    vi.stubGlobal('IntersectionObserver', class {
      constructor(private cb: IntersectionObserverCallback) {}
      observe() { this.cb([{ isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver) }
      unobserve() {}
      disconnect() {}
      takeRecords() { return [] }
      root = null
      rootMargin = ''
      thresholds = []
    })
  })
  afterEach(() => {
    resetFinancialHistoryCache()
    resetDataJsonCache()
    vi.unstubAllGlobals()
  })

  it('根节点 id / data-cd-title，展示逐年与 TTM，缺失不当零', async () => {
    const { container } = render(<FinancialHistory market="cn" code="600519" />)
    const root = container.querySelector('#cd-financial-history')
    expect(root?.getAttribute('data-cd-title')).toBe('财务历史')
    await waitFor(() => expect(screen.getByRole('table')).toBeTruthy())
    expect(screen.getByText('TTM')).toBeTruthy()
    expect(screen.getByText(/表中金额为 CNY/)).toBeTruthy()
    expect(screen.getByText(/报表币种 CNY/)).toBeTruthy()
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('金融企业 FCF 列为空且说明不适用', async () => {
    render(<FinancialHistory market="cn" code="000001" />)
    await waitFor(() => expect(screen.getByText(/自由现金流（不适用）/)).toBeTruthy())
    expect(screen.getByText(/一般企业的自由现金流公式不适用/)).toBeTruthy()
  })

  it('换股重置，不串上一家', async () => {
    const { rerender } = render(<FinancialHistory market="cn" code="600519" />)
    await waitFor(() => expect(screen.getByText(/表中金额为 CNY/)).toBeTruthy())
    rerender(<FinancialHistory market="cn" code="000001" />)
    await waitFor(() => expect(screen.getByText(/自由现金流（不适用）/)).toBeTruthy())
    expect(screen.getByRole('note').textContent).toContain('银行')
    expect(screen.getByRole('note').textContent).not.toMatch(/1688|贵州/)
    expect(screen.getByText('130 亿元')).toBeTruthy()
  })

  it('无数据时短说明', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(prefillBody([])), {
      status: 200, headers: { 'content-type': 'application/json' },
    })))
    resetFinancialHistoryCache()
    resetDataJsonCache()
    render(<FinancialHistory market="cn" code="999999" />)
    await waitFor(() => expect(screen.getByText(/暂无财务历史/)).toBeTruthy())
  })

  it('无 IntersectionObserver 时可手动加载', async () => {
    vi.stubGlobal('IntersectionObserver', undefined)
    resetFinancialHistoryCache()
    resetDataJsonCache()
    render(<FinancialHistory market="cn" code="600519" />)
    expect(screen.getByRole('button', { name: '加载财务历史' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '加载财务历史' }))
    await waitFor(() => expect(screen.getByRole('table')).toBeTruthy())
  })
})
