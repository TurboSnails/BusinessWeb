// @ts-ignore 测试环境在 Node 中运行，项目未安装 @types/node
import { readFileSync } from 'node:fs'
// @ts-ignore
import { resolve } from 'node:path'
import React from 'react'
import { render, screen, waitFor, cleanup } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import ResearchNotes from './ResearchNotes'
import CompanyDetail from './CompanyDetail'
import * as earnings from '../features/earnings/loadCalendar'
import { calendar, item } from '../features/earnings/fixtures'
import { loadBaseCompanies, loadCompanies, type Company } from '../data/companies'

let ndxCompanies: Company[] = []
import { NDX_CODES } from '../data/ndx100'
import { scenarioPriceText } from '../data/scenarioPrice'

beforeAll(async () => {
  ndxCompanies = await loadBaseCompanies('ndx')
  vi.stubGlobal('scrollTo', () => {})
  vi.stubGlobal('fetch', async (url: string) => {
    const u = String(url)
    const name = u.includes('us.json') ? 'us.json' : u.includes('hk.json') ? 'hk.json' : u.includes('adr.json') ? 'adr.json' : u.includes('lynch.json') ? 'lynch.json' : 'cn.json'
    const text = readFileSync(resolve('public/data', name), 'utf8')
    return { ok: true, json: async () => JSON.parse(text) } as Response
  })
})
afterEach(() => cleanup())

const renderAt = (path: string): void => {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/research-notes" element={<ResearchNotes />} />
        <Route path="/research-notes/:market/:code" element={<CompanyDetail />} />
      </Routes>
    </MemoryRouter>,
  )
}

const NEW_CODES = ['ALNY', 'ALAB', 'CCEP', 'CRWV', 'FER', 'MSTR', 'NBIS', 'RKLB', 'TRI']
const num = (s: string): number => Number(s.replace(/[^0-9.-]/g, ''))

describe('纳指100：单独分类', () => {
  it('新增 9 家都是 ndx 市场的手工研究页，含三情景、买入纪律与多空交锋', () => {
    expect(ndxCompanies.map(c => c.code).sort()).toEqual([...NEW_CODES].sort())
    for (const c of ndxCompanies) {
      expect(c.market).toBe('ndx')
      expect(c.scenarios?.map(s => s.name)).toEqual(['悲观', '基准', '乐观'])
      expect(c.discipline?.zone && c.discipline.invalid).toBeTruthy()
      expect(c.bullBear?.verdict).toBeTruthy()
      // Astera 只公布一块业务的收入，Strategy 只有比特币和软件两块
      expect((c.segments || []).length, c.code).toBeGreaterThanOrEqual(({ ALAB: 1, MSTR: 2 } as Record<string, number>)[c.code] ?? 3)
      expect((c.risk || []).length).toBeGreaterThanOrEqual(3)
      // ALNY 12-25 按第三季度重看过，缺的数写在关键数字「没有查到」一行
      expect(c.pitfalls?.some(x => x.includes('[MISSING]')) || c.metrics.some(([k]) => k === '没有查到'), c.code).toBe(true)
    }
  })

  it('情景价相对现价的涨跌幅与价格锚点自洽（容差 1 个百分点）', () => {
    for (const c of ndxCompanies) {
      const anchor = c.metrics.find(([k]) => k === '价格锚点')?.[1] ?? ''
      const price = num(anchor.match(/US\$([0-9.]+)/)?.[1] ?? '')
      expect(price, c.code).toBeGreaterThan(0)
      for (const s of c.scenarios || []) {
        const p = num(scenarioPriceText(s.price).replace('US$', ''))
        const pct = (p / price - 1) * 100
        expect(Math.abs(pct - num(s.change)), `${c.code} ${s.name}`).toBeLessThan(1)
      }
      const [bear, base, bull] = (c.scenarios || []).map(s => num(scenarioPriceText(s.price).replace('US$', '')))
      expect(bear).toBeLessThan(base)
      expect(base).toBeLessThan(bull)
    }
  })

  it('盈亏比说明与情景价一致：P 在悲观与基准之间时按 (Base−P)/(P−Bear) 的 2:1 反推门槛价', () => {
    for (const c of ndxCompanies) {
      const price = num((c.metrics.find(([k]) => k === '价格锚点')?.[1] ?? '').match(/US\$([0-9.]+)/)?.[1] ?? '')
      const [bear, base] = (c.scenarios || []).map(s => num(scenarioPriceText(s.price).replace('US$', '')))
      const pStar = (base + 2 * bear) / 3
      // 现价已经高过基准价的，盈亏比说明里不写门槛，写在「多便宜才考虑」里
      const stated = num((c.ratioNote ?? '').match(/约 US\$([0-9.]+)/)?.[1] ?? (c.discipline?.zone ?? '').match(/^约 ([0-9.]+) 美元/)?.[1] ?? '')
      expect(Math.abs(stated - pStar), c.code).toBeLessThan(0.1)
      // 现价未达到 2:1 门槛的评级不得是优先关注/买入
      if (price > pStar) expect(c.rating).toMatch(/^(观察|回避|等待证据)/)
    }
  })

  it('纳指 100 使用调整后的 101 只证券，新入且没有研究页的公司单列', async () => {
    expect(NDX_CODES).toHaveLength(101)
    expect(new Set(NDX_CODES).size).toBe(101)
    expect(new Set(NDX_CODES.map(code => code === 'GOOG' ? 'GOOGL' : code)).size).toBe(100)
    const [us, adr] = await Promise.all([loadCompanies('us'), loadCompanies('adr')])
    const known = new Set([...us, ...adr, ...ndxCompanies].map(c => c.code))
    expect(NDX_CODES.filter(c => !known.has(c))).toEqual(['MDLN'])
    expect(NDX_CODES).not.toContain('ALNY')
    expect(NDX_CODES).toContain('GM')
  })

  it('页签列出已研究的当期成分并说明缺页', async () => {
    renderAt('/research-notes?tab=category&m=ndx')
    await waitFor(() => expect(screen.getAllByText(/Astera/).length).toBeGreaterThan(0), { timeout: 8000 })
    expect(screen.getByRole('button', { name: '纳指100' })).toBeTruthy()
    expect(screen.getAllByText('纳指新增').length).toBe(7)
    expect(screen.getAllByText('同属标普500').length).toBeGreaterThan(40)
    expect(screen.getAllByRole('button', { name: /^全部 100$/ }).length).toBeGreaterThan(0)
    cleanup()
    // HONA 2026-06-29 已进标普500：手工研究页归 us 分组（不再另存 ndx:HONA，security-master 里只有一条 US.HONA），纳指页签按代码引用
    const us = await loadCompanies('us')
    expect(us.filter(c => NEW_CODES.includes(c.code))).toEqual([])
    const hona = us.find(c => c.code === 'HONA')
    expect(hona?.auto).toBe(false)
    expect(hona?.scenarios?.map(s => s.name)).toEqual(['悲观', '基准', '乐观'])
    expect(ndxCompanies.some(c => c.code === 'HONA')).toBe(false)
  })

  it('公司页展示交易所当地仍待披露的日程和日期口径，两个 DCF 入口保留同一价格日期', async () => {
    const upcoming = item({ code: 'ALNY', date: '2099-11-30', confirmed: false, carried: true })
    const past = item({ code: 'ALNY', date: '2020-01-02' })
    const spy = vi.spyOn(earnings, 'useEarningsCalendar').mockReturnValue({
      cal: calendar({ today: '2020-01-01', items: [past, upcoming] }), loading: false,
    })
    try {
      renderAt('/research-notes/ndx/ALNY')
      const event = await screen.findByRole('link', { name: /2099-11-30/ })
      expect(event.textContent).toContain('预估')
      expect(event.closest('div')!.textContent).toMatch(/下次财报.*沿用 2026-11-14/)
      expect(event.getAttribute('href')).toBe('/earnings')
      const top = screen.getByRole('link', { name: 'DCF 估值' }).getAttribute('href')!
      const quick = screen.getByRole('link', { name: /去完整 DCF/, hidden: true }).getAttribute('href')
      expect(quick).toBe(top)
      expect(new URL(top, 'https://example.org').searchParams.get('priceDate')).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    } finally { spy.mockRestore() }
  })

  it('调出公司的研究页仍可打开，保留三情景并更新归属', async () => {
    renderAt('/research-notes/ndx/ALNY')
    await waitFor(() => expect(screen.getAllByText(/多便宜才考虑/).length).toBeGreaterThan(0), { timeout: 8000 })
    expect(screen.getAllByText(/ALNY · 美股/).length).toBeGreaterThan(0)
    expect(screen.queryByText('程序化研究页')).toBeNull()
    expect(screen.getAllByText(/Bear/).length).toBeGreaterThan(0)
  })
})
