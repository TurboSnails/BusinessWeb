import React from 'react'
import { act, render } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useNavigate, type NavigateFunction } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ScrollManager, { resetScrollMemoryForTests, savedScroll } from './ScrollManager'

// jsdom 没有布局：scrollY / scrollHeight 由测试控制，scrollTo 按文档高度截断
let y = 0
let docHeight = 0
const scrollTo = vi.fn((a: number | ScrollToOptions, b?: number) => {
  const top = typeof a === 'number' ? (b ?? 0) : (a.top ?? 0)
  y = Math.max(0, Math.min(top, docHeight - window.innerHeight))
  window.dispatchEvent(new Event('scroll'))
})

function userScroll(to: number): void {
  y = to
  window.dispatchEvent(new Event('scroll'))
}

let nav: NavigateFunction
function Grab(): null {
  nav = useNavigate()
  return null
}

function renderAt(path: string): void {
  render(
    <MemoryRouter initialEntries={[path]}>
      <ScrollManager />
      <Grab />
      <Routes>
        <Route path="*" element={<p>page</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'Date'] })
  y = 0
  docHeight = 5000
  sessionStorage.clear()
  resetScrollMemoryForTests()
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => y })
  Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, get: () => docHeight })
  vi.stubGlobal('scrollTo', scrollTo)
  scrollTo.mockClear()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('ScrollManager', () => {
  it('PUSH 到新页面回到顶部；同页只改 search 不动；带 hash 不动', () => {
    renderAt('/radar')
    userScroll(3000)
    act(() => nav('/research-notes/cn/601816'))
    expect(y).toBe(0)

    userScroll(1200)
    act(() => nav('/research-notes/cn/601816?tab=fin'))
    expect(y).toBe(1200)

    act(() => nav('/invest/strategy#cs-matrix'))
    expect(y).toBe(1200)
  })

  it('POP 返回时恢复原位置：文档变高之前逐帧重试，够高后到位', async () => {
    renderAt('/radar')
    userScroll(3000)
    act(() => nav('/research-notes/cn/601816'))
    expect(y).toBe(0)

    // 返回时懒加载页尚未渲染，文档很矮
    docHeight = 1000
    act(() => nav(-1))
    await act(async () => { vi.advanceTimersByTime(100) })
    expect(y).toBe(1000 - window.innerHeight)

    // 数据到了，文档变高
    docHeight = 6000
    await act(async () => { vi.advanceTimersByTime(100) })
    expect(y).toBe(3000)
    // 稳定后结束，用户再滚就不再被拉回
    await act(async () => { vi.advanceTimersByTime(600) })
    userScroll(500)
    await act(async () => { vi.advanceTimersByTime(200) })
    expect(y).toBe(500)
  })

  it('同页页签切换后返回：回到上一个页签时的位置', async () => {
    renderAt('/invest/strategy-lab?tab=summary')
    userScroll(4000)
    act(() => nav('/invest/strategy-lab?tab=trend'))
    userScroll(800)
    act(() => nav(-1))
    await act(async () => { vi.advanceTimersByTime(600) })
    expect(y).toBe(4000)
  })

  it('恢复途中用户滚轮即停止，不和用户抢', async () => {
    renderAt('/radar')
    userScroll(3000)
    act(() => nav('/b'))
    docHeight = 1000
    act(() => nav(-1))
    await act(async () => { vi.advanceTimersByTime(50) })
    window.dispatchEvent(new Event('wheel'))
    userScroll(100)
    docHeight = 6000
    await act(async () => { vi.advanceTimersByTime(500) })
    expect(y).toBe(100)
  })

  it('位置写入 sessionStorage，按条目 key 与路径区分', () => {
    renderAt('/radar')
    userScroll(2500)
    act(() => { vi.advanceTimersByTime(300) })
    const raw = JSON.parse(sessionStorage.getItem('scroll-positions:v1') ?? '{}') as Record<string, { y: number; path: string }>
    const entry = Object.entries(raw).find(([, v]) => v.path === '/radar')
    expect(entry?.[1].y).toBe(2500)
    expect(savedScroll(entry![0], '/radar')).toBe(2500)
    expect(savedScroll(entry![0], '/other')).toBeNull()
  })

  it('sessionStorage 读写抛错时不报错，仍在内存里恢复', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
    expect(() => renderAt('/radar')).not.toThrow()
    userScroll(2000)
    act(() => { vi.advanceTimersByTime(300) })
    act(() => nav('/b'))
    act(() => nav(-1))
    await act(async () => { vi.advanceTimersByTime(600) })
    expect(y).toBe(2000)
  })
})
