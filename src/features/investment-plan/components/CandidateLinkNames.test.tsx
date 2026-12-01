import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createEmptyPlan, type PlanDocument, type ResearchPosition } from '../types'
import { ResearchHoldingsEditor } from './ResearchHoldingsEditor'

// 虚构公司库与候选（ZZ 开头的代码不对应真实公司）
const { loadDataJson } = vi.hoisted(() => ({
  loadDataJson: vi.fn(async (name: string) => {
    if (name === 'company-index.json')
      return {
        items: [
          { c: 'ZZAA', n: '样例甲', m: 'us' },
          { c: '09999', n: '样例港股', m: 'hk' },
        ],
      }
    throw new Error(`unexpected ${name}`)
  }),
}))
vi.mock('../../../utils/dataJson', () => ({ loadDataJson }))

beforeEach(() => {
  loadDataJson.mockClear()
})
afterEach(() => cleanup())

const NOW = '2026-11-14T12:00:00.000Z'
const TODAY = '2026-11-14'
const row: ResearchPosition = {
  id: 'r1',
  label: '研究持仓',
  mark: { value: null, asOf: null, source: 'manual', verifiedAt: null },
  instrument: null,
  candidateRef: null,
  riskTags: [],
  exposure: { currency: null, market: null, sector: null },
  holding: null,
}
const doc: PlanDocument = { ...createEmptyPlan(NOW, 'plan-1'), research: [row] }
const candidates = [
  { market: 'ndx' as const, code: 'ZZAA', addedAt: NOW },
  { market: 'hk' as const, code: '9999', addedAt: NOW },
  { market: 'us' as const, code: 'ZZNO', addedAt: NOW },
]
const ui = (props: { loadNames?: boolean; candidates?: typeof candidates } = {}) => (
  <MemoryRouter>
    <ResearchHoldingsEditor doc={doc} today={TODAY} now={NOW} onPatch={vi.fn(async () => ({ ok: true }))} candidates={props.candidates ?? candidates} loadNames={props.loadNames} />
  </MemoryRouter>
)
const optionTexts = (): string[] => within(screen.getByLabelText(/关联候选/)).getAllByRole('option').map(o => o.textContent ?? '')

describe('「关联候选」下拉显示公司名', () => {
  it('编辑区没展开时不读公司库；点到下拉才载入，选项显示名称（公司库里没有的只显示代码）', async () => {
    render(ui())
    expect(loadDataJson).not.toHaveBeenCalled()
    expect(optionTexts()).toEqual(['不关联', '纳指100 ZZAA（无决策记录）', '港股 9999（无决策记录）', '标普500 ZZNO（无决策记录）'])
    fireEvent.focus(screen.getByLabelText(/关联候选/))
    await waitFor(() => expect(optionTexts()[1]).toBe('纳指100 ZZAA 样例甲（无决策记录）'))
    expect(loadDataJson).toHaveBeenCalledWith('company-index.json')
    // 港股 4 位写法按身份对上公司库的 5 位代码
    expect(optionTexts()[2]).toBe('港股 9999 样例港股（无决策记录）')
    expect(optionTexts()[3]).toBe('标普500 ZZNO（无决策记录）')
  })

  it('编辑区展开（loadNames）时直接载入', async () => {
    render(ui({ loadNames: true }))
    await waitFor(() => expect(optionTexts()[1]).toContain('样例甲'))
  })

  it('本机候选池为空：不读公司库，提示去候选池页同步并给出链接', () => {
    render(ui({ loadNames: true, candidates: [] }))
    expect(loadDataJson).not.toHaveBeenCalled()
    const hint = screen.getByTestId('ip-candidate-empty')
    expect(hint.textContent).toContain('存在云端')
    expect(hint.textContent).toContain('同步一次')
    expect(within(hint).getByRole('link', { name: '候选池页面' }).getAttribute('href')).toBe('/candidates')
  })
})
