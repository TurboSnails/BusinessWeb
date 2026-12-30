import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RiskView } from '../features/invest-desk/riskModel'
import LifeLab from './LifeLab'
import { OPPORTUNITIES, totalLeads } from '../data/opportunities'

const risk = vi.hoisted(() => ({ view: { status: 'empty' } as RiskView }))
const readLedger = vi.hoisted(() => vi.fn(() => risk.view))
vi.mock('../features/invest-desk/riskModel', () => ({ buildRisk: readLedger }))

afterEach(() => { cleanup(); readLedger.mockClear(); risk.view = { status: 'empty' } })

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
    // 找生意一块里的条数、价格会变，不算起始金额
    expect((container.textContent ?? '').replace(container.querySelector('#life-opportunity-title')!.closest('section')!.textContent ?? '', '')).not.toMatch(/300/)
    expect(screen.getByText(/这是我个人的目标/)).toBeTruthy()
  })

  it('一人公司：周数、本周在学、详情链接；课程概览在折叠里', () => {
    const { container } = wrap()
    expect(screen.getByText('已上完 4 / 24 课')).toBeTruthy()
    expect(screen.getByText(/下一课「视觉设计与审美」/)).toBeTruthy()
    expect(screen.getByText(/进度记录于 2026-12-08/)).toBeTruthy()
    expect(container.textContent).not.toMatch(/这周在学/)
    expect(screen.getByRole('link', { name: /一人公司笔记/ }).getAttribute('href')).toBe('/life/one-person-company')
    const fold = container.querySelector('#life-company-title')?.closest('section')?.querySelector('details.ss-fold') as HTMLDetailsElement
    expect(fold.open).toBe(false)
    expect(fold.querySelector('ol[aria-label="六个阶段"]')).toBeTruthy()
    expect(container.querySelector('#life-company-title')!.closest('section')!.textContent).not.toMatch(/作业|分数|82|76/)
  })

  it('第一屏就能进「找生意」：卷首主按钮直达新页', () => {
    const { container } = wrap()
    const main = container.querySelectorAll('.ss-btn--primary')
    expect(main).toHaveLength(1)
    expect(main[0].textContent).toContain('找生意')
    expect(main[0].getAttribute('href')).toBe('/life/opportunities')
  })

  it('湖景页头能直接写周复盘，目录各项都有对应的标题', () => {
    wrap()
    const nav = screen.getByRole('navigation', { name: '自由之路页内目录' })
    const links = within(nav).getAllByRole('link')
    expect(links.map(a => a.getAttribute('href'))).toEqual([
      '#life-company-title', '#life-route-title', '#life-dual-track-title', '#life-planning-title', '#life-tools-title',
    ])
    const review = screen.getByRole('link', { name: '写本周复盘' })
    expect(review.getAttribute('href')).toBe('#weekly-review-title')
    for (const link of [...links, review]) {
      expect(document.querySelector(link.getAttribute('href')!)?.tagName).toBe('H2')
    }
  })

  it('下一步默认可见，备选方向和课程大纲能独立展开和收起', () => {
    const { container } = wrap()
    expect(screen.getByText(OPPORTUNITIES.next.title, { exact: false }).closest('details')).toBeNull()
    const leads = container.querySelector('.opp-home')!.closest('details')!
    const course = container.querySelector('[aria-label="六个阶段"]')!.closest('details')!
    expect(leads.open).toBe(false)
    fireEvent.click(leads.querySelector('summary')!)
    expect(leads.open).toBe(true)
    expect(course.open).toBe(false)
    fireEvent.click(course.querySelector('summary')!)
    fireEvent.click(leads.querySelector('summary')!)
    expect(leads.open).toBe(false)
    expect(course.open).toBe(true)
  })

  it('路线入口顺序：找生意 → 一人公司 → 双线职业 → 人生规划 → 工具蓝图', () => {
    const { container } = wrap()
    const ids = ['life-opportunity-title', 'life-company-title', 'life-dual-track-title', 'life-planning-title', 'life-tools-title']
    const heads = ids.map(id => container.querySelector(`#${id}`) as Node)
    heads.forEach(h => expect(h).toBeTruthy())
    for (let i = 1; i < heads.length; i++) {
      expect(heads[i - 1].compareDocumentPosition(heads[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
  })

  it('找生意：结论、先做什么、每条停的条件、看全部；不放级别代号', () => {
    const { container } = wrap()
    const block = container.querySelector('#life-opportunity-title')!.closest('section')!
    expect(block.textContent).toContain(`查了 ${totalLeads()} 条路`)
    expect(block.textContent).toContain(OPPORTUNITIES.next.title)
    const rows = [...block.querySelectorAll('.opp-home li')].map(li => li.textContent)
    expect(rows).toEqual(OPPORTUNITIES.active.map(a => `${a.name}什么时候停：${a.stop}`))
    expect(screen.getByRole('link', { name: /看全部/ }).getAttribute('href')).toBe('/life/opportunities')
    expect(block.textContent).not.toMatch(/\b[MSL]-?\d/)
  })

  it('双线职业：说清是建议、还没定，时间和一人公司合用', () => {
    const { container } = wrap()
    const block = container.querySelector('#life-dual-track-title')!.closest('section')!.textContent
    expect(block).toMatch(/建议主攻 AI Agent/)
    expect(block).toMatch(/换不换主线也还没定/)
    expect(block).toMatch(/合用每周 8–10 小时/)
  })

  it('人生规划和工具蓝图：先说结论和怎么小试，写明是建议', () => {
    const { container } = wrap()
    const text = (id: string) => container.querySelector(`#${id}`)!.closest('section')!.textContent
    expect(text('life-planning-title')).toMatch(/先小试，再拍板/)
    expect(text('life-tools-title')).toMatch(/建议先别装/)
    expect(text('life-tools-title')).toMatch(/1\.3%/)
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

  it('本金目标：默认收起；点开后没有账本只给说明，有账本显示百分比不显示金额', () => {
    const { unmount } = wrap()
    expect(screen.queryByText(/收益账本/, { selector: 'span[aria-live]' })).toBeNull()
    expect(screen.getByRole('link', { name: '算算我的自由数字' }).getAttribute('href')).toBe('/money-freedom')
    expect(screen.getByRole('link', { name: /还没有本机投资计划/ }).getAttribute('href')).toBe('/invest/my-plan?view=local')
    expect(readLedger).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '查看本机进度', expanded: false }))
    expect(readLedger).toHaveBeenCalledTimes(1)
    expect(screen.getByText(/还没有收益账本/)).toBeTruthy()
    unmount()
    risk.view = {
      status: 'ok', asOf: '2026-12-18', ageDays: 3, stale: false, total: 123456700n, securities: 0n, cash: 0n,
      top: [], topShare: 0, cashShare: 0, flows: [], twr: null, xirr: null, shocks: [],
    }
    const { container } = wrap()
    expect(screen.queryByRole('progressbar', { name: '本金目标进度' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '查看本机进度' }))
    expect(screen.getByText('账本里的资产已到 30.8% · 估值日 2026-12-18')).toBeTruthy()
    expect(screen.getByRole('progressbar', { name: '本金目标进度' })).toBeTruthy()
    expect(container.textContent).not.toMatch(/1,234|123\.4|万元/)
    fireEvent.click(screen.getByRole('button', { name: '收起', expanded: true }))
    expect(screen.queryByRole('progressbar', { name: '本金目标进度' })).toBeNull()
    expect(container.textContent).not.toContain('30.8%')
  })
})
