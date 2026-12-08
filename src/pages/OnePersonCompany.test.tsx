import React from 'react'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import OnePersonCompany from './OnePersonCompany'
import { COURSE_STAGES, LESSONS, OPC_WEEKS_DONE, currentStage, weekState } from '../data/onePersonCompany'

const wrap = () => render(<MemoryRouter><OnePersonCompany /></MemoryRouter>)

describe('onePersonCompany 数据', () => {
  it('24 周、6 个阶段，周次连续', () => {
    const weeks = COURSE_STAGES.flatMap(s => s.weeks.map(w => w.week))
    expect(weeks).toEqual(Array.from({ length: 24 }, (_, i) => i + 1))
  })

  it('每课各项满分合计 100，得分合计等于总分', () => {
    for (const l of LESSONS) {
      expect(l.scores.reduce((a, s) => a + s.max, 0)).toBe(100)
      expect(l.scores.reduce((a, s) => a + s.score, 0)).toBe(l.score)
    }
  })

  it('已上完的周算完成，下一周是「这周」，阶段跟着走', () => {
    expect(weekState(OPC_WEEKS_DONE)).toBe('done')
    expect(weekState(OPC_WEEKS_DONE + 1)).toBe('current')
    expect(weekState(OPC_WEEKS_DONE + 2)).toBe('todo')
    expect(currentStage(2).no).toBe(1)
    expect(currentStage(4).no).toBe(2)
    expect(currentStage(24).no).toBe(6)
  })
})

describe('OnePersonCompany 页面', () => {
  it('标题、返回自由之路、进度条', () => {
    wrap()
    expect(screen.getByRole('heading', { level: 1, name: '我的一人公司' })).toBeTruthy()
    expect(screen.getByRole('link', { name: '自由之路' }).getAttribute('href')).toBe('/life')
    const bar = screen.getByLabelText('24 周课程进度') as HTMLProgressElement
    expect(bar.value).toBe(OPC_WEEKS_DONE)
  })

  it('三样东西、四条业务线、六道关卡、五个证据标签都在', () => {
    wrap()
    for (const r of ['学会当导演', '学会当商人', '学会当老板']) expect(screen.getByRole('heading', { name: r })).toBeTruthy()
    const lines = screen.getByRole('region', { name: '四条业务线' })
    expect(within(lines).getAllByRole('row')).toHaveLength(5)
    expect(within(screen.getByRole('region', { name: '六道质量关卡' })).getAllByRole('row')).toHaveLength(7)
    expect(within(screen.getByRole('region', { name: '证据标签' })).getAllByRole('row')).toHaveLength(6)
  })

  it('作业点评带分数与印章，当前阶段标为 step', () => {
    wrap()
    expect(screen.getByRole('heading', { level: 3, name: '从 AI 使用者到 AI 管理者' })).toBeTruthy()
    expect(screen.getByText('82')).toBeTruthy()
    expect(screen.getByText('76')).toBeTruthy()
    const current = document.querySelector('.opc-stage[aria-current="step"]')
    expect(current?.textContent).toMatch('AI 组织与管理')
    expect(screen.getByText('这周')).toBeTruthy()
  })

  it('不写成绩以外的承诺：明说还没有付费客户、目标不是收益承诺', () => {
    const { container } = wrap()
    expect(container.textContent).toMatch('还没有一个付费客户')
    expect(container.textContent).toMatch('不是收益承诺')
    expect(container.textContent).not.toMatch('Hassan')
  })
})
