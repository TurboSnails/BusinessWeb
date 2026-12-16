// @vitest-environment jsdom
import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { InkScene } from './InkScene'
import { InkHero } from './InkHero'
import { SectionHead } from './SectionHead'
import { EntryCard } from './EntryCard'
import { Fold } from './Fold'

afterEach(cleanup)

describe('InkScene', () => {
  it('渲染山水 SVG 和朱日', () => {
    const { container } = render(<InkScene />)
    expect(container.querySelector('.ss-hero__scene')).toBeTruthy()
    expect(container.querySelector('.ss-hero__sun')).toBeTruthy()
    expect(container.querySelector('.ss-hero__birds')).toBeTruthy()
  })

  it('可以隐藏朱日和飞鸟', () => {
    const { container } = render(<InkScene sun={false} birds={false} />)
    expect(container.querySelector('.ss-hero__sun')).toBeNull()
    expect(container.querySelector('.ss-hero__birds')).toBeNull()
  })

  it('inlineSun 在 SVG 内部画圆', () => {
    const { container } = render(<InkScene inlineSun birds={false} />)
    expect(container.querySelector('.ss-hero__sun')).toBeNull()
    expect(container.querySelector('circle')).toBeTruthy()
  })

  it('同页两个实例 defs 渐变 id 不冲突', () => {
    const { container } = render(<><InkScene /><InkScene /></>)
    const gradients = container.querySelectorAll('linearGradient')
    const ids = Array.from(gradients).map(g => g.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('InkHero', () => {
  it('full 变体渲染 h1、日期、对联', () => {
    render(<InkHero title="你好。" date="十二月十五日" couplet={['不盯盘', '不预测']} stamp="正念投资" />)
    expect(screen.getByRole('heading', { level: 1, name: '你好。' })).toBeTruthy()
    expect(screen.getByText('十二月十五日')).toBeTruthy()
    expect(screen.getByText('不盯盘')).toBeTruthy()
    expect(screen.getByText('正念投资')).toBeTruthy()
  })

  it('栏目插画仅作装饰，不遮盖标题或重复加载旧场景', () => {
    const { container } = render(<InkHero variant="sub" title="投资" artwork="invest" />)
    expect(screen.getByRole('heading', { name: '投资' })).toBeTruthy()
    expect(container.querySelector('.ss-hero__art--invest')?.getAttribute('aria-hidden')).toBe('true')
    expect(container.querySelector('.ss-hero__scene')).toBeNull()
  })

  it('sub 变体标题带印记', () => {
    const { container } = render(<InkHero variant="sub" title="投资" stamp="守正" />)
    expect(screen.getByRole('heading', { level: 1 })).toBeTruthy()
    expect(container.querySelector('.ss-hero--sub')).toBeTruthy()
    expect(container.querySelector('.ss-stamp')).toBeTruthy()
  })
})

describe('SectionHead', () => {
  it('渲染标题、旁注和链接', () => {
    render(<SectionHead title="我最近在研究" aside="楷体旁注" more={<a href="#">全部 →</a>} />)
    expect(screen.getByRole('heading', { level: 2, name: '我最近在研究' })).toBeTruthy()
    expect(screen.getByText('楷体旁注')).toBeTruthy()
    expect(screen.getByText('全部 →')).toBeTruthy()
  })

  it('有序号时不显示菱形', () => {
    const { container } = render(<SectionHead title="我的组合" no="一" />)
    expect(container.querySelector('.ss-h--no')).toBeTruthy()
    expect(container.querySelector('.ss-h__no')?.textContent).toBe('一')
  })

  it('titleId 设置到 h2', () => {
    render(<SectionHead title="工具" titleId="my-tools" />)
    expect(document.getElementById('my-tools')?.textContent).toBe('工具')
  })
})

describe('EntryCard', () => {
  it('渲染图标、标题链接和说明', () => {
    render(
      <MemoryRouter>
        <ul className="ss-grid">
          <EntryCard icon={<span>IC</span>} title="综合策略" titleHref="/invest/strategy" desc="仓位怎么定" />
        </ul>
      </MemoryRouter>,
    )
    expect(screen.getByRole('link', { name: '综合策略' })).toBeTruthy()
    expect(screen.getByRole('link', { name: '综合策略' }).getAttribute('href')).toBe('/invest/strategy')
    expect(screen.getByText('仓位怎么定')).toBeTruthy()
  })

  it('main 变体有特殊类名', () => {
    const { container } = render(
      <MemoryRouter>
        <ul><EntryCard icon={<span>IC</span>} title="X" titleHref="/" main /></ul>
      </MemoryRouter>,
    )
    expect(container.querySelector('.ss-entry--main')).toBeTruthy()
    expect(container.querySelector('.ss-grid__wide')).toBeTruthy()
  })
})

describe('Fold', () => {
  it('渲染折叠块和 summary', () => {
    const { container } = render(<Fold summary="展开 3 项"><p>内容</p></Fold>)
    expect(container.querySelector('.ss-fold')).toBeTruthy()
    expect(container.querySelector('summary.summary-plain')).toBeTruthy()
    expect(screen.getByText('内容')).toBeTruthy()
  })
})
