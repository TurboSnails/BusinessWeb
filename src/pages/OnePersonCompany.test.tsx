import React from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import OnePersonCompany from './OnePersonCompany'
import { COURSE_STAGES, OPC_WEEKS_DONE, courseStatus, currentStage, weekState } from '../data/onePersonCompany'

const wrap = () => render(<MemoryRouter><OnePersonCompany /></MemoryRouter>)

describe('onePersonCompany 数据', () => {
  it('24 周、6 个阶段，周次连续', () => {
    const weeks = COURSE_STAGES.flatMap(s => s.weeks.map(w => w.week))
    expect(weeks).toEqual(Array.from({ length: 24 }, (_, i) => i + 1))
  })

  it('已上完的周算完成，下一周是「这周」，阶段跟着走', () => {
    expect(weekState(OPC_WEEKS_DONE)).toBe('done')
    expect(weekState(OPC_WEEKS_DONE + 1)).toBe('current')
    expect(weekState(OPC_WEEKS_DONE + 2)).toBe('todo')
    expect(currentStage(2).no).toBe(1)
    expect(currentStage(4).no).toBe(2)
    expect(currentStage(24).no).toBe(6)
  })

  it('课程状态：以记录日期为准，过期提示，结课不出现 25/24', () => {
    const fresh = courseStatus('2026-12-10', 4, '2026-12-08')
    expect(fresh.next?.week).toBe(5)
    expect(fresh.stale).toBe(false)
    expect(courseStatus('2026-12-21', 4, '2026-12-08').stale).toBe(true)
    const done = courseStatus('2027-06-01', 24, '2027-05-01')
    expect(done.finished).toBe(true)
    expect(done.next).toBeNull()
    expect(done.stale).toBe(false)
    expect(courseStatus('2026-12-21', 30, '2026-12-08').done).toBe(24)
  })
})

describe('OnePersonCompany 页面', () => {
  it('标题、返回自由之路、这周在学什么', () => {
    wrap()
    expect(screen.getByRole('heading', { level: 1, name: '我的一人公司' })).toBeTruthy()
    expect(screen.getByRole('link', { name: '自由之路' }).getAttribute('href')).toBe('/life')
    expect(screen.getByTestId('opc-card').textContent).toContain('「视觉设计与审美」')
    expect(document.getElementById('opc-course')!.textContent).toContain('「视觉设计与审美」')
    expect(screen.queryByText(/这周在学/)).toBeNull()
  })

  it('三样东西、六个方向、商机雷达、六道关、五个证据标签都在', () => {
    wrap()
    for (const r of ['学会当导演', '学会当商人', '学会当老板']) expect(screen.getByRole('heading', { name: r })).toBeTruthy()
    for (const b of [
      'AI 垂直行业软件 / SaaS', 'AI 企业自动化服务', '投资数据与研究工具',
      'AI 教育与技术自媒体', '小众电商与供需挖掘', 'AI 音乐、MV 与短剧',
    ]) expect(screen.getByRole('heading', { level: 3, name: b })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: /三、商机雷达/ })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 3, name: '2027—2029' })).toBeTruthy()
    expect(document.querySelectorAll('.opc-gates li')).toHaveLength(6)
    expect(document.querySelectorAll('.opc-evidence > div')).toHaveLength(5)
    expect(document.querySelectorAll('.opc-line__found')).toHaveLength(6)
    expect(document.querySelectorAll('.opc-years li')).toHaveLength(3)
  })

  it('需求挖掘实验：建议先放着，写明两条理由和三个上限；雷达和实验都指到新页', () => {
    wrap()
    const trial = document.getElementById('opc-trial')!
    expect(trial.textContent).toMatch('还没开始；按新办法重看，建议先放着')
    for (const b of ['6 周', '20 小时', '500 元', '证券投资咨询资格', '条款没核实清楚']) expect(trial.textContent).toMatch(b)
    expect(trial.querySelectorAll('.opc-trial__doubts li')).toHaveLength(2)
    expect(trial.querySelector('a[href^="/life/opportunities"]')).toBeTruthy()
    expect(document.querySelector('#opc-radar a[href="/life/opportunities"]')).toBeTruthy()
    expect(screen.getByRole('link', { name: '需求实验' }).getAttribute('href')).toBe('#opc-trial')
  })

  it('没有凭感觉打的分，章节号连续', () => {
    const { container } = wrap()
    expect(container.textContent).not.toMatch(/匹配|评分模型|观察池/)
    expect([...container.querySelectorAll('.pf-summary h2')].map(h => h.textContent!.match(/^([一二三四五六七])、/)?.[1]).filter(Boolean).join('')).toBe('一二三四五六七')
  })

  it('当前阶段默认展开、标为 step，其余收起', () => {
    wrap()
    const stages = [...document.querySelectorAll<HTMLLIElement>('.opc-stage')]
    const current = stages.filter(s => s.getAttribute('aria-current') === 'step')
    expect(current).toHaveLength(1)
    expect(current[0].textContent).toMatch('审美与内容创作')
    expect(current[0].querySelector('details')?.open).toBe(true)
    expect(stages.filter(s => s.querySelector('details')?.open)).toHaveLength(1)
  })

  it('不放作业点评与百分制分数；明说还没有客户、目标不是收益承诺', () => {
    const { container } = wrap()
    const text = container.textContent ?? ''
    expect(text).not.toMatch(/作业点评|Hassan|\d+\s*\/\s*100/)
    expect(text).toMatch('一个客户都还没有')
    expect(text).toMatch('不是收益承诺')
  })
})

it('第一屏先说结论，章节默认收起、能点开', () => {
  cleanup()
  const { container } = render(<MemoryRouter><OnePersonCompany /></MemoryRouter>)
  expect(container.querySelector('[data-testid="opc-card"]')?.textContent).toContain('不辞职')
  const folds = [...container.querySelectorAll<HTMLDetailsElement>('details.pf-fold')]
  expect(folds.length).toBeGreaterThan(5)
  expect(folds.filter(f => f.open)).toHaveLength(0)
  const fold = container.querySelector<HTMLDetailsElement>('#opc-why > details')!
  fireEvent.click(fold.querySelector('summary')!)
  expect(fold.open).toBe(true)
})
