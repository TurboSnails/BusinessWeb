import React from 'react'
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AnchorNav, { activeSectionFromTops, measureActiveSection } from './AnchorNav'

const ITEMS = [
  { id: 'a', label: '结论' },
  { id: 'b', label: '指标' },
  { id: 'c', label: '风格' },
] as const

function rect(top: number, height = 40): DOMRect {
  return { top, bottom: top + height, left: 0, right: 0, width: 0, height, x: 0, y: top, toJSON: () => ({}) } as DOMRect
}

/** 在文档里放三个区块，并按给定顶边模拟布局 */
function mountSections(tops: Record<string, number>, scrollMargin = '0px'): void {
  for (const { id } of ITEMS) {
    const el = document.createElement('section')
    el.id = id
    el.style.scrollMarginTop = scrollMargin
    el.getBoundingClientRect = () => rect(tops[id])
    document.body.appendChild(el)
  }
}

function setScroll(y: number, viewport: number, docHeight: number): void {
  Object.defineProperty(window, 'scrollY', { configurable: true, value: y })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: viewport })
  Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: docHeight })
}

beforeEach(() => setScroll(500, 800, 5000))
afterEach(() => {
  cleanup()
  document.querySelectorAll('section').forEach(el => el.remove())
})

describe('activeSectionFromTops', () => {
  it('顶边最后越过导航下沿的区块高亮；都没越过时高亮第一项', () => {
    expect(activeSectionFromTops([20, 80, 120], ['a', 'b', 'c'], 100)).toBe('b')
    expect(activeSectionFromTops([120, 400, 700], ['a', 'b', 'c'], 100)).toBe('a')
  })
})

describe('measureActiveSection', () => {
  it('锚点跳转落在 scroll-margin-top 处（低于导航下沿）时，仍算已到该区块', () => {
    // 导航下沿 100；scroll-margin 120 → 跳到「风格」后其顶边在 120，不该还停在「指标」
    const nav = document.createElement('nav')
    nav.getBoundingClientRect = () => rect(56, 44)
    mountSections({ a: -900, b: -300, c: 120 }, '120px')
    expect(measureActiveSection(['a', 'b', 'c'], nav)).toBe('c')
  })

  it('区块顶边还在基准线下方较远时不提前切换', () => {
    const nav = document.createElement('nav')
    nav.getBoundingClientRect = () => rect(56, 44)
    mountSections({ a: -900, b: -300, c: 400 }, '120px')
    expect(measureActiveSection(['a', 'b', 'c'], nav)).toBe('b')
  })

  it('滚到页底时，已露出的最后一个短区块高亮', () => {
    setScroll(4200, 800, 5000)
    const nav = document.createElement('nav')
    nav.getBoundingClientRect = () => rect(56, 44)
    mountSections({ a: -2000, b: -200, c: 600 })
    expect(measureActiveSection(['a', 'b', 'c'], nav)).toBe('c')
  })
})

describe('AnchorNav 组件', () => {
  it('按前缀生成类名，带无障碍名称，高亮项 aria-current=location', () => {
    mountSections({ a: 300, b: 900, c: 1500 })
    render(<AnchorNav items={ITEMS} classPrefix="cs-toc" label="页内导航" />)
    const nav = screen.getByRole('navigation', { name: '页内导航' })
    expect(nav.className).toBe('cs-toc')
    expect(nav.firstElementChild?.className).toBe('cs-toc__scroll')
    const links = screen.getAllByRole('link')
    expect(links.map(a => a.getAttribute('href'))).toEqual(['#a', '#b', '#c'])
    expect(links[0].getAttribute('aria-current')).toBe('location')
    expect(links[0].className).toBe('cs-toc__link is-active')
  })

  it('滚动后高亮项变化，并把它横向滚进横条可视区', () => {
    const tops = { a: 300, b: 900, c: 1500 }
    mountSections(tops)
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => { cb(0); return 1 })
    render(<AnchorNav items={ITEMS} classPrefix="mr-toc" />)
    const scroller = document.querySelector<HTMLElement>('.mr-toc__scroll')!
    let left = 0
    Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 100 })
    Object.defineProperty(scroller, 'scrollWidth', { configurable: true, value: 400 })
    Object.defineProperty(scroller, 'scrollLeft', { configurable: true, get: () => left, set: (v: number) => { left = v } })
    const third = screen.getByRole('link', { name: '风格' })
    Object.defineProperty(third, 'offsetParent', { configurable: true, value: scroller })
    Object.defineProperty(third, 'offsetLeft', { configurable: true, value: 300 })
    Object.defineProperty(third, 'offsetWidth', { configurable: true, value: 60 })

    tops.a = -2000; tops.b = -1000; tops.c = 10
    act(() => { window.dispatchEvent(new Event('scroll')) })
    expect(third.getAttribute('aria-current')).toBe('location')
    // 居中目标 300 + 30 - 50 = 280，未超过最大 300
    expect(left).toBe(280)
    raf.mockRestore()
  })
})
