import React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import ResearchReview from './ResearchReview'
import { DECISIONS, PROGRESS, REVIEW_AS_OF, ROADMAP, ownerExposure } from '../features/research-review/reviewData'

afterEach(() => cleanup())

describe('复盘页', () => {
  it('集中度按持仓成本现算：AI 标签包含芯片和 AI 医疗应用', () => {
    const lines = [
      { code: 'A', theme: 'AI趋势·芯片', costUsd: '30' },
      { code: 'B', theme: 'AI 医疗应用', costUsd: '10' },
      { code: 'INTC', theme: '美国半导体制造', costUsd: '5' },
      { code: 'BTC', theme: '加密', costUsd: '15', kind: 'crypto' as const },
      { code: 'C', theme: '防守', costUsd: '40' },
    ]
    // ownerExposure 只读 code / theme / costUsd / kind
    const ex = ownerExposure(lines as never, 100)
    expect(ex).toEqual({ aiTagged: 40, crypto: 15, topTwo: 70 })
  })

  it('模拟组合的 AI 总敞口涵盖多个风险主题', () => {
    expect(ownerExposure().aiTagged).toBeGreaterThan(20)
  })

  it('渲染五节、建议顺序与拍板问题，并链到持仓 / 策略 / 研究页', () => {
    render(<MemoryRouter><ResearchReview /></MemoryRouter>)
    expect(screen.getByRole('heading', { level: 1, name: '复盘：还要补什么' })).toBeTruthy()
    for (const h of ['一、投资人视角：真钱这一侧', '二、研究者视角：方向、深度、广度、执行', '三、建议顺序', '四、当时要拍板的', '五、明确不建议做的']) {
      expect(screen.getByRole('heading', { level: 2, name: h })).toBeTruthy()
    }
    // 存档日期醒目；目录按分组，每个锚点都能落到页内标题
    expect(screen.getAllByRole('note').some(n => n.textContent?.includes('存档快照') && n.textContent.includes(REVIEW_AS_OF))).toBe(true)
    const outline = screen.getByRole('navigation', { name: '复盘目录' })
    for (const a of outline.querySelectorAll('a[href^="#"]')) expect(document.getElementById(a.getAttribute('href')!.slice(1))).not.toBeNull()
    expect(screen.getAllByRole('row')).toHaveLength(ROADMAP.length + 1)
    for (const d of DECISIONS) expect(screen.getByText(d.q)).toBeTruthy()
    const rows = screen.getByTestId('rr-progress').querySelectorAll('li')
    expect(rows).toHaveLength(ROADMAP.length)
    expect(PROGRESS).toHaveLength(ROADMAP.length)
    expect([...rows].map(r => r.textContent).join()).toMatch(/做完了.*做了一半.*还没做/)
    expect(document.querySelector('details.rr-old')!.hasAttribute('open')).toBe(false)
    expect(screen.getByRole('link', { name: '作者的模拟持仓' }).getAttribute('href')).toBe('/invest/my-plan')
    expect(screen.getByRole('link', { name: '我的策略' }).getAttribute('href')).toBe('/invest/my-rules')
  })
})
