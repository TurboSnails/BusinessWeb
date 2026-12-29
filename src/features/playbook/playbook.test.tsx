import { MemoryRouter } from 'react-router-dom'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MQ } from '../../styles/breakpoints'
import report from '../../../docs/research/analysis-system-2026-12-23/reports/A-strategies.json'
import { INVEST_GROUPS } from '../../data/siteMap'
import { OWNER_PLAN } from '../investment-plan/ownerPlan'
import { LESSONS, REGIMES, TWO_PATHS } from './content'
import { GateCheck } from './GateCheck'
import { firstBlock, GATES, gateSummary, type Answers } from './gates'
import { paperById, PAPERS, shortCite } from './papers'
import { STAGES } from './stages'
import { AVOID, ROLES, STRATEGIES, StrategyMap } from './StrategyMap'
import Playbook from '../../pages/Playbook'

beforeEach(() => localStorage.clear())
afterEach(() => cleanup())

describe('投资分析流程数据', () => {
  it('九个阶段编号连续，每段都有判断、停止条件、别看什么、页面和论文', () => {
    expect(STAGES.map(s => s.id)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8])
    for (const s of STAGES) {
      expect(s.checks.length, s.name).toBeGreaterThanOrEqual(4)
      expect(s.stop.length, s.name).toBeGreaterThan(0)
      expect(s.ignore.length, s.name).toBeGreaterThan(0)
      for (const id of s.papers) expect(() => paperById(id), `${s.name} ${id}`).not.toThrow()
    }
  })

  it('用到的站内页面都在导航里', () => {
    const paths = new Set(INVEST_GROUPS.flatMap(g => g.links.map(l => l.path.split(/[?#]/)[0])))
    for (const t of STAGES.flatMap(s => s.tools)) expect(paths.has(t.to.split(/[?#]/)[0]), t.to).toBe(true)
  })

  it('论文都有 https 链接、发现和限制，编号不重复', () => {
    expect(new Set(PAPERS.map(p => p.id)).size).toBe(PAPERS.length)
    for (const p of PAPERS) {
      expect(p.url, p.id).toMatch(/^https:\/\//)
      expect(p.finding && p.caveat, p.id).toBeTruthy()
      expect(shortCite(p), p.id).toMatch(/\S \d{4}$/)
    }
  })

  it('策略档位和归类报告一致，每条都落在一个分类里', () => {
    const tier = new Map(report.map(x => [x.id, x.tier]))
    const roles = new Set(ROLES.map(r => r.role))
    for (const s of STRATEGIES) {
      expect(s.tier, s.id).toBe(tier.get(s.id))
      expect(roles.has(s.role), `${s.id} ${s.role}`).toBe(true)
    }
    for (const a of AVOID) expect(tier.get(a.id)).toBe('avoid')
  })

  it('第 2 阶段写的比例就是作者方案', () => {
    const look = STAGES[2].checks[0].look
    expect(look.match(/\d+/g)!.map(Number)).toEqual(OWNER_PLAN.map(p => p.pct))
  })

  it('没有办法的行情直接写没有；教训都有三个以上编号', () => {
    expect(REGIMES.filter(r => r.who === null).map(r => r.name)).toContain('一两个月的急跌')
    for (const l of LESSONS) expect(l.studies.length, l.text).toBeGreaterThanOrEqual(3)
    for (const p of TWO_PATHS) expect(p.path[0]).toBe(0)
  })
})

describe('买入门槛', () => {
  const all = (a: 'yes' | 'no' | 'unknown'): Answers => Object.fromEntries(GATES.map(g => [g.id, a]))

  it('13 条；停在第一条没过的；全过也只说可以考虑', () => {
    expect(GATES).toHaveLength(13)
    expect(firstBlock({})).toBeNull()
    expect(firstBlock({ ...all('yes'), odds: 'no', cash: 'unknown' })?.id).toBe('cash')
    expect(gateSummary('测试', all('yes'), '2026-12-23')).toContain('不等于应该买')
    expect(gateSummary('', { money: 'no' }, '2026-12-23')).toContain('停在「这笔钱五年内用不到')
  })

  it('点「不知道」会写出该怎么办，重新打开还在，重新开始会清空', () => {
    const view = render(<MemoryRouter><GateCheck /></MemoryRouter>)
    fireEvent.click(within(screen.getByRole('group', { name: /五年内用不到/ })).getByLabelText('不知道'))
    expect(screen.getByRole('status').textContent).toContain('停在第 1 条')
    view.unmount()
    render(<MemoryRouter><GateCheck /></MemoryRouter>)
    expect(screen.getByRole('status').textContent).toContain('先列出未来五年的大额支出')
    fireEvent.click(screen.getByRole('button', { name: '重新开始' }))
    expect(screen.getByRole('status').textContent).toContain('从第 1 条开始答')
  })

  it('本机草稿坏了也能打开', () => {
    localStorage.setItem('businessweb:playbook:gates:v1', '{"name":1,"answers":[]}')
    render(<MemoryRouter><GateCheck /></MemoryRouter>)
    expect(screen.getByText('已答 0 / 13')).toBeTruthy()
  })
})

describe('投资分析流程页', () => {
  it('依次是阶段、门槛、建议、策略、行情、教训、论文；论文先列 5 篇、能全部展开、能按阶段筛', () => {
    const { container } = render(<MemoryRouter><Playbook /></MemoryRouter>)
    expect(screen.getByRole('heading', { level: 1, name: '投资分析流程' })).toBeTruthy()
    expect(Array.from(container.querySelectorAll('section[id]'), s => s.id)).toEqual(['pb-stages', 'pb-gates', 'pb-advice', 'pb-strategies', 'pb-regimes', 'pb-lessons', 'pb-papers'])
    expect(container.querySelectorAll('.pb-papers > li')).toHaveLength(5)
    fireEvent.click(screen.getByRole('button', { name: `看全部 ${PAPERS.length} 篇` }))
    expect(container.querySelectorAll('.pb-papers > li')).toHaveLength(PAPERS.length)
    fireEvent.click(screen.getByRole('button', { name: /^下单 \d+$/ }))
    expect(container.querySelectorAll('.pb-papers > li')).toHaveLength(PAPERS.filter(p => p.stages.includes(6)).length)
  })

  it('先说结论；七块默认收起、各有一句大白话；锚点指到某一步时打开外层和那一步', () => {
    const first = render(<MemoryRouter><Playbook /></MemoryRouter>)
    const use = STRATEGIES.filter(s => s.tier === 'use').length
    const summary = screen.getByTestId('pb-plain')
    expect(within(summary).getByRole('link', { name: '入门自测' }).getAttribute('href')).toBe('/invest/start#start-assessment')
    expect(summary.textContent).toContain('先做入门自测，再看指数基金。')
    expect(summary.textContent).toContain(`${use} 种`)
    const folds = [...document.querySelectorAll<HTMLDetailsElement>('section.pf-wrap > details')]
    expect(folds).toHaveLength(7)
    expect(folds.some(d => d.open)).toBe(false)
    for (const d of folds) expect(d.querySelector('.pf-plain')!.textContent).toMatch(/。$/)
    first.unmount()
    render(<MemoryRouter initialEntries={['/invest/playbook#pb-stage-4']}><Playbook /></MemoryRouter>)
    expect(document.querySelector<HTMLDetailsElement>('#pb-stages > details')!.open).toBe(true)
    expect((document.getElementById('pb-stage-4') as HTMLDetailsElement).open).toBe(true)
    expect(document.querySelector<HTMLDetailsElement>('#pb-gates > details')!.open).toBe(false)
  })

  it('电脑上九个阶段直接铺开，论文依据还收着', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === MQ.lg, media: q, addEventListener: () => {}, removeEventListener: () => {} }))
    render(<MemoryRouter><Playbook /></MemoryRouter>)
    expect([...document.querySelectorAll<HTMLDetailsElement>('.pb-stage')].map(d => d.open)).toEqual(STAGES.map(() => true))
    expect([...document.querySelectorAll<HTMLDetailsElement>('.pb-sources')].some(d => d.open)).toBe(false)
    vi.unstubAllGlobals()
  })

  it('每条策略都显示有用、失效、数字和可靠度', () => {
    render(<MemoryRouter><StrategyMap /></MemoryRouter>)
    expect(screen.getAllByText('可靠度')).toHaveLength(STRATEGIES.length)
  })
})
