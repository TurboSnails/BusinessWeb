import React from 'react'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createEmptyPlan, type PlanDocument, type ResearchPosition } from '../types'
import { parsePlanDocument } from '../validation'
import { parseTagInput, ResearchHoldingsEditor } from './ResearchHoldingsEditor'

afterEach(() => cleanup())

const NOW = '2026-11-14T12:00:00.000Z'
const TODAY = '2026-11-14'

describe('ResearchHoldingsEditor', () => {
  it('R-2: 研究持仓可用草稿+核对+保存写入市值（与 blur 顺序无关）', async () => {
    const user = userEvent.setup()
    let doc = createEmptyPlan(NOW, 'plan-1')
    doc = {
      ...doc,
      research: [
        {
          id: 'r1',
          label: '研究A',
          mark: { value: null, asOf: null, source: 'manual', verifiedAt: null },
          instrument: null,
          candidateRef: null,
          riskTags: [],
          exposure: { currency: null, market: null, sector: null },
          holding: null,
        },
      ],
    }
    const onPatch = vi.fn(async (change: (d: typeof doc) => typeof doc) => {
      const next = change(doc)
      const parsed = parsePlanDocument(next, TODAY)
      expect(parsed.ok).toBe(true)
      if (parsed.ok) doc = parsed.value
      return { ok: parsed.ok }
    })
    render(
      <MemoryRouter>
        <ResearchHoldingsEditor doc={doc} today={TODAY} now={NOW} onPatch={onPatch} />
      </MemoryRouter>,
    )
    const row = screen.getByDisplayValue('研究A').closest('li')!
    await user.type(within(row).getByLabelText(/^市值（元）$/), '20000')
    const date = within(row).getByLabelText(/^估值日期$/) as HTMLInputElement
    await user.clear(date)
    await user.type(date, '2026-11-10')
    await user.click(within(row).getByLabelText(/这些金额已按该日核对/))
    await user.click(within(row).getByRole('button', { name: '保存本条市值' }))
    await waitFor(() => expect(doc.research[0]?.mark.value?.amount).toBe('20000.00'))
    expect(doc.research[0]?.mark.asOf).toBe('2026-11-10')
  })


  it('标签输入：全角逗号、顿号分隔，去重，最多 8 个', () => {
    expect(parseTagInput('科技，能源、科技, 加密')).toEqual(['科技', '能源', '加密'])
    expect(parseTagInput('a,b,c,d,e,f,g,h,i')).toHaveLength(8)
  })

  it('只记合计：保存前确认替换已有逐条持仓', async () => {
    const user = userEvent.setup()
    let doc: PlanDocument = {
      ...createEmptyPlan(NOW, 'plan-1'),
      research: [
        {
          id: 'r1',
          label: '研究A',
          mark: { value: null, asOf: null, source: 'manual', verifiedAt: null },
          instrument: null,
          candidateRef: null,
          riskTags: [],
          exposure: { currency: null, market: null, sector: null },
          holding: null,
        },
      ],
    }
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const onPatch = vi.fn(async (change: (d: PlanDocument) => PlanDocument) => {
      const parsed = parsePlanDocument(change(doc), TODAY)
      if (parsed.ok) doc = parsed.value
      return { ok: parsed.ok }
    })
    render(
      <MemoryRouter>
        <ResearchHoldingsEditor doc={doc} today={TODAY} now={NOW} onPatch={onPatch} />
      </MemoryRouter>,
    )
    await user.click(screen.getByText(/其他记法/))
    await user.type(screen.getByLabelText(/或仅填主动合计/), '30000')
    await user.type(screen.getByLabelText(/合计估值日期/), '2026-11-10')
    const checks = screen.getAllByLabelText(/这些金额已按该日核对/)
    await user.click(checks[checks.length - 1]!)
    await user.click(screen.getByRole('button', { name: '保存研究合计' }))
    expect(confirm).toHaveBeenCalled()
    expect(onPatch).not.toHaveBeenCalled()
    confirm.mockReturnValue(true)
    await user.click(screen.getByRole('button', { name: '保存研究合计' }))
    await waitFor(() => expect(doc.research).toHaveLength(0))
    expect(doc.researchTotalOnly?.value?.amount).toBe('30000.00')
    confirm.mockRestore()
  })
})

describe('ResearchHoldingsEditor 关联候选与敞口（6.3 / 6.5）', () => {
  const researchRow: ResearchPosition = {
    id: 'r1',
    label: '研究持仓',
    mark: { value: null, asOf: null, source: 'manual' as const, verifiedAt: null },
    instrument: null,
    candidateRef: null,
    riskTags: [],
    exposure: { currency: null, market: null, sector: null },
    holding: null,
  }
  const candidates = [
    { market: 'cn' as const, code: '600519', addedAt: NOW },
    { market: 'hk' as const, code: '00700', addedAt: NOW },
    {
      market: 'ndx' as const,
      code: 'NVDA',
      addedAt: NOW,
      decisions: [
        { at: '2026-10-01T00:00:00.000Z', action: 'watch' as const, why: '算力', wrong: '数据中心收入连续两季下滑', nextCheck: '2026-12-31' },
        { at: '2026-11-01T00:00:00.000Z', action: 'buy' as const, why: '算力', wrong: '毛利率跌破 60%', nextCheck: '2026-11-10' },
      ],
    },
  ]

  function setup(candidateRef: ResearchPosition['candidateRef'] = null) {
    let doc: PlanDocument = { ...createEmptyPlan(NOW, 'plan-1'), research: [{ ...researchRow, candidateRef }] }
    const onPatch = vi.fn(async (change: (d: typeof doc) => typeof doc) => {
      const parsed = parsePlanDocument(change(doc), TODAY)
      expect(parsed.ok).toBe(true)
      if (parsed.ok) doc = parsed.value
      return { ok: parsed.ok }
    })
    const ui = () => (
      <MemoryRouter>
        <ResearchHoldingsEditor doc={doc} today={TODAY} now={NOW} onPatch={onPatch} candidates={candidates} />
      </MemoryRouter>
    )
    const view = render(ui())
    return {
      get doc() {
        return doc
      },
      rerender: () => view.rerender(ui()),
    }
  }

  it('选关联候选写入 candidateRef 与交易地，行内显示最新决策的「什么情况说明我错了」和检查日', async () => {
    const user = userEvent.setup()
    const s = setup()
    await user.selectOptions(screen.getByLabelText(/关联候选/), 'ndx:NVDA')
    await waitFor(() => expect(s.doc.research[0].candidateRef).toEqual({ market: 'ndx', code: 'NVDA' }))
    expect(s.doc.research[0].instrument).toEqual({ market: 'us', code: 'NVDA' })
    expect(s.doc.research[0].label).toBe('NVDA')
    s.rerender()
    const box = screen.getByTestId('ip-decision')
    expect(box.textContent).toContain('毛利率跌破 60%')
    expect(box.textContent).toContain('2026-11-10')
    expect(box.textContent).toContain('已到，该复查了')
    expect(box.textContent).not.toContain('数据中心收入')
  })

  it.each(['us', 'ndx', 'adr'] as const)('旧引用 %s:NVDA 能关联 ndx:NVDA，且不改写计划里的引用', async market => {
    const s = setup({ market, code: 'NVDA' })
    expect((screen.getByLabelText(/关联候选/) as HTMLSelectElement).value).toBe('ndx:NVDA')
    expect(screen.getByTestId('ip-decision').textContent).toContain('毛利率跌破 60%')
    expect(screen.queryByText(/已不在候选池|不在这台设备的候选池/)).toBeNull()
    expect(s.doc.research[0].candidateRef).toEqual({ market, code: 'NVDA' })
  })

  it('旧引用 hk:700 能关联候选 hk:00700', async () => {
    const s = setup({ market: 'hk', code: '700' })
    expect((screen.getByLabelText(/关联候选/) as HTMLSelectElement).value).toBe('hk:00700')
    expect(screen.getByText(/这家还没有决策记录/)).toBeTruthy()
    expect(screen.queryByText(/已不在候选池|不在这台设备的候选池/)).toBeNull()
    expect(s.doc.research[0].candidateRef).toEqual({ market: 'hk', code: '700' })
  })

  it('无决策记录的候选给出去候选池的提示；取消关联清空 candidateRef 与 instrument', async () => {
    const user = userEvent.setup()
    const s = setup()
    await user.selectOptions(screen.getByLabelText(/关联候选/), 'cn:600519')
    await waitFor(() => expect(s.doc.research[0].candidateRef).toEqual({ market: 'cn', code: '600519' }))
    s.rerender()
    expect(screen.getByText(/这家还没有决策记录/)).toBeTruthy()
    await user.selectOptions(screen.getByLabelText(/关联候选/), '')
    await waitFor(() => expect(s.doc.research[0].candidateRef).toBeNull())
    expect(s.doc.research[0].instrument).toBeNull()
  })

  it('研究持仓可手动标注定价币种', async () => {
    const user = userEvent.setup()
    const s = setup()
    await user.selectOptions(screen.getByLabelText(/定价币种/), 'HKD')
    await waitFor(() => expect(s.doc.research[0].exposure).toEqual({ currency: 'HKD', market: null, sector: null }))
  })
})

describe('ResearchHoldingsEditor 删除与全部清空（页内两步确认）', () => {
  const made = (id: string, label: string): ResearchPosition => ({
    id,
    label,
    mark: { value: { currency: 'CNY', amount: '1000.00' }, asOf: TODAY, source: 'manual', verifiedAt: NOW },
    instrument: null,
    candidateRef: null,
    riskTags: ['样例主题'],
    exposure: { currency: null, market: null, sector: null },
    holding: null,
  })

  function setup() {
    let doc: PlanDocument = {
      ...createEmptyPlan(NOW, 'plan-del'),
      research: [made('r-a', '样例甲'), made('r-b', '样例乙'), made('r-c', '样例丙')],
      researchCompleteAt: NOW,
      localRevision: 3,
    }
    const onPatch = vi.fn(async (change: (d: PlanDocument) => PlanDocument, expected?: number) => {
      expect(expected).toBe(doc.localRevision)
      const parsed = parsePlanDocument(change(doc), TODAY)
      expect(parsed.ok).toBe(true)
      if (parsed.ok) doc = { ...parsed.value, localRevision: doc.localRevision + 1 }
      return { ok: parsed.ok, document: doc }
    })
    const ui = () => (
      <MemoryRouter>
        <ResearchHoldingsEditor doc={doc} today={TODAY} now={NOW} onPatch={onPatch} />
      </MemoryRouter>
    )
    const view = render(ui())
    return {
      onPatch,
      get doc() {
        return doc
      },
      rerender: () => view.rerender(ui()),
    }
  }
  const rowOf = (label: string): HTMLElement => screen.getByDisplayValue(label).closest('li')!

  it('删除一行：先变成「确认删除 / 取消」，取消不写；确认后经 onPatch 只删这一行，不弹窗', async () => {
    const user = userEvent.setup()
    const confirm = vi.spyOn(window, 'confirm')
    const s = setup()
    await user.click(within(rowOf('样例乙')).getByRole('button', { name: '删除' }))
    expect(within(rowOf('样例乙')).getByRole('button', { name: '确认删除' })).toBeTruthy()
    // 别的行不受影响
    expect(within(rowOf('样例甲')).queryByRole('button', { name: '确认删除' })).toBeNull()
    await user.click(within(rowOf('样例乙')).getByRole('button', { name: '取消' }))
    expect(within(rowOf('样例乙')).getByRole('button', { name: '删除' })).toBeTruthy()
    expect(s.onPatch).not.toHaveBeenCalled()

    await user.click(within(rowOf('样例乙')).getByRole('button', { name: '删除' }))
    await user.click(within(rowOf('样例乙')).getByRole('button', { name: '确认删除' }))
    await waitFor(() => expect(s.doc.research.map(r => r.id)).toEqual(['r-a', 'r-c']))
    expect(s.onPatch).toHaveBeenCalledTimes(1)
    expect(s.doc.researchCompleteAt).toBeNull()
    s.rerender()
    expect(screen.queryByDisplayValue('样例乙')).toBeNull()
    expect(screen.getAllByRole('button', { name: '删除' })).toHaveLength(2)
    expect(confirm).not.toHaveBeenCalled()
    confirm.mockRestore()
  })

  it('全部清空：两步确认，取消不写；确认后清空研究持仓，配置类别不动，不弹窗', async () => {
    const user = userEvent.setup()
    const confirm = vi.spyOn(window, 'confirm')
    const s = setup()
    await user.click(screen.getByRole('button', { name: '全部清空' }))
    expect(screen.getByRole('group', { name: '全部清空持仓' }).textContent).toContain('清空全部 3 条持仓')
    await user.click(within(screen.getByRole('group', { name: '全部清空持仓' })).getByRole('button', { name: '取消' }))
    expect(s.onPatch).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: '全部清空' }))
    await user.click(screen.getByRole('button', { name: '确认清空' }))
    await waitFor(() => expect(s.doc.research).toHaveLength(0))
    expect(s.onPatch).toHaveBeenCalledTimes(1)
    expect(s.doc.core).toEqual([])
    expect(s.doc.researchCompleteAt).toBeNull()
    s.rerender()
    expect(screen.queryByRole('button', { name: '全部清空' })).toBeNull()
    expect(screen.queryByRole('button', { name: '删除' })).toBeNull()
    expect(confirm).not.toHaveBeenCalled()
    confirm.mockRestore()
  })

  it('写入失败时留在原处并给出提示', async () => {
    const user = userEvent.setup()
    const doc: PlanDocument = { ...createEmptyPlan(NOW, 'plan-fail'), research: [made('r-a', '样例甲')] }
    const onPatch = vi.fn(async () => ({ ok: false, reason: 'revision-conflict' as const }))
    render(
      <MemoryRouter>
        <ResearchHoldingsEditor doc={doc} today={TODAY} now={NOW} onPatch={onPatch} />
      </MemoryRouter>,
    )
    await user.click(screen.getByRole('button', { name: '删除' }))
    await user.click(screen.getByRole('button', { name: '确认删除' }))
    expect(await within(rowOf('样例甲')).findByRole('alert')).toBeTruthy()
    expect(screen.getByRole('button', { name: '删除' })).toBeTruthy()
  })
})
