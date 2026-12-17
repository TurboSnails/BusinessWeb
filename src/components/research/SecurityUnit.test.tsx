import React from 'react'
import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it } from 'vitest'
import SecurityUnit from './SecurityUnit'

function show(market: string, code: string) {
  return render(<MemoryRouter><SecurityUnit market={market} code={code} /></MemoryRouter>).container
}

it('两地研究页互链，原件、申报日和核对日分列', () => {
  const jd = show('adr', 'JD')
  expect(jd.textContent).toContain('1 份 ADS 对应 2 股 A 类普通股')
  expect(jd.querySelector('a[href="/research-notes/hk/09618"]')).toBeTruthy()
  expect(jd.querySelector('a[target="_blank"]')?.getAttribute('href')).toMatch(/^https:\/\/www\.sec\.gov\/Archives\/edgar\/data\/1549802\//)
  expect(jd.textContent).toContain('20-F 原件（2026-04-16）')
  expect(jd.textContent).toContain('核对日 2026-12-17')
  expect(show('hk', '09618').querySelector('a[href="/research-notes/adr/JD"]')).toBeTruthy()
  expect(show('hk', '06618').textContent).toBe('')
  expect(show('cn', '09618').textContent).toBe('')
})

it('保留反向比例、优先股和直接上市股份的区别', () => {
  expect(show('adr', 'TAL').textContent).toContain('3 份 ADS 对应 1 股')
  expect(show('adr', 'ITUB').textContent).toContain('优先股')
  expect(show('hk', '09987').textContent).toContain('直接交易普通股')
  expect(show('adr', 'ASML').querySelector('a[href^="/research-notes/"]')).toBeNull()
})
