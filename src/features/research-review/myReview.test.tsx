import React from 'react'
import { MemoryRouter } from 'react-router-dom'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MyDecisionReview from './MyDecisionReview'
import ResearchReview from '../../pages/ResearchReview'
import { buildReviewRows, readLocalCandidates } from './myReview'
import { CANDIDATES_KEY } from '../candidates/store'
import { INVEST_GROUPS, investSearchExtras } from '../../data/siteMap'
import { OWNER_EXPOSURE_AS_OF, PROGRESS, REVIEW_AS_OF } from './reviewData'
import ownerAllocation from '../investment-plan/ownerAllocation.json'
import type { CandidateItem, DecisionRecord } from '../candidates/validation'

const rec = (over: Partial<DecisionRecord> = {}): DecisionRecord => ({ at: '2026-12-01T08:00:00.000Z', action: 'watch', why: '理由A', wrong: '证伪A', nextCheck: '2026-12-20', ...over })
const item = (code: string, decisions?: DecisionRecord[], market: CandidateItem['market'] = 'us'): CandidateItem =>
  ({ market, code, addedAt: '2026-11-01T00:00:00.000Z', ...(decisions ? { decisions } : {}) })
const TODAY = '2026-12-17'

beforeEach(() => localStorage.clear())
afterEach(() => cleanup())

describe('buildReviewRows', () => {
  it('日期边界：昨天逾期、今天单列、明天以后；无记录单独放最后', () => {
    const rows = buildReviewRows([
      item('NONE'), item('LATER', [rec({ nextCheck: '2026-12-18' })]), item('TODAY', [rec({ nextCheck: '2026-12-17' })]), item('LATE', [rec({ nextCheck: '2026-12-16' })]),
    ], TODAY)
    expect(rows.map(r => [r.item.code, r.bucket])).toEqual([['LATE', 'overdue'], ['TODAY', 'today'], ['LATER', 'upcoming'], ['NONE', 'unrecorded']])
    expect(rows[0].overdueDays).toBe(1)
  })
  it('每家公司只取最新一条；旧记录的日期不影响分组', () => {
    const rows = buildReviewRows([item('AAPL', [rec({ nextCheck: '2026-12-01' }), rec({ at: '2026-12-10T00:00:00Z', action: 'hold', nextCheck: '2027-01-05' })])], TODAY)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ bucket: 'upcoming', recordCount: 2 })
    expect(rows[0].latest?.action).toBe('hold')
  })
  it('同一证券重复出现时只留一行，保留决策更新的那条', () => {
    const rows = buildReviewRows([item('AAPL'), item('AAPL', [rec()], 'ndx')], TODAY)
    expect(rows).toHaveLength(1)
    expect(rows[0].bucket).not.toBe('unrecorded')
  })
  it('按复查日升序，同日保持原顺序', () => {
    const rows = buildReviewRows([item('B', [rec({ nextCheck: '2026-12-30' })]), item('A', [rec({ nextCheck: '2026-12-20' })]), item('C', [rec({ nextCheck: '2026-12-20' })])], TODAY)
    expect(rows.map(r => r.item.code)).toEqual(['A', 'C', 'B'])
  })
})

describe('readLocalCandidates', () => {
  it('缺失为空；坏 JSON 与坏结构为读取异常；都不写回', () => {
    expect(readLocalCandidates().status).toBe('empty')
    localStorage.setItem(CANDIDATES_KEY, '{坏')
    expect(readLocalCandidates().status).toBe('unreadable')
    localStorage.setItem(CANDIDATES_KEY, JSON.stringify({ not: 'list' }))
    expect(readLocalCandidates().status).toBe('unreadable')
    localStorage.setItem(CANDIDATES_KEY, '[]')
    expect(readLocalCandidates().status).toBe('empty')
    // v1 写法：读取会被迁移，但不写回
    localStorage.setItem(CANDIDATES_KEY, JSON.stringify([item('aapl', [rec()])]))
    const before = localStorage.getItem(CANDIDATES_KEY)
    const set = vi.spyOn(Storage.prototype, 'setItem')
    readLocalCandidates()
    expect(set).not.toHaveBeenCalled()
    expect(localStorage.getItem(CANDIDATES_KEY)).toBe(before)
    set.mockRestore()
  })
  it('存储访问抛错时按读取异常处理', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
    expect(readLocalCandidates().status).toBe('unreadable')
    get.mockRestore()
  })
})

describe('MyDecisionReview', () => {
  const view = (items: CandidateItem[]) => render(<MemoryRouter><MyDecisionReview today={TODAY} read={() => ({ status: 'ok', items })} /></MemoryRouter>)

  it('明确仅本机、不计算收益；个人详情默认折叠，展开见理由/证伪/复查日与跳转', () => {
    view([item('AAPL', [rec({ why: '护城河稳', wrong: '服务收入连降两季', nextCheck: '2026-12-10' })])])
    expect(screen.getByText('仅本机')).toBeTruthy()
    expect(document.querySelector('details')!.hasAttribute('open')).toBe(false)
    expect(screen.getByText(/最近记录：观察 · 复查日 2026-12-10（逾期 7 天）/)).toBeTruthy()
    fireEvent.click(screen.getByText(/标普500 AAPL/))
    const body = document.querySelector('.mr-row__body') as HTMLElement
    expect(within(body).getByText('护城河稳')).toBeTruthy()
    expect(within(body).getByText('服务收入连降两季')).toBeTruthy()
    expect(within(body).getByRole('link', { name: '看这家公司' }).getAttribute('href')).toBe('/research-notes/us/AAPL')
    expect(within(body).getByRole('link', { name: '去候选池操作' }).getAttribute('href')).toBe('/candidates')
    expect(document.body.textContent).not.toMatch(/盈利|亏损|收益率为|胜率为/)
  })
  it('「卖出」不当作清仓', () => {
    view([item('AAPL', [rec({ action: 'sell' })])])
    expect(screen.getByText(/不等于已清仓/)).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/已清仓(?!；)/)
  })
  it('长文与特殊字符按文本渲染，不被当作 HTML', () => {
    const long = '很长的理由'.repeat(200) + '<img src=x onerror=alert(1)>'
    view([item('AAPL', [rec({ why: long })])])
    expect(document.querySelector('.mr-fields img')).toBeNull()
    expect(document.querySelector('.mr-fields')!.textContent).toContain('<img src=x')
  })
  it('空与读取异常给出引导', () => {
    cleanup()
    render(<MemoryRouter><MyDecisionReview today={TODAY} read={() => ({ status: 'empty' })} /></MemoryRouter>)
    expect(screen.getByText('这台设备上还没有候选记录')).toBeTruthy()
    cleanup()
    render(<MemoryRouter><MyDecisionReview today={TODAY} read={() => ({ status: 'unreadable' })} /></MemoryRouter>)
    expect(screen.getByText('读不到本机候选记录')).toBeTruthy()
    expect(screen.getByRole('link', { name: '候选池' }).getAttribute('href')).toBe('/candidates')
  })
})

describe('整页', () => {
  it('个人区在作者存档之前，存档与静态评估仍在', () => {
    localStorage.setItem(CANDIDATES_KEY, JSON.stringify([item('AAPL', [rec()])]))
    render(<MemoryRouter><ResearchReview /></MemoryRouter>)
    const mine = screen.getByRole('heading', { level: 2, name: '我的决策复盘' })
    const archive = screen.getAllByRole('note').find(n => n.textContent?.includes('存档快照'))!
    const progress = screen.getByRole('heading', { name: `作者的 ${PROGRESS.length} 项研究进度` })
    expect(mine.compareDocumentPosition(progress) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(mine.compareDocumentPosition(archive) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: '三、建议顺序' })).toBeTruthy()
  })
})

describe('可发现性与日期口径', () => {
  it('站点地图保留原标签，描述与别名能搜到决策复盘和证伪条件', () => {
    const link = INVEST_GROUPS.flatMap(g => g.links).find(l => l.path === '/invest/review')!
    expect(link.label).toBe('复盘：还要补什么')
    expect(link.desc).toContain('我的决策复盘')
    expect(link.desc).toContain('证伪条件')
    const extras = investSearchExtras('/invest/review', '')
    for (const w of ['改进清单', '待办', '决策复盘', '证伪条件', '复查日']) expect(extras).toContain(w)
  })
  it.each([{ items: [] }, { items: [item('AAPL')] }])('没有写过决定时作者进度在前 %#', ({ items }) => {
    localStorage.setItem(CANDIDATES_KEY, JSON.stringify(items))
    render(<MemoryRouter><ResearchReview /></MemoryRouter>)
    const headings = screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent)
    expect(headings.slice(0, 2)).toEqual([`作者的 ${PROGRESS.length} 项研究进度`, '我的决策复盘'])
  })
  it('副标题说明没有记录时的阅读顺序', () => {
    render(<MemoryRouter><ResearchReview /></MemoryRouter>)
    expect(screen.getByText('先看作者的研究进度，再看这台设备上的复盘记录。')).toBeTruthy()
  })
  it('集中度读数的时点来自模拟组合数据，不等于作者存档日，页面分别标注', () => {
    expect(OWNER_EXPOSURE_AS_OF).toBe(ownerAllocation.asOf.slice(0, 10))
    expect(OWNER_EXPOSURE_AS_OF).not.toBe(REVIEW_AS_OF)
    render(<MemoryRouter><ResearchReview /></MemoryRouter>)
    expect(screen.getByText(/AI 标签合计（按成本，现算）/)).toBeTruthy()
    expect(screen.getByText(new RegExp(`数据时点 ${OWNER_EXPOSURE_AS_OF}`))).toBeTruthy()
    expect(screen.getByText('研究登记（存档）')).toBeTruthy()
  })
  it('公司跳转附带全投资搜索兜底，且只含公司代码、不含理由等本机内容', () => {
    render(<MemoryRouter><MyDecisionReview today={TODAY} read={() => ({ status: 'ok', items: [item('NVDA', [rec({ why: '秘密理由' })], 'ndx')] })} /></MemoryRouter>)
    const href = screen.getByRole('link', { name: '在全投资搜索中查找' }).getAttribute('href')!
    expect(href).toBe('/invest?q=NVDA')
    expect(href).not.toContain('秘密')
  })
})
