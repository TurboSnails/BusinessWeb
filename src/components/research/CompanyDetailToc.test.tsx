import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { collectTocItems, CompanyDetailToc } from './CompanyDetailToc'

afterEach(cleanup)

describe('CompanyDetailToc', () => {
  it('桌面与窄屏目录均可键盘聚焦并跳转', () => {
    document.body.innerHTML = '<div id="sec-a"></div><div id="sec-b"></div>'
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    render(<CompanyDetailToc items={[{ id: 'sec-a', label: '公司简介' }, { id: 'sec-b', label: '三情景估值' }]} />)
    const navs = screen.getAllByRole('navigation', { name: '本页目录' })
    expect(navs.length).toBeGreaterThanOrEqual(1)
    const links = screen.getAllByRole('link', { name: '三情景估值' })
    fireEvent.click(links[0])
    expect(scroll).toHaveBeenCalled()
    expect(screen.getAllByText('本页目录').length).toBeGreaterThan(0)
  })

  it('分组目录：子项归入分组，点击分组与子项都跳转，窄屏点击后收起', () => {
    document.body.innerHTML = '<div id="g1"></div><div id="a"></div><div id="g2"></div><div id="b"></div>'
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    render(<CompanyDetailToc items={[
      { id: 'g1', label: '研究结论', level: 'group' },
      { id: 'a', label: '一句话结论', group: 'g1' },
      { id: 'g2', label: '业务与财务', level: 'group' },
      { id: 'b', label: '公司简介', group: 'g2' },
    ]} />)
    const desktop = document.querySelector('.cd-toc--desktop') as HTMLElement
    const groups = [...desktop.querySelectorAll('.cd-toc__group')]
    expect(groups.map(g => g.querySelector(':scope > a')?.textContent)).toEqual(['研究结论', '业务与财务'])
    expect(groups[1].querySelector('.cd-toc__sub a')?.textContent).toBe('公司简介')
    fireEvent.click(desktop.querySelector('a[href="#b"]')!)
    expect(scroll).toHaveBeenCalledTimes(1)
    expect(desktop.querySelector('a[href="#b"]')?.getAttribute('aria-current')).toBe('location')
    expect(desktop.querySelector('a[href="#g2"]')?.className).toContain('is-active')
    const mobile = document.querySelector('details.cd-toc--mobile') as HTMLDetailsElement
    mobile.setAttribute('open', '')
    fireEvent.click(mobile.querySelector('a[href="#g1"]')!)
    expect(scroll).toHaveBeenCalledTimes(2)
    expect(mobile.hasAttribute('open')).toBe(false)
  })

  it('collectTocItems 分组：子项带 group，空分组被丢弃', () => {
    const root = document.createElement('div')
    root.innerHTML = `
      <section id="g1" data-cd-group data-cd-title="研究结论"><h2>研究结论</h2>
        <div class="ui-card" id="cd-headline"><div class="ui-card__head"><h2>一句话结论</h2></div></div>
      </section>
      <section id="g-empty" data-cd-group data-cd-title="空组"><h2>空组</h2></section>
      <section id="loose" aria-label="散落项" data-cd-title="散落项"></section>
    `
    expect(collectTocItems(root)).toEqual([
      { id: 'g1', label: '研究结论', level: 'group' },
      { id: 'cd-headline', label: '一句话结论', group: 'g1' },
      { id: 'loose', label: '散落项' },
    ])
  })

  it('collectTocItems 读取带 id 的章节标题', () => {
    const root = document.createElement('div')
    root.innerHTML = `
      <section id="company-chart" class="ui-card"><h2 class="ui-card__title">价格走势与情景价位</h2></section>
      <div id="cd-signals" data-cd-title="几种算法比一比"><div class="ui-card"><h2>几种算法比一比</h2></div></div>
      <div class="ui-card" id="cd-profile"><div class="ui-card__head"><h2 class="ui-card__title">公司简介与业务分布</h2></div></div>
    `
    expect(collectTocItems(root).map(i => i.label)).toEqual([
      '价格走势与情景价位',
      '几种算法比一比',
      '公司简介与业务分布',
    ])
  })
})
