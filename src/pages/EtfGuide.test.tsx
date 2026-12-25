import React from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import EtfGuide from './EtfGuide'
import { ETF_SCHOOLS } from '../data/etfGuide'

function articleFor(ticker: string): HTMLElement {
  const heading = screen.getByRole('heading', { level: 3, name: ticker })
  const article = heading.closest('article')
  if (!article) throw new Error(`no article for ${ticker}`)
  return article
}

describe('EtfGuide', () => {
  it('最上面先给大白话结论：先自测再比较大盘基金，加倍和反向的别碰', () => {
    render(<MemoryRouter><EtfGuide /></MemoryRouter>)
    const card = screen.getByTestId('etf-guide-plain')
    expect(card.textContent).toContain('想长期投资，又不想挑个股？')
    expect(within(card).getByRole('link', { name: '入门自测' }).getAttribute('href')).toBe('/invest/start#start-assessment')
    expect(card.textContent).toContain('适合长期投股票，再比较美国大盘基金')
    expect(card.textContent).toContain('别碰')
    expect(within(card).getByRole('link', { name: 'VOO 和 VTI' }).getAttribute('href')).toBe('#broad')
    for (const t of ['VOO', 'SPMO', 'MAGS', 'SOXX', 'SMH', 'DRAM']) {
      expect(screen.getByRole('heading', { name: t })).toBeTruthy()
    }
  })

  it('每一类默认收起；点目录或顶部的 VOO 和 VTI 会打开对应的一类', () => {
    render(<MemoryRouter><EtfGuide /></MemoryRouter>)
    const open = () => [...document.querySelectorAll<HTMLDetailsElement>('.etf-school > details')].filter(d => d.open).map(d => d.parentElement!.id)
    expect(open()).toEqual([])
    fireEvent.click(screen.getByRole('link', { name: 'VOO 和 VTI' }))
    expect(open()).toEqual(['broad'])
    fireEvent.click(document.querySelector('.etf-guide__nav a[href="#leverage"]')!)
    expect(open()).toEqual(['broad', 'leverage'])
  })

  it('一眼能看到的文字不用行话', () => {
    for (const s of ETF_SCHOOLS) {
      for (const text of [s.idea, ...s.etfs.flatMap(e => [e.focus, e.fit, e.risk])]) {
        expect(text).not.toMatch(/敞口|久期|回撤|底仓|市值加权|跟踪误差|折溢价|路径依赖|卫星仓位|超额|流动性|信用利差|低波动因子/)
      }
    }
  })

  it('ticker 不重复，每条都有风险说明', () => {
    const all = ETF_SCHOOLS.flatMap(s => s.etfs)
    expect(new Set(all.map(e => e.ticker)).size).toBe(all.length)
    for (const e of all) expect(e.risk.length, e.ticker).toBeGreaterThan(5)
  })

  it('按品类分层：每个原有锚点和每只 ETF 都在，跟踪、适合、风险文字不丢，并串联清单、比较与笔记', () => {
    render(<MemoryRouter><EtfGuide /></MemoryRouter>)
    const nav = screen.getByRole('navigation', { name: 'ETF 流派目录' })
    expect(within(nav).getAllByRole('link')).toHaveLength(ETF_SCHOOLS.length)
    for (const school of ETF_SCHOOLS) {
      expect(document.getElementById(school.id), school.id).toBeTruthy()
      expect(within(nav).getAllByRole('link').some(a => a.getAttribute('href') === `#${school.id}`)).toBe(true)
    }
    const text = document.body.textContent ?? ''
    for (const etf of ETF_SCHOOLS.flatMap(s => s.etfs)) {
      expect(screen.getAllByRole('heading', { level: 3, name: etf.ticker }).length).toBeGreaterThan(0)
      for (const part of [etf.tracks, etf.fit, etf.risk, etf.intro, etf.focus]) expect(text).toContain(part)
    }
    expect(document.querySelectorAll('.etf-layer').length).toBe(4)
    const hrefs = screen.getAllByRole('link').map(a => a.getAttribute('href'))
    expect(hrefs).toEqual(expect.arrayContaining(['/industry-etf', '/invest/tech-etf-compare', '/notes', '/notes?kind=broad', '/notes?kind=sector']))
  })

  it('页头动态显示已附出处条目/总数；有 verification 的卡片标核验日与可点原件，无出处不误称已核验', () => {
    render(<MemoryRouter><EtfGuide /></MemoryRouter>)
    const all = ETF_SCHOOLS.flatMap(s => s.etfs)
    const sourced = all.filter(e => e.verification && e.verification.sources.length > 0)
    expect(screen.getByText(`已附出处 ${sourced.length}/${all.length}`)).toBeTruthy()

    const voo = articleFor('VOO')
    expect(within(voo).getByText('核验日 2026-10-13')).toBeTruthy()
    expect(within(voo).getByText('资料日期 2026-04-28')).toBeTruthy()
    const vooLink = within(voo).getByRole('link', { name: 'VOO 原件 sec.gov，资料日期 2026-04-28' })
    expect(vooLink.getAttribute('href')).toBe(
      'https://www.sec.gov/Archives/edgar/data/36405/000003640526000183/f44783d1.htm',
    )
    expect(vooLink.getAttribute('target')).toBe('_blank')
    expect(vooLink.getAttribute('rel')).toMatch(/noopener/)
    expect(vooLink.getAttribute('rel')).toMatch(/noreferrer/)
    expect(vooLink.textContent).toBe('sec.gov')

    for (const etf of all) {
      const card = within(articleFor(etf.ticker))
      const links = card.queryAllByRole('link', { name: /原件/ })
      expect(links.map(a => a.getAttribute('href'))).toEqual(etf.verification?.sources.map(s => s.url) ?? [])
      expect(Boolean(card.queryByText(/核验日 /))).toBe(Boolean(etf.verification))
    }
  })

  it('两条来源均可点，域名可读，asOf 与核验日分清', () => {
    render(<MemoryRouter><EtfGuide /></MemoryRouter>)
    const qqq = articleFor('QQQ')
    expect(within(qqq).getByText('核验日 2026-10-13')).toBeTruthy()
    expect(within(qqq).getByText('资料日期 2025-12-22')).toBeTruthy()

    const withAsOf = within(qqq).getByRole('link', {
      name: 'QQQ 原件 invesco.com，资料日期 2025-12-22',
    })
    expect(withAsOf.getAttribute('href')).toBe(
      'https://www.invesco.com/qqq-etf/en/market-outlook/whats-new-about-qqq.html',
    )
    expect(withAsOf.textContent).toBe('invesco.com')

    const withoutAsOf = within(qqq).getByRole('link', { name: /^QQQ 原件 invesco\.com$/ })
    expect(withoutAsOf.getAttribute('href')).toBe('https://www.invesco.com/qqq-etf/en/home.html')
    expect(withoutAsOf.textContent).toBe('invesco.com')
    expect(within(qqq).getAllByRole('link', { name: /原件/ })).toHaveLength(2)
  })
})
