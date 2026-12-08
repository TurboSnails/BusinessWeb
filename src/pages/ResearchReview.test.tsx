import React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import ResearchReview from './ResearchReview'
import { DECISIONS, ROADMAP, ownerExposure } from '../features/research-review/reviewData'

afterEach(() => cleanup())

describe('复盘页', () => {
  it('集中度按持仓成本现算：AI 标签只算「AI趋势」主题，英特尔单独加', () => {
    const lines = [
      { code: 'A', theme: 'AI趋势·芯片', costUsd: '30' },
      { code: 'B', theme: 'AI趋势·应用', costUsd: '10' },
      { code: 'INTC', theme: '美国半导体制造', costUsd: '5' },
      { code: 'BTC', theme: '加密', costUsd: '15', kind: 'crypto' as const },
      { code: 'C', theme: '防守', costUsd: '40' },
    ]
    // ownerExposure 只读 code / theme / costUsd / kind
    const ex = ownerExposure(lines as never, 100)
    expect(ex).toEqual({ aiTagged: 40, aiWithIntc: 45, crypto: 15, topTwo: 70 })
  })

  it('真实持仓的 AI 合计不低于任一细分主题的 20% 上限（这正是页面要指出的问题）', () => {
    expect(ownerExposure().aiTagged).toBeGreaterThan(20)
  })

  it('渲染五节、建议顺序与拍板问题，并链到持仓 / 策略 / 研究页', () => {
    render(<MemoryRouter><ResearchReview /></MemoryRouter>)
    expect(screen.getByRole('heading', { level: 1, name: '复盘：还要补什么' })).toBeTruthy()
    for (const h of ['一、投资人视角：真钱这一侧', '二、研究者视角：方向、深度、广度、执行', '三、建议顺序', '四、需要你拍板的', '五、明确不建议做的']) {
      expect(screen.getByRole('heading', { level: 2, name: h })).toBeTruthy()
    }
    expect(screen.getAllByRole('row')).toHaveLength(ROADMAP.length + 1)
    for (const d of DECISIONS) expect(screen.getByText(d.q)).toBeTruthy()
    expect(screen.getByRole('link', { name: '我的计划与持仓' }).getAttribute('href')).toBe('/invest/my-plan')
    expect(screen.getByRole('link', { name: '我的策略' }).getAttribute('href')).toBe('/invest/my-rules')
  })
})
