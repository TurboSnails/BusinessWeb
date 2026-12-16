import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import LifeLab from './LifeLab'

afterEach(cleanup)

const wrap = () => render(<MemoryRouter><LifeLab /></MemoryRouter>)

describe('LifeLab', () => {
  it('整页只有一个 aria-current：时间线里的「现在」', () => {
    const { container } = wrap()
    const current = container.querySelectorAll('[aria-current]')
    expect(current).toHaveLength(1)
    expect(screen.getByRole('list', { name: '整条路' }).querySelectorAll('[aria-current="step"]')).toHaveLength(1)
    expect(current[0].textContent).toMatch(/一人公司/)
    expect(current[0].textContent).toMatch(/全职工作/)
  })

  it('不展示 ***，不出现起始金额；400 万标明是个人目标', () => {
    const { container } = wrap()
    expect(container.textContent).not.toContain('***')
    expect(container.textContent).not.toMatch(/300/)
    expect(screen.getByText(/这是我个人的目标/)).toBeTruthy()
  })

  it('一人公司：周数、本周在学、详情链接；课程概览在折叠里', () => {
    const { container } = wrap()
    expect(screen.getByText('第 5 / 24 周')).toBeTruthy()
    expect(screen.getByText(/这周在学「视觉设计与审美」/)).toBeTruthy()
    expect(screen.getByRole('link', { name: /一人公司笔记/ }).getAttribute('href')).toBe('/life/one-person-company')
    const fold = container.querySelector('#life-company-title')?.closest('section')?.querySelector('details.ss-fold') as HTMLDetailsElement
    expect(fold.open).toBe(false)
    expect(fold.querySelector('ol[aria-label="六个阶段"]')).toBeTruthy()
    expect(container.textContent).not.toMatch(/作业|分数|82|76/)
  })

  it('路线入口顺序：一人公司 → 双线职业 → 人生规划 → 工具蓝图', () => {
    const { container } = wrap()
    const ids = ['life-company-title', 'life-dual-track-title', 'life-planning-title', 'life-tools-title']
    const heads = ids.map(id => container.querySelector(`#${id}`) as Node)
    heads.forEach(h => expect(h).toBeTruthy())
    for (let i = 1; i < heads.length; i++) {
      expect(heads[i - 1].compareDocumentPosition(heads[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
  })

  it('五条详情链接齐全，蓝图标明未实测，人生解析标明需密码', () => {
    wrap()
    const hrefs = ['/life/one-person-company', '/life/dual-track', '/life/ai-video-studio', '/life/human-3', '/life/my-analysis']
    for (const h of hrefs) {
      expect(screen.getAllByRole('link').some(a => a.getAttribute('href') === h)).toBe(true)
    }
    expect(screen.getByText(/还没装机实测/)).toBeTruthy()
    expect(screen.getByRole('link', { name: /需密码/ })).toBeTruthy()
  })

  it('深链锚点仍在，计划类内容标「尚未发生」', () => {
    const { container } = wrap()
    for (const id of ['life-company-title', 'life-planning-title', 'life-dual-track-title', 'life-tools-title', 'sec-on-the-road', 'sec-distant-horizon']) {
      expect(container.querySelector(`#${id}`)).toBeTruthy()
    }
    expect(screen.getByRole('heading', { level: 1, name: '自由之路' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: '日常在做' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: /长期方向/ })).toBeTruthy()
    for (const name of ['运动', '冥想', '前端全栈', '读书与写作']) expect(screen.getByText(name)).toBeTruthy()
    expect(screen.getByText('计划，尚未发生')).toBeTruthy()
  })
})
