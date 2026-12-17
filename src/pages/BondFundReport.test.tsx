import React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import BondFundReport, { BOND_REPORT_DATE } from './BondFundReport'
import reportHtml from '../content/bond-fund-recommendation.html?raw'

afterEach(cleanup)

describe('债基推荐报告存档页', () => {
  it('醒目标出存档日期，并给每个二级标题一个目录锚点', () => {
    render(<MemoryRouter><BondFundReport /></MemoryRouter>)
    expect(screen.getByRole('note').textContent).toContain(BOND_REPORT_DATE)
    expect(screen.getByRole('note').textContent).toContain('存档')
    const nav = screen.getByRole('navigation', { name: '债基报告目录' })
    const links = [...nav.querySelectorAll('a')]
    expect(links.length).toBeGreaterThanOrEqual(3)
    for (const h of document.querySelectorAll('article h2')) expect(h.id).toMatch(/^bond-report-sec-\d+$/)
    for (const a of links) expect(document.getElementById(a.getAttribute('href')!.slice(1))).not.toBeNull()
  })

  it('原文标题与文字一字不少（只补了 id）', () => {
    render(<MemoryRouter><BondFundReport /></MemoryRouter>)
    const article = document.querySelector('article')!
    const h2s = [...article.querySelectorAll('h2')].map(h => h.textContent)
    const source = [...reportHtml.matchAll(/<h2>([\s\S]*?)<\/h2>/g)].map(m => m[1].replace(/<[^>]+>/g, ''))
    expect(h2s.map(t => t!.replace(/\s/g, ''))).toEqual(source.map(t => t.replace(/&lt;/g, '<').replace(/\s/g, '')))
    expect(article.textContent).toContain('一句话核心结论')
  })
})
