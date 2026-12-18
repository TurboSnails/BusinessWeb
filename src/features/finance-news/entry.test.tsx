// 财经热点在投资页顶部快捷入口可达，不用先点进「市场观察」。
import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import InvestHub from '../../pages/InvestHub'

afterEach(() => cleanup())

describe('财经热点入口', () => {
  it('投资快捷入口有财经热点', () => {
    render(<MemoryRouter><InvestHub /></MemoryRouter>)
    const quick = screen.getByRole('navigation', { name: '投资快捷入口' })
    expect(within(quick).getByRole('link', { name: '财经热点' }).getAttribute('href')).toBe('/invest/news')
  })
})
