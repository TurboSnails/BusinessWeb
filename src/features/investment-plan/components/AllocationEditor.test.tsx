import React from 'react'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createEmptyPlan } from '../types'
import { parsePlanDocument } from '../validation'
import { AllocationEditor } from './AllocationEditor'

afterEach(() => cleanup())

const NOW = '2026-11-14T12:00:00.000Z'
const TODAY = '2026-11-14'

describe('AllocationEditor P1', () => {
  it('P1-1: 输入市值并核对后，落盘文档不含 stray amount，mark 有值', async () => {
    const user = userEvent.setup()
    let doc = createEmptyPlan(NOW, 'plan-1')
    doc = {
      ...doc,
      core: [
        {
          id: 'core-1',
          label: '股票类',
          targetBps: 5000,
          relativeBandBps: 2500,
          mark: { value: null, asOf: null, source: 'manual', verifiedAt: null },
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
      return { ok: parsed.ok, reason: parsed.ok ? undefined : 'invalid' }
    })

    render(
      <MemoryRouter>
        <AllocationEditor doc={doc} today={TODAY} now={NOW} onPatch={onPatch} />
      </MemoryRouter>,
    )

    const amount = screen.getByLabelText(/本类别市值/)
    await user.clear(amount)
    await user.type(amount, '50000')
    const date = screen.getByLabelText(/^估值日期$/)
    await user.clear(date)
    await user.type(date, '2026-11-14')
    await user.click(screen.getAllByLabelText(/这些金额已按该日核对/)[0]!)
    await user.click(screen.getByRole('button', { name: '保存本类市值' }))

    await waitFor(() => expect(onPatch).toHaveBeenCalled())
    expect(doc.core[0].mark.value?.amount).toBe('50000.00')
    // 顶层无 stray amount/asOf 键（校验白名单会拒）
    expect('amount' in doc.core[0]).toBe(false)
    expect('asOf' in doc.core[0]).toBe(false)
    const parsed = parsePlanDocument(doc, TODAY)
    expect(parsed.ok).toBe(true)
  })

  it('P1-4: 切换视图不抹掉另一侧；保存合计才确认替换', async () => {
    const user = userEvent.setup()
    let doc = createEmptyPlan(NOW, 'plan-1')
    doc = {
      ...doc,
      core: [
        {
          id: 'core-1',
          label: '股票类',
          targetBps: 5000,
          relativeBandBps: 2500,
          mark: {
            value: { currency: 'CNY', amount: '80000.00' },
            asOf: '2026-11-14',
            source: 'manual',
            verifiedAt: NOW,
          },
          riskTags: [],
          exposure: { currency: null, market: null, sector: null },
          holding: null,
        },
      ],
    }
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const onPatch = vi.fn(async (change: (d: typeof doc) => typeof doc) => {
      doc = change(doc)
      return { ok: true }
    })
    render(
      <MemoryRouter>
        <AllocationEditor doc={doc} today={TODAY} now={NOW} onPatch={onPatch} />
      </MemoryRouter>,
    )
    await user.click(screen.getByRole('button', { name: /仅填底仓合计/ }))
    expect(doc.core).toHaveLength(1)
    expect(onPatch).not.toHaveBeenCalled()
    await user.type(screen.getByLabelText(/底仓合计/), '90000')
    const asOfInputs = screen.getAllByLabelText(/估值日期/)
    await user.clear(asOfInputs[0]!)
    await user.type(asOfInputs[0]!, '2026-11-14')
    await user.click(screen.getAllByLabelText(/这些金额已按该日核对/)[0]!)
    await user.click(screen.getByRole('button', { name: '保存合计' }))
    expect(confirm).toHaveBeenCalled()
    expect(doc.core).toHaveLength(1)
    confirm.mockReturnValue(true)
    await user.click(screen.getByRole('button', { name: '保存合计' }))
    await waitFor(() => expect(doc.core).toHaveLength(0))
    expect(doc.coreTotalOnly?.value?.amount).toBe('90000.00')
  })

  it('R-3: 外窗更新后目标草稿清掉、输入跟文档；未改动 blur 不写回旧值', async () => {
    const user = userEvent.setup()
    let doc = createEmptyPlan(NOW, 'plan-1')
    doc = {
      ...doc,
      core: [
        {
          id: 'legacy-1',
          label: '宽基样例',
          targetBps: 4000,
          relativeBandBps: 2500,
          mark: {
            value: { currency: 'CNY', amount: '120000.00' },
            asOf: null,
            source: 'legacy',
            verifiedAt: null,
          },
          riskTags: [],
          exposure: { currency: null, market: null, sector: null },
          holding: null,
        },
      ],
      localRevision: 1,
    }
    const onPatch = vi.fn(async (change: (d: typeof doc) => typeof doc) => {
      doc = { ...change(doc), localRevision: doc.localRevision + 1 }
      return { ok: true, document: doc }
    })
    const { rerender } = render(
      <MemoryRouter>
        <AllocationEditor doc={doc} today={TODAY} now={NOW} onPatch={onPatch} />
      </MemoryRouter>,
    )
    // 本页留着一个没提交的草稿 45
    const target = screen.getByLabelText(/目标比例/) as HTMLInputElement
    await user.clear(target)
    await user.type(target, '45')
    expect(target.value).toBe('45')

    // 另一窗口 / 云同步把目标清空、revision 前进
    doc = { ...doc, core: [{ ...doc.core[0], targetBps: null }], localRevision: 2 }
    rerender(
      <MemoryRouter>
        <AllocationEditor doc={doc} today={TODAY} now={NOW} onPatch={onPatch} />
      </MemoryRouter>,
    )
    // 受控输入跟文档 null，不是草稿 45 或旧的 40
    expect((screen.getByLabelText(/目标比例/) as HTMLInputElement).value).toBe('')
    await user.click(screen.getByLabelText(/目标比例/))
    await user.tab()
    expect(onPatch).not.toHaveBeenCalled()
    expect(doc.core[0].targetBps).toBeNull()
  })
})
