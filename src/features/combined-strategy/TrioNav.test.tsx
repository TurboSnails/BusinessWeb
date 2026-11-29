import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import TrioNav, { trioRedundantWithPills } from './TrioNav'

afterEach(cleanup)

describe('TrioNav 与同组药丸去重', () => {
  it('研究中 / 通过检验所在组的药丸已含这两项 → 标为重复（窄屏收起）', () => {
    expect(trioRedundantWithPills('/invest/strategy-lab')).toBe(true)
    expect(trioRedundantWithPills('/invest/verified')).toBe(true)
  })

  it('宏观攻守 / 市场雷达 / 综合策略的药丸没有这两项 → 照常显示', () => {
    for (const p of ['/invest/macro-posture', '/invest/market-radar', '/invest/strategy']) {
      expect(trioRedundantWithPills(p), p).toBe(false)
    }
  })

  it('类名随页面变化，链接本身不变', () => {
    render(<MemoryRouter initialEntries={['/invest/verified']}><TrioNav /></MemoryRouter>)
    const nav = screen.getByRole('navigation', { name: '策略相关页面' })
    expect(nav.className).toBe('trio-nav trio-nav--redundant')
    cleanup()
    render(<MemoryRouter initialEntries={['/invest/market-radar']}><TrioNav /></MemoryRouter>)
    expect(screen.getByRole('navigation', { name: '策略相关页面' }).className).toBe('trio-nav')
  })
})
