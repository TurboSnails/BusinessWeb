import React, { useState } from 'react'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PlainFold from './PlainFold'
import { resetScrollMemoryForTests } from './ScrollManager'
import ScrollToHash from './ScrollToHash'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function LateAnchor(): JSX.Element {
  const [ready, setReady] = useState(false)
  // 模拟异步正文：首屏没有目标，稍后才挂上
  React.useEffect(() => {
    const t = window.setTimeout(() => setReady(true), 30)
    return () => window.clearTimeout(t)
  }, [])
  return (
    <div>
      <p>top</p>
      {ready && <section id="cs-matrix">九种状态</section>}
    </div>
  )
}

function HashClicker(): JSX.Element {
  const nav = useNavigate()
  return (
    <div>
      <button type="button" onClick={() => nav('#cs-matrix')}>去矩阵</button>
      <button type="button" onClick={() => nav('?view=full#cs-matrix', { state: { keepReadingPosition: true } })}>切换阅读</button>
      <section id="cs-matrix" style={{ marginTop: 2000 }}>九种状态</section>
    </div>
  )
}

describe('ScrollToHash', () => {
  it('目标在收起的块里时先打开：指到块本身、标题、块里的内容都行；别的块不动', () => {
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = vi.fn()
    for (const hash of ['#a', '#a-title', '#inside']) {
      const view = render(
        <MemoryRouter initialEntries={[`/x${hash}`]}>
          <PlainFold id="a" title="甲" plain="一句话。"><details><summary>更细</summary><p id="inside">内容</p></details></PlainFold>
          <PlainFold id="b" title="乙" plain="一句话。"><p>内容</p></PlainFold>
          <ScrollToHash />
        </MemoryRouter>,
      )
      expect(document.querySelector<HTMLDetailsElement>('#a > details')!.open, hash).toBe(true)
      expect(document.querySelector<HTMLDetailsElement>('#b > details')!.open, hash).toBe(false)
      expect(document.getElementById('inside')!.closest('details')!.open).toBe(hash === '#inside')
      view.unmount()
    }
    Element.prototype.scrollIntoView = original
  })

  it('返回或刷新时恢复原来的位置，但收起的块仍会打开', () => {
    sessionStorage.setItem('scroll-positions:v1', JSON.stringify({ default: { y: 900, path: '/x', t: 1 } }))
    resetScrollMemoryForTests()
    const jump = vi.fn()
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = jump
    render(
      <MemoryRouter initialEntries={[{ pathname: '/x', hash: '#a', key: 'default' }]}>
        <PlainFold id="a" title="甲" plain="一句话。"><p>内容</p></PlainFold>
        <ScrollToHash />
      </MemoryRouter>,
    )
    expect(document.querySelector<HTMLDetailsElement>('#a > details')!.open).toBe(true)
    expect(jump).not.toHaveBeenCalled()
    Element.prototype.scrollIntoView = original
    sessionStorage.clear()
    resetScrollMemoryForTests()
  })

  it('点同一页的 #锚点 每次都先打开那一块，不只第一次；网址没变也管用', () => {
    const view = render(
      <MemoryRouter>
        <a href="#a">去甲</a><a href="#inside-b">去乙里面</a><a href="https://example.com/#a">别的网站</a>
        <PlainFold id="a" title="甲" plain="一句话。"><p>内容</p></PlainFold>
        <PlainFold id="b" title="乙" plain="一句话。"><p id="inside-b">内容</p></PlainFold>
        <ScrollToHash />
      </MemoryRouter>,
    )
    const a = document.querySelector<HTMLDetailsElement>('#a > details')!, b = document.querySelector<HTMLDetailsElement>('#b > details')!
    fireEvent.click(view.getByText('别的网站'))
    expect([a.open, b.open]).toEqual([false, false])
    fireEvent.click(view.getByText('去甲'))
    expect([a.open, b.open]).toEqual([true, false])
    fireEvent.click(view.getByText('去乙里面'))
    expect([a.open, b.open]).toEqual([true, true])
    a.open = false
    fireEvent.click(view.getByText('去甲'))
    expect(a.open).toBe(true)
  })

  it('异步挂载后滚到 hash 目标', async () => {
    const scrollIntoView = vi.fn()
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scrollIntoView

    render(
      <MemoryRouter initialEntries={['/invest/strategy#cs-matrix']}>
        <ScrollToHash />
        <Routes>
          <Route path="/invest/strategy" element={<LateAnchor />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(document.getElementById('cs-matrix')).toBeNull()
    await waitFor(() => expect(document.getElementById('cs-matrix')).toBeTruthy())
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled())
    Element.prototype.scrollIntoView = original
  })

  it('阅读切换已恢复段落位置时不重复跳到标题', () => {
    render(<MemoryRouter initialEntries={['/article']}><ScrollToHash /><HashClicker /></MemoryRouter>)
    const heading = document.getElementById('cs-matrix')!
    heading.scrollIntoView = vi.fn()
    act(() => document.querySelectorAll('button')[1].click())
    expect(heading.scrollIntoView).not.toHaveBeenCalled()
  })

  it('同页点锚点时也会滚到目标（不挡返回键改 hash）', async () => {
    const scrollIntoView = vi.fn()
    Element.prototype.scrollIntoView = scrollIntoView

    render(
      <MemoryRouter initialEntries={['/invest/strategy']}>
        <ScrollToHash />
        <Routes>
          <Route path="/invest/strategy" element={<HashClicker />} />
        </Routes>
      </MemoryRouter>,
    )

    expect(scrollIntoView).not.toHaveBeenCalled()
    await act(async () => {
      document.querySelector('button')?.click()
    })
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled())
  })
})
