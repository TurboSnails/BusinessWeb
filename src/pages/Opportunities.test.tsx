import React from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Opportunities, { OpportunitiesView } from './Opportunities'
import { OPPORTUNITIES, buyersNeeded, type ActiveLead, type OpportunityCard, type OpportunityData, type Source } from '../data/opportunities'
import { searchPages } from '../data/siteMap'

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 11, 29, 12)) })
afterEach(() => { cleanup(); vi.useRealTimers() })

// 页面数据每轮都会变，行为用这份固定样例测；真实数据只查不管怎么更新都该成立的事。
const source: Source = { kind: 'price', label: '糖价', url: 'https://example.com/a' }
const lead = (n: number, patch: Partial<ActiveLead> = {}): ActiveLead => ({
  id: `L-90${n}`, status: 'digging', name: `线索${n}`, who: `人群${n}`, seen: `看到${n}`, doubt: `疑问${n}`, go: `继续${n}`, stop: `停${n}`,
  price: { min: 100, max: 200, per: '单', note: `说明${n}` }, sources: [source], ...patch,
})
const card = (patch: Partial<OpportunityCard> = {}): OpportunityCard => ({
  id: 'OP-901', name: '云朵快递', status: 'parked', market: 'M2', solution: 'S0', who: '云朵商家', found: '三位花过时间', why: ['有免费的'], restart: '有人付钱', sources: [], ...patch,
})
const sample = (patch: Partial<OpportunityData> = {}): OpportunityData => ({
  asOf: '2026-12-20', round: 3, startedOn: '2026-12-28', talks: 0,
  counts: { digging: 2, watching: 3, carded: 1, dropped: 6 },
  next: { title: '先问一个人', how: '只请教', why: '最快', noReply: '换个地方' },
  active: [1, 2, 3].map(n => lead(n)),
  cards: [card()],
  practice: { status: '没开始', what: '做糖', why: '练手', steps: [{ name: '开店', pass: '开张' }], writing: '写一篇', review: '三个月', sources: [source] },
  droppedPicks: [{ id: 'L-801', name: '星星快递', why: '有人做了', sources: [source] }],
  lessons: [{ name: '先查', text: '再做' }],
  dropped: { 'L-801': 'taken', 'L-802': 'small', 'L-803': 'taken', 'L-804': 'late', 'L-805': 'taken', 'L-806': 'small' },
  ...patch,
})
const show = (patch?: Partial<OpportunityData>) => render(<MemoryRouter><OpportunitiesView data={sample(patch)} /></MemoryRouter>)
const row = (id: string) => screen.getByTestId('opp-card').querySelector(`[data-row="${id}"]`)!.textContent
const heading = (name: RegExp) => screen.queryByRole('heading', { name })

describe('找生意', () => {
  it('首屏先说结果：条数是合计，没聊过写还没有客户，聊过就写次数', () => {
    show()
    expect(within(screen.getByTestId('opp-card')).getByRole('heading').textContent).toBe('查了 12 条路，还没有客户')
    expect(row('dropped')).toContain('6 条，另有 1 条细查后停下')
    expect(row('watching')).toMatch(/5 条$/)
    expect(row('talks')).toContain('0 次')
    expect(screen.getByTestId('opp-card').textContent).toContain('先问一个人。只请教')
    cleanup()
    show({ talks: 2 })
    expect(within(screen.getByTestId('opp-card')).getByRole('heading').textContent).toBe('查了 12 条路，和真人聊过 2 次')
  })

  it('在看的每一条都有疑问、继续和停的条件，顺序和数据一致，几条都行', () => {
    for (const n of [1, 3, 5]) {
      show({ active: Array.from({ length: n }, (_, i) => lead(i + 1)) })
      const rows = [...screen.getByTestId('opp-active').querySelectorAll('tbody tr')]
      expect(rows).toHaveLength(n)
      rows.forEach((tr, i) => {
        const cell = (label: string) => tr.querySelector(`[data-label="${label}"]`)!.textContent
        expect(tr.querySelector('th')!.textContent).toBe(`${i + 1}线索${i + 1}值得挖`)
        expect([cell('最大的疑问'), cell('看到什么继续'), cell('看到什么停')]).toEqual([`疑问${i + 1}`, `继续${i + 1}`, `停${i + 1}`])
        expect(cell('同类卖多少')).toContain('100–200 元一单')
        expect(cell('同类卖多少')).toContain('要卖约 300 到 600 单')
      })
      cleanup()
    }
  })

  it('原因按条数从多到少，每条都有数字', () => {
    show()
    const shown = [...screen.getByTestId('opp-reasons').querySelectorAll('li')].map(li => [li.querySelector('strong')!.textContent, li.querySelector('.opp-bars__n')!.textContent])
    expect(shown).toEqual([['已经有人做了', '3 条'], ['钱太少', '2 条'], ['时间不对', '1 条']])
    expect(screen.getByText('6 条里，3 条死在「已经有人做了」')).toBeTruthy()
  })

  it('来源是带类型的安全外链；没有来源的照实写', () => {
    show({ active: [lead(1), lead(2, { sources: [] })] })
    const links = [...document.querySelectorAll<HTMLAnchorElement>('ul.opp-src a')]
    expect(links).toHaveLength(3)
    for (const a of links) {
      expect(a.getAttribute('rel')).toBe('noopener noreferrer')
      expect(a.parentElement!.textContent).toBe('标价糖价')
    }
    expect(screen.getAllByText('没有可公开的来源')).toHaveLength(2)
  })

  it('卡片按状态写：停下的写为什么停，搁置的写何时重启，推进中的写最大的疑问', () => {
    show()
    expect(screen.getByText('为什么停下')).toBeTruthy()
    expect(screen.getByText('什么时候重启')).toBeTruthy()
    expect(screen.getByText('需求这边：有人花力气（M2）；我的办法这边：没接触（S0）')).toBeTruthy()
    cleanup()
    show({ cards: [card({ status: 'killed', restart: undefined })] })
    expect(screen.getByText('放弃', { selector: '.opp-tag' })).toBeTruthy()
    expect(screen.queryByText('什么时候重启')).toBeNull()
    expect(row('dropped')).toContain('另有 1 条细查后停下')
    cleanup()
    show({ cards: [card({ status: 'interview' })] })
    expect(screen.getByText('访谈', { selector: '.opp-tag' })).toBeTruthy()
    expect(screen.queryByText('什么时候重启')).toBeNull()
    expect(screen.queryByText('为什么停下')).toBeNull()
    expect(row('dropped')).toMatch(/6 条$/)
    expect(row('watching')).toContain('5 条，另有 1 张卡在推进')
  })

  it('两条线索合成一张卡，全停下时按线索数写，和合计对得上', () => {
    show({ counts: { digging: 2, watching: 3, carded: 2, dropped: 6 } })
    expect(within(screen.getByTestId('opp-card')).getByRole('heading').textContent).toContain('查了 13 条路')
    expect(row('dropped')).toContain('6 条，另有 2 条细查后停下')
  })

  it('停下和推进的都有时，写几张卡，不冒充几条', () => {
    show({ cards: [card({}), card({ id: 'OP-002', status: 'offer' })], counts: { digging: 2, watching: 3, carded: 3, dropped: 6 } })
    expect(row('dropped')).toContain('6 条，另有 1 张卡细查后停下')
    expect(row('watching')).toContain('5 条，另有 1 张卡在推进')
  })

  it('没有内容的章节整章不出现，编号接着排，不报错', () => {
    show({ active: [], cards: [], droppedPicks: [], lessons: [], dropped: {}, counts: { digging: 0, watching: 0, carded: 0, dropped: 0 } })
    for (const name of [/在看的/, /走得最远的/, /死在哪/]) expect(heading(name)).toBeNull()
    expect(document.querySelector('#opp-practice')!.textContent).toContain('一、边学边写')
    expect(document.querySelectorAll('.opc-toc a')).toHaveLength(4)
    expect(row('dropped')).toMatch(/0 条$/)
  })

  it('期限换成日期，标出过去的和下一个', () => {
    show()
    const items = () => [...screen.getByTestId('opp-dates').querySelectorAll('li')]
    expect(items().map(li => li.querySelector('time')!.textContent)).toEqual(['2027-01-11', '2027-01-27', '2027-02-11', '2027-03-28'])
    expect(items().map(li => li.querySelector('.opp-tag')?.textContent)).toEqual(['下一个', undefined, undefined, undefined])
    cleanup()
    vi.setSystemTime(new Date(2027, 0, 27, 12))
    show()
    expect(items().map(li => li.querySelector('.opp-tag')?.textContent)).toEqual(['已经过去', '下一个', undefined, undefined])
  })

  it('一年收 6 万元要卖多少：取整，「万」连写，至少 1 单', () => {
    const price = (min: number, max: number, per: string) => ({ min, max, per, note: '' })
    expect(buyersNeeded(price(999, 1999, '单'))).toBe('约 30 到 60 单')
    expect(buyersNeeded(price(158, 158, '人'))).toBe('约 380 人')
    expect(buyersNeeded(price(1.5, 3.99, '份'))).toBe('约 1.5 万到 4 万份')
    expect(buyersNeeded(price(6.01, 6.01, '份'))).toBe('约 1 万份')
    expect(buyersNeeded(price(200000, 200000, '单'))).toBe('约 1 单')
  })

  it('真实数据：渲染得出来，不露内部编号，合计对得上', () => {
    const { container } = render(<MemoryRouter><Opportunities /></MemoryRouter>)
    const text = container.textContent ?? ''
    expect(text).not.toMatch(/\b(?:L|EV|P|OP|DIR)-\d/)
    expect(text).not.toMatch(/undefined|NaN|没记录/)
    expect(Object.keys(OPPORTUNITIES.dropped)).toHaveLength(OPPORTUNITIES.counts.dropped)
    for (const a of OPPORTUNITIES.active) expect(text).toContain(a.stop)
  })

  it('站内搜「商机」和拼音 zsy 都能找到', () => {
    for (const q of ['商机', 'zsy']) expect(searchPages(q).some(p => p.path === '/life/opportunities')).toBe(true)
  })
})
