import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createEmptyPlan, type PlanDocument, type ResearchPosition } from '../types'
import { parsePlanDocument } from '../validation'
import { ResearchHoldingsEditor } from './ResearchHoldingsEditor'
import { ResearchImportPanel } from './ResearchImportPanel'

// 虚构的公司库片段
vi.mock('../../../utils/dataJson', async importOriginal => {
  const actual = await importOriginal<typeof import('../../../utils/dataJson')>()
  return {
    ...actual,
    loadDataJson: vi.fn(async (name: string) => {
      if (name === 'company-index.json')
        return {
          items: [
            { c: 'MSFT', n: '微软', m: 'us', s: '信息技术' },
            { c: '00700', n: '腾讯控股', m: 'hk', s: '软件服务' },
            { c: '600519', n: '贵州茅台', m: 'cn', s: '主要消费' },
          ],
        }
      throw new Error('not mocked')
    }),
  }
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const NOW = '2026-11-14T12:00:00.000Z'
const TODAY = '2026-11-14'

function setup(initial: PlanDocument) {
  let doc = initial
  const onPatch = vi.fn(async (change: (d: PlanDocument) => PlanDocument) => {
    const parsed = parsePlanDocument(change(doc), TODAY)
    if (parsed.ok) doc = parsed.value
    return { ok: parsed.ok, reason: parsed.ok ? undefined : 'invalid' }
  })
  const view = render(
    <MemoryRouter>
      <ResearchHoldingsEditor doc={doc} today={TODAY} now={NOW} onPatch={onPatch} />
    </MemoryRouter>,
  )
  const rerender = () =>
    view.rerender(
      <MemoryRouter>
        <ResearchHoldingsEditor doc={doc} today={TODAY} now={NOW} onPatch={onPatch} />
      </MemoryRouter>,
    )
  return { onPatch, get doc() { return doc }, rerender }
}

const paste = (text: string) => {
  const box = screen.getByLabelText('持仓清单')
  fireEvent.change(box, { target: { value: text } })
}

const existingRow = (over: Partial<ResearchPosition>): ResearchPosition => ({
  id: 'research-old',
  label: 'MSFT 微软',
  mark: { value: { currency: 'CNY', amount: '1000.00' }, asOf: TODAY, source: 'manual', verifiedAt: NOW },
  instrument: { market: 'us', code: 'MSFT' },
  candidateRef: null,
  riskTags: ['云计算'],
  exposure: { currency: null, market: null, sector: null },
  holding: null,
  ...over,
})

describe('ResearchImportPanel（在研究持仓区里）', () => {
  it('粘贴 → 预览（不保存）→ 添加 N 条；金额留空、主题写进 riskTags、非证券 instrument 为空', async () => {
    const user = userEvent.setup()
    const s = setup(createEmptyPlan(NOW, 'plan-1'))
    paste('MSFT 微软 | 云计算\n00700 | 互联网\n600519 茅台 | 消费\nETH 以太坊 | 加密\n黄金 | 防守\n不知道是什么')
    const table = await screen.findByRole('table', { name: '预览（还没保存）' })
    await waitFor(() => expect(within(table).getByText('腾讯控股')).toBeTruthy())
    expect(within(table).getByText('美股 · 美元')).toBeTruthy()
    expect(within(table).getByText('港股 · 港币')).toBeTruthy()
    expect(within(table).getByText('A股 · 人民币')).toBeTruthy()
    expect(within(table).getByText('加密资产（非证券）· 其他外币')).toBeTruthy()
    expect(within(table).getByText('黄金（非证券）· 黄金（美元定价）')).toBeTruthy()
    expect(within(table).getByText('无法解析')).toBeTruthy()
    // 名称和公司库不一致（茅台 vs 贵州茅台 算包含，不提醒）
    expect(within(table).queryByText(/请确认代码没写错/)).toBeNull()
    expect(s.onPatch).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: '添加 5 条' }))
    await waitFor(() => expect(s.onPatch).toHaveBeenCalledTimes(1))
    expect(s.doc.research.map(r => r.label)).toEqual(['MSFT 微软', '00700 腾讯控股', '600519 茅台', 'ETH 以太坊', '黄金'])
    expect(s.doc.research.every(r => r.mark.value === null)).toBe(true)
    expect(s.doc.research[0].riskTags).toEqual(['云计算'])
    expect(s.doc.research[1].instrument).toEqual({ market: 'hk', code: '00700' })
    expect(s.doc.research[3]).toMatchObject({ instrument: null, exposure: { currency: 'OTHER', market: 'other', sector: '加密资产' } })
    expect(s.doc.research[4].exposure.currency).toBe('XAU')
    expect(new Set(s.doc.research.map(r => r.id)).size).toBe(5)
    expect(screen.getByText(/已添加 5 条研究持仓/)).toBeTruthy()
    expect((screen.getByLabelText('持仓清单') as HTMLTextAreaElement).value).toBe('')
  })

  it('与已有研究持仓重复：默认跳过；勾选「重复的也添加」后一起加', async () => {
    const user = userEvent.setup()
    const s = setup({ ...createEmptyPlan(NOW, 'plan-1'), research: [existingRow({})] })
    paste('MSFT | 云计算\n600519 | 消费')
    await screen.findByText('重复，默认跳过')
    expect(screen.getByRole('button', { name: '添加 1 条' })).toBeTruthy()
    await user.click(screen.getByLabelText(/重复的也添加/))
    await user.click(screen.getByRole('button', { name: '添加 2 条' }))
    await waitFor(() => expect(s.doc.research).toHaveLength(3))
    expect(s.doc.research.filter(r => r.instrument?.code === 'MSFT')).toHaveLength(2)
  })

  it('只记了研究合计时沿用确认流程：取消不写，确认后清掉合计再加明细', async () => {
    const user = userEvent.setup()
    const s = setup({
      ...createEmptyPlan(NOW, 'plan-1'),
      researchTotalOnly: { value: { currency: 'CNY', amount: '5000.00' }, asOf: TODAY, source: 'manual', verifiedAt: NOW },
      researchCompleteAt: NOW,
    })
    paste('MSFT | 云计算')
    const btn = await screen.findByRole('button', { name: '添加 1 条' })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false)
    await user.click(btn)
    expect(confirm).toHaveBeenCalledWith('切换后将不再计入研究合计金额，确认替换？')
    expect(s.onPatch).not.toHaveBeenCalled()
    confirm.mockReturnValueOnce(true)
    await user.click(btn)
    await waitFor(() => expect(s.onPatch).toHaveBeenCalledTimes(1))
    expect(s.doc.researchTotalOnly).toBeNull()
    expect(s.doc.researchCompleteAt).toBeNull()
    expect(s.doc.research).toHaveLength(1)
  })

  it('剩余行数不够时只加能加的，并说明', async () => {
    const user = userEvent.setup()
    const many: ResearchPosition[] = Array.from({ length: 199 }, (_, i) =>
      existingRow({ id: `research-${i}`, label: `持仓${i}`, instrument: null, mark: { value: null, asOf: null, source: 'manual', verifiedAt: null } }),
    )
    // 直接渲染面板（整页 199 行太慢）
    let doc: PlanDocument = { ...createEmptyPlan(NOW, 'plan-1'), research: many }
    const onPatch = vi.fn(async (change: (d: PlanDocument) => PlanDocument) => {
      const parsed = parsePlanDocument(change(doc), TODAY)
      if (parsed.ok) doc = parsed.value
      return { ok: parsed.ok }
    })
    render(<ResearchImportPanel doc={doc} onPatch={onPatch} />)
    paste('MSFT\n600519')
    expect(await screen.findByText(/多出的 1 条不会添加/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '添加 1 条' }))
    await waitFor(() => expect(doc.research).toHaveLength(200))
  })

  it('研究持仓行可以改主题标签（逗号分隔，去重，最多 8 个）', async () => {
    const s = setup({ ...createEmptyPlan(NOW, 'plan-1'), research: [existingRow({})] })
    const input = screen.getByLabelText(/主题标签/) as HTMLInputElement
    expect(input.value).toBe('云计算')
    fireEvent.change(input, { target: { value: 'AI，云计算、AI, 1,2,3,4,5,6,7' } })
    fireEvent.blur(input)
    await waitFor(() => expect(s.onPatch).toHaveBeenCalled())
    expect(s.doc.research[0].riskTags).toEqual(['AI', '云计算', '1', '2', '3', '4', '5', '6'])
  })
})
