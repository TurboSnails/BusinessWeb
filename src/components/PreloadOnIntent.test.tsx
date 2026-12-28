import React from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isWarming, lazy } from '../utils/lazyPage'
import PreloadOnIntent from './PreloadOnIntent'

const load = vi.fn(async () => ({ default: () => <p>页面</p> }))
const Page = lazy(() => load())
const routes = <><Route path="/invest/:id" element={<Page />} /><Route path="*" element={<p>404</p>} /></>

const setup = (links: JSX.Element): void => {
  render(<MemoryRouter><PreloadOnIntent routes={routes} />{links}</MemoryRouter>)
}

describe('碰到链接就先取那一页', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('指针扫过不取，停住才取；取过不再取第二次', async () => {
    setup(<><a href="/invest/a">甲</a><a href="/nowhere">乙</a></>)
    const a = screen.getByText('甲')
    fireEvent.pointerOver(a, { pointerType: 'mouse' })
    fireEvent.pointerOver(document.body, { pointerType: 'mouse' })
    vi.advanceTimersByTime(200)
    expect(load).not.toHaveBeenCalled()
    fireEvent.pointerOver(a, { pointerType: 'mouse' })
    vi.advanceTimersByTime(200)
    expect(load).toHaveBeenCalledTimes(1)
    fireEvent.touchStart(a)
    expect(load).toHaveBeenCalledTimes(1)
    fireEvent.touchStart(screen.getByText('乙'))
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('外站、新窗口的链接不取', () => {
    const other = lazy(load)
    render(<MemoryRouter><PreloadOnIntent routes={<Route path="/invest/:id" element={React.createElement(other)} />} />
      <a href="https://example.com/invest/a">外站</a><a href="/invest/a" target="_blank" rel="noreferrer">新窗口</a></MemoryRouter>)
    fireEvent.touchStart(screen.getByText('外站'))
    fireEvent.touchStart(screen.getByText('新窗口'))
    expect(load).not.toHaveBeenCalled()
  })

  it('取失败不影响眼前这一页，下次重新取', async () => {
    const flaky = vi.fn().mockRejectedValueOnce(new Error('Failed to fetch dynamically imported module')).mockResolvedValue({ default: () => null })
    const page = lazy(flaky)
    const first = page.preload()
    expect(isWarming()).toBe(true)
    await act(async () => { await first })
    expect(isWarming()).toBe(false)
    await page.preload()
    expect(flaky).toHaveBeenCalledTimes(2)
  })
})
