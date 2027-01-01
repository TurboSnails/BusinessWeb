import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Header from './Header'

afterEach(() => {
  cleanup()
  document.body.style.overflow = ''
})

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Header />
    </MemoryRouter>
  )

describe('Header', () => {
  it('有「搜索全站」按钮', () => {
    renderAt('/')
    expect(screen.getAllByRole('button', { name: /搜索全站/ }).length).toBeGreaterThan(0)
  })

  it('品牌名是Live，链接回首页', () => {
    renderAt('/invest')
    const brand = screen.getByRole('link', { name: /Live/ })
    expect(brand.getAttribute('href')).toBe('/')
  })

  it('主导航含四个内容栏目与目录', () => {
    renderAt('/')
    const nav = screen.getByRole('navigation', { name: '主导航' })
    expect(within(nav).getAllByRole('link').map(a => a.textContent)).toEqual([
      '首页', '投资', 'AI实验室', '自由之路', '博客', '全站目录', '关于',
    ])
  })

  it('旧页面路径点亮「投资」', () => {
    renderAt('/sector-rotation')
    const nav = screen.getByRole('navigation', { name: '主导航' })
    const active = within(nav).getAllByRole('link').filter(a => a.getAttribute('aria-current') === 'page')
    expect(active.map(a => a.textContent)).toEqual(['投资'])
  })

  it('点击投资时取消悬停计时，选中底色跟随当前栏目', async () => {
    vi.useFakeTimers()
    try {
      renderAt('/')
      const nav = screen.getByRole('navigation', { name: '主导航' })
      const link = within(nav).getByRole('link', { name: '投资' })
      expect(nav.querySelector('.site-nav__marker')?.parentElement?.textContent).toBe('首页')
      fireEvent.pointerOver(link, { pointerType: 'mouse' })
      await act(() => vi.advanceTimersByTimeAsync(180))
      fireEvent.pointerDown(link, { pointerType: 'mouse' })
      await act(() => vi.advanceTimersByTimeAsync(400))
      expect(screen.queryByRole('group', { name: '投资的全部功能' })).toBeNull()
      fireEvent.click(link)
      expect(nav.querySelector('.site-nav__marker')?.parentElement).toBe(link)
    } finally {
      vi.useRealTimers()
    }
  })

  it('停在投资上仍可展开菜单，点击进入投资页后收起', async () => {
    renderAt('/')
    const nav = screen.getByRole('navigation', { name: '主导航' })
    const link = within(nav).getByRole('link', { name: '投资' })
    fireEvent.pointerOver(link, { pointerType: 'mouse' })
    await screen.findByRole('group', { name: '投资的全部功能' })
    fireEvent.click(link)
    expect(screen.queryByRole('group', { name: '投资的全部功能' })).toBeNull()
  })

  it('未知路径没有高亮项且不报错', () => {
    renderAt('/nope')
    const nav = screen.getByRole('navigation', { name: '主导航' })
    const active = within(nav).getAllByRole('link').filter(a => a.getAttribute('aria-current') === 'page')
    expect(active).toHaveLength(0)
  })

  it('底部导航：投资区里中间那格打开投资菜单，别处直接去投资首页', () => {
    const opened = vi.fn()
    window.addEventListener('live:invest-menu', opened)
    renderAt('/candidates')
    const bar = () => screen.getByRole('navigation', { name: '底部导航' })
    fireEvent.click(within(bar()).getByRole('button', { name: '投资菜单' }))
    expect(opened).toHaveBeenCalledTimes(1)
    cleanup()
    renderAt('/blog')
    expect(within(bar()).getByRole('link', { name: '投资' }).getAttribute('href')).toBe('/invest')
    window.removeEventListener('live:invest-menu', opened)
  })

  it('常用：把这一页放进来，再拿出去', async () => {
    renderAt('/candidates')
    fireEvent.click(within(screen.getByRole('navigation', { name: '底部导航' })).getByRole('button', { name: '常用' }))
    const sheet = await screen.findByRole('dialog', { name: '常用' })
    fireEvent.click(within(sheet).getByRole('button', { name: '把这一页放进来' }))
    expect(within(sheet).getByRole('link').getAttribute('href')).toBe('/candidates')
    fireEvent.click(within(sheet).getByRole('button', { name: /^拿掉/ }))
    expect(within(sheet).queryByRole('link')).toBeNull()
    localStorage.clear()
  })

  it('抽屉：默认不渲染，点按钮打开并锁定滚动，再点关闭并恢复', () => {
    renderAt('/')
    expect(screen.queryByRole('navigation', { name: '移动导航' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '打开菜单' }))
    expect(screen.getByRole('navigation', { name: '移动导航' })).toBeTruthy()
    expect(document.body.style.overflow).toBe('hidden')
    fireEvent.click(screen.getByRole('button', { name: '关闭菜单' }))
    expect(screen.queryByRole('navigation', { name: '移动导航' })).toBeNull()
    expect(document.body.style.overflow).toBe('')
  })

  it('抽屉：点链接后关闭', () => {
    renderAt('/')
    fireEvent.click(screen.getByRole('button', { name: '打开菜单' }))
    const drawer = screen.getByRole('navigation', { name: '移动导航' })
    fireEvent.click(within(drawer).getByRole('link', { name: '投资' }))
    expect(screen.queryByRole('navigation', { name: '移动导航' })).toBeNull()
    expect(document.body.style.overflow).toBe('')
  })

  it('抽屉：等新栏目加载完成再收起，选中底色同步切换', async () => {
    let ready!: () => void
    const loaded = new Promise<void>(resolve => { ready = resolve })
    const Blog = React.lazy(async () => {
      await loaded
      return { default: () => <h1>博客文章</h1> }
    })
    render(
      <MemoryRouter>
        <Header />
        <React.Suspense fallback={null}>
          <Routes>
            <Route path="/" element={<h1>首页内容</h1>} />
            <Route path="/blog" element={<Blog />} />
          </Routes>
        </React.Suspense>
      </MemoryRouter>
    )
    const nav = screen.getByRole('navigation', { name: '主导航' })
    fireEvent.click(screen.getByRole('button', { name: '打开菜单' }))
    const drawer = screen.getByRole('navigation', { name: '移动导航' })
    fireEvent.click(within(drawer).getByRole('link', { name: '博客' }))
    expect(drawer.isConnected).toBe(true)
    expect(document.body.style.overflow).toBe('hidden')
    await act(async () => { ready() })
    expect(screen.getByRole('heading', { name: '博客文章' })).toBeTruthy()
    expect(drawer.isConnected).toBe(false)
    expect(document.body.style.overflow).toBe('')
    expect(nav.querySelector('.site-nav__marker')?.parentElement?.textContent).toBe('博客')
  })

  it('抽屉：按 Esc 关闭并把焦点回到菜单按钮', () => {
    renderAt('/')
    const toggle = screen.getByRole('button', { name: '打开菜单' })
    fireEvent.click(toggle)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('navigation', { name: '移动导航' })).toBeNull()
    expect(document.body.style.overflow).toBe('')
    expect(document.activeElement).toBe(toggle)
  })

  it('抽屉打开时给 main/footer 加 inert，Tab 不落到被遮住的页面', () => {
    const main = document.createElement('main')
    main.id = 'main-content'
    const pageBtn = document.createElement('button')
    pageBtn.textContent = '页面按钮'
    main.appendChild(pageBtn)
    const footer = document.createElement('footer')
    footer.className = 'site-footer'
    const footLink = document.createElement('a')
    footLink.href = '/about'
    footLink.textContent = '页脚'
    footer.appendChild(footLink)
    document.body.append(main, footer)

    renderAt('/')
    fireEvent.click(screen.getByRole('button', { name: '打开菜单' }))
    expect(main.hasAttribute('inert')).toBe(true)
    expect(footer.hasAttribute('inert')).toBe(true)

    const drawer = screen.getByRole('navigation', { name: '移动导航' })
    const first = within(drawer).getByRole('link', { name: '首页' })
    expect(document.activeElement).toBe(first)
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(document.activeElement).toBe(within(drawer).getByRole('link', { name: '投资' }))
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(main.hasAttribute('inert')).toBe(false)
    expect(footer.hasAttribute('inert')).toBe(false)
    main.remove()
    footer.remove()
  })

  it('窄屏搜索按钮 aria-label 不带快捷键', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: q.includes('max-width: 767px'),
      media: q,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    renderAt('/')
    expect(screen.getByRole('button', { name: '搜索全站' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /⌘K|Ctrl/ })).toBeNull()
    vi.unstubAllGlobals()
  })

  it('抽屉打开时屏幕变宽到桌面断点：自动关闭并恢复滚动', () => {
    let wideListener: ((e: { matches: boolean }) => void) | null = null
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: false,
      media: q,
      addEventListener: (_: string, cb: (e: { matches: boolean }) => void) => {
        if (q.includes('min-width: 768px')) wideListener = cb
      },
      removeEventListener: () => {
        if (q.includes('min-width: 768px')) wideListener = null
      },
    }))
    renderAt('/')
    fireEvent.click(screen.getByRole('button', { name: '打开菜单' }))
    expect(document.body.style.overflow).toBe('hidden')
    expect(wideListener).not.toBeNull()
    act(() => { wideListener?.({ matches: true }) })
    expect(screen.queryByRole('navigation', { name: '移动导航' })).toBeNull()
    expect(document.body.style.overflow).toBe('')
    vi.unstubAllGlobals()
  })
})

it.each(['/knowledge', '/explore', '/directory'])('%s 点亮桌面与移动导航中的全站目录', path => {
  renderAt(path)
  expect(screen.getByRole('link', { name: '全站目录' }).getAttribute('aria-current')).toBe('page')
  fireEvent.click(screen.getByRole('button', { name: '打开菜单' }))
  const drawer = screen.getByRole('navigation', { name: '移动导航' })
  expect(within(drawer).getByRole('link', { name: '全站目录' }).getAttribute('aria-current')).toBe('page')
})
