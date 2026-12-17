import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { EarningsCard } from './EarningsCard'
import { calendar, item } from './fixtures'

afterEach(() => cleanup())

describe('EarningsCard 日期状态', () => {
  it('尚未披露：confirmed 映射为已确认 / 预估日期', () => {
    render(<MemoryRouter><EarningsCard item={item({ confirmed: false })} inPool={false} sources={calendar().sources} /></MemoryRouter>)
    expect(screen.getByText('预估日期')).toBeTruthy()
    cleanup()
    render(<MemoryRouter><EarningsCard item={item({ confirmed: true })} inPool={false} sources={calendar().sources} /></MemoryRouter>)
    expect(screen.getByText('已确认')).toBeTruthy()
  })

  it('已有核实结果：标签写已公布，不再用预估/已确认掩盖结果', () => {
    const reported = item({
      confirmed: false,
      result: calendar().items.find(e => e.result)!.result,
    })
    render(<MemoryRouter><EarningsCard item={reported} inPool={false} sources={calendar().sources} /></MemoryRouter>)
    const card = screen.getByRole('article', { name: '英伟达 财报' })
    expect(card.textContent).toContain('已公布')
    expect(card.textContent).not.toContain('预估日期')
    expect(card.textContent).toContain('EPS $1.40')
    expect(card.textContent).toContain('已核实披露（日期为预估）')
  })

  it('当地日已过且无结果：标「日期已过，结果待核」，不当成已确认未来、也不写没发布', () => {
    const overdue = item({ code: 'LEN', name: '莱纳', date: '2026-11-16', confirmed: true, result: null })
    render(<MemoryRouter><EarningsCard item={overdue} inPool={false} sources={calendar().sources} localToday="2026-11-17" /></MemoryRouter>)
    const card = screen.getByRole('article', { name: '莱纳 财报' })
    expect(card.textContent).toContain('日期已过，结果待核')
    expect(card.textContent).not.toContain('已确认')
    expect(card.textContent).not.toContain('未发布')
    expect(card.textContent).not.toContain('没发布')
  })
})
