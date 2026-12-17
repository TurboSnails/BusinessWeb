import React, { useRef } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import InvestmentPageToc, { collectHeadings, enoughSections } from './InvestmentPageToc'

function Doc({ headings, min }: { headings: string[]; min?: number }): JSX.Element {
  const ref = useRef<HTMLElement | null>(null)
  return (
    <>
      <InvestmentPageToc root={ref} min={min} />
      <article ref={ref}>
        {headings.map(h => <section key={h}><h2>{h}</h2><p>正文</p></section>)}
      </article>
    </>
  )
}

afterEach(cleanup)

describe('InvestmentPageToc', () => {
  it('章节不足时不出现', () => {
    render(<Doc headings={['一', '二', '三']} />)
    expect(screen.queryByRole('navigation', { name: '本页目录' })).toBeNull()
  })

  it('章节足够：折叠在正文前，给缺 id 的标题补 id，展开后链接指向它们', () => {
    render(<Doc headings={['一', '二', '三', '四']} />)
    const details = screen.getByText('本页目录').closest('details') as HTMLDetailsElement
    expect(details.open).toBe(false)
    expect(screen.queryAllByRole('link')).toHaveLength(0)
    details.open = true
    fireEvent(details, new Event('toggle'))
    const links = screen.getAllByRole('link')
    expect(links.map(a => a.textContent)).toEqual(['一', '二', '三', '四'])
    for (const a of links) expect(document.getElementById(a.getAttribute('href')!.slice(1))).toBeTruthy()
    fireEvent.click(links[2])
    expect(details.open).toBe(false)
    expect(document.activeElement?.id).toBe('sec-2')
  })

  it('按 Escape 收起目录并回到目录按钮', () => {
    render(<Doc headings={['一', '二', '三', '四']} />)
    const details = screen.getByText('本页目录').closest('details')!
    details.open = true
    fireEvent(details, new Event('toggle'))
    fireEvent.keyDown(screen.getAllByRole('link')[1], { key: 'Escape' })
    expect(details.open).toBe(false)
    expect(document.activeElement).toBe(details.querySelector('summary'))
  })

  it('collectHeadings 保留已有 id，跳过折叠区里的标题；h3 兜底计数', () => {
    const root = document.createElement('div')
    root.innerHTML = '<h2 id="keep">甲</h2><details><summary>x</summary><h2>藏</h2></details><h3>乙</h3>'
    const entries = collectHeadings(root)
    expect(entries.map(e => [e.id, e.text, e.level])).toEqual([['keep', '甲', 2], ['sec-2', '乙', 3]])
    expect(enoughSections(entries, 3)).toBe(false)
    expect(enoughSections([{ id: 'a', text: 'a', level: 3 }, { id: 'b', text: 'b', level: 3 }], 2)).toBe(true)
  })
})

describe('InvestmentPageToc 展开时跟随高亮', () => {
  it('高亮项落在目录可视区外时只滚动目录列表，不滚页面', () => {
    const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 0, width: 0, height: bottom - top, x: 0, y: top, toJSON: () => ({}) })
    const orig = Element.prototype.getBoundingClientRect
    Element.prototype.getBoundingClientRect = function (this: Element) {
      if (this.classList.contains('invest-toc__list')) return rect(100, 200) as DOMRect
      if (this.hasAttribute('aria-current')) return rect(250, 280) as DOMRect
      return rect(0, 0) as DOMRect
    }
    const pageScroll = vi.fn()
    window.scrollTo = pageScroll as unknown as typeof window.scrollTo
    try {
      render(<Doc headings={['一', '二', '三', '四']} />)
      const details = screen.getByText('本页目录').closest('details') as HTMLDetailsElement
      details.open = true
      fireEvent(details, new Event('toggle'))
      const list = document.querySelector('.invest-toc__list') as HTMLElement
      expect(list.scrollTop).toBeGreaterThan(0)
      expect(pageScroll).not.toHaveBeenCalled()
    } finally {
      Element.prototype.getBoundingClientRect = orig
    }
  })
})
