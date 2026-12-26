import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import MemoryTab from '../tabs/MemoryTab'
import { AteNavProvider } from '../nav'
import { memoryFixture } from './fixtures'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

function mockMemory({ missing = false, body = memoryFixture as unknown } = {}) {
  vi.stubGlobal('fetch', vi.fn(async () => {
    if (missing) return new Response('Not Found', { status: 404 })
    return Response.json(body)
  }))
}

function renderTab() {
  return render(
    <MemoryRouter>
      <AteNavProvider value={() => {}}>
        <MemoryTab />
      </AteNavProvider>
    </MemoryRouter>,
  )
}

describe('内存价格页签', () => {
  it('首屏句、卡片、走势图与外链', async () => {
    mockMemory()
    renderTab()
    const heading = await screen.findByRole('heading', { name: /一根 32GB 服务器内存条现在约 \$1,645/ })
    expect(heading.textContent).toMatch(/的 3\.7 倍/)
    expect(heading.textContent).toMatch(/最近一个月/)

    const cards = screen.getByRole('group', { name: '选择品类' })
    expect(within(cards).getAllByRole('button')).toHaveLength(5)
    expect(within(cards).getByRole('button', { name: /32GB 服务器内存条/ }).getAttribute('aria-pressed')).toBe('true')

    expect(screen.getByRole('img', { name: /32GB 服务器内存条 现货价走势/ })).toBeTruthy()
    fireEvent.click(within(cards).getByRole('button', { name: /DDR5 颗粒/ }))
    expect(screen.getByRole('img', { name: /DDR5 颗粒 现货价走势/ })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '按 1 月 = 100 对比' }))
    expect(screen.getByRole('button', { name: '看绝对美元价' }).getAttribute('aria-pressed')).toBe('true')

    expect(screen.getByRole('heading', { name: '怎么读这些数字' }).parentElement?.textContent).toMatch(/DDR5/)
    expect(screen.getByRole('link', { name: /美股数据中心/ }).getAttribute('href')).toBe('/invest/us-data?tab=memory')
    expect(screen.getByRole('link', { name: /投资建议 · 内存这一层/ }).getAttribute('href')).toContain('tab=invest')
    expect(screen.getByRole('link', { name: /美光/ }).getAttribute('href')).toBe('/research-notes/us/MU')
    expect(screen.getByText(/DRAMeXchange/)).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/NaN|undefined|Infinity/)
  })

  it('404 时友好空态，不冒 $0', async () => {
    mockMemory({ missing: true })
    renderTab()
    expect(await screen.findByText('数据暂时取不到')).toBeTruthy()
    expect(screen.queryByText('$0')).toBeNull()
    expect(screen.queryByText('$0.00')).toBeNull()
  })

  it('有文件但关键品类缺失时给空态', async () => {
    mockMemory({ body: { ...memoryFixture, items: [] } })
    renderTab()
    expect(await screen.findByText(/暂时没有可用的内存现货价/)).toBeTruthy()
    expect(screen.getByRole('link', { name: /美股数据中心/ })).toBeTruthy()
  })
})
