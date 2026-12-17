// @vitest-environment jsdom
import React from 'react'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createEmptyPlan, type PlanDocument, type ResearchPosition } from '../investment-plan/types'
import type { PlanRead } from '../investment-plan/repository'
import { PlanOpening } from './PlanOpening'
import type { Entry, Ledger } from './types'
import { emptyLedger } from './types'

const getSnapshot = vi.fn((): PlanRead => ({
  mode: 'empty',
  document: null,
  unsaved: false,
  conflict: false,
}))

vi.mock('../investment-plan/repository', () => ({
  getPlanRepository: () => ({
    getSnapshot,
    subscribe: () => () => {},
    create: vi.fn(),
    patch: vi.fn(),
    replace: vi.fn(),
    clear: vi.fn(),
    refresh: vi.fn(),
  }),
}))

afterEach(() => {
  cleanup()
  getSnapshot.mockReset()
})

const TODAY = '2026-12-17'
const NOW = '2026-12-17T08:00:00.000Z'
const AS_OF = '2026-12-10'

function emptyMark(): ResearchPosition['mark'] {
  return { value: null, asOf: null, source: 'manual', verifiedAt: null }
}

function row(over: Partial<ResearchPosition> & Pick<ResearchPosition, 'id' | 'label'>): ResearchPosition {
  return {
    mark: emptyMark(),
    instrument: null,
    candidateRef: null,
    riskTags: [],
    exposure: { currency: null, market: null, sector: null },
    holding: null,
    ...over,
  }
}

function usdHolding(
  amount: string | null,
  shares: string | null,
  fxAsOf: string = AS_OF,
  rate = '7.10000000',
): NonNullable<ResearchPosition['holding']> {
  return {
    currency: 'USD',
    amount,
    cost: amount ? '1.00' : null,
    shares,
    fx: amount
      ? { rate, asOf: fxAsOf, source: 'manual' }
      : null,
  }
}

function readyDoc(research: ResearchPosition[]): PlanDocument {
  return { ...createEmptyPlan(NOW, 'plan-1'), research }
}

function setReady(research: ResearchPosition[]) {
  getSnapshot.mockReturnValue({
    mode: 'ready',
    document: readyDoc(research),
    unsaved: false,
    conflict: false,
  })
}

function renderOpen(props: Partial<React.ComponentProps<typeof PlanOpening>> = {}) {
  const onPick = props.onPick ?? vi.fn()
  const onCancel = props.onCancel ?? vi.fn()
  const ledger = props.ledger ?? emptyLedger(TODAY)
  const view = render(
    <PlanOpening
      ledger={ledger}
      today={props.today ?? TODAY}
      onPick={onPick}
      onCancel={onCancel}
    />,
  )
  return { ...view, onPick, onCancel, ledger }
}

beforeEach(() => {
  getSnapshot.mockReturnValue({
    mode: 'empty',
    document: null,
    unsaved: false,
    conflict: false,
  })
})

describe('PlanOpening', () => {
  it('空计划显示状态，不列出持仓', () => {
    renderOpen()
    expect(screen.getByText('本机尚无投资计划。')).toBeTruthy()
    expect(screen.queryByLabelText('本机研究持仓')).toBeNull()
    expect(screen.getByText(/不会还原过去收益/)).toBeTruthy()
  })

  it('损坏与不可用分别提示', () => {
    getSnapshot.mockReturnValue({ mode: 'corrupt', document: null, unsaved: false, conflict: false })
    const { unmount } = renderOpen()
    expect(screen.getByText(/计划数据损坏/)).toBeTruthy()
    unmount()

    getSnapshot.mockReturnValue({ mode: 'unavailable', document: null, unsaved: false, conflict: false })
    renderOpen()
    expect(screen.getByText(/存储不可用/)).toBeTruthy()
  })

  it('齐全行可带入 opening；缺项列不可选原因；不拿成本冒充市值', async () => {
    const user = userEvent.setup()
    setReady([
      row({
        id: 'ok',
        label: '苹果',
        instrument: { market: 'us', code: 'aapl' },
        mark: { value: { currency: 'CNY', amount: '1420.00' }, asOf: AS_OF, source: 'manual', verifiedAt: NOW },
        holding: usdHolding('200.00', '2'),
      }),
      row({
        id: 'cost-only',
        label: '只有成本',
        instrument: { market: 'us', code: 'MSFT' },
        mark: { value: null, asOf: AS_OF, source: 'manual', verifiedAt: null },
        holding: {
          currency: 'USD',
          amount: null,
          cost: '999.00',
          shares: '3',
          fx: { rate: '7.1', asOf: AS_OF, source: 'manual' },
        },
      }),
      row({
        id: 'cash',
        label: '美元现金（建仓余数）',
        holding: { currency: 'USD', amount: '100.00', cost: null, shares: null, fx: null },
      }),
      row({
        id: 'fx-mismatch',
        label: '汇率日错',
        instrument: { market: 'hk', code: '00700' },
        mark: { value: { currency: 'CNY', amount: '900.00' }, asOf: AS_OF, source: 'manual', verifiedAt: NOW },
        holding: {
          currency: 'HKD',
          amount: '1000.00',
          cost: '1000.00',
          shares: '10',
          fx: { rate: '0.9', asOf: '2026-12-01', source: 'manual' },
        },
      }),
    ])

    const { onPick } = renderOpen()
    expect(screen.getByLabelText('本机研究持仓')).toBeTruthy()
    expect(screen.getByText(/共 4 行研究持仓，其中 1 行可带入/)).toBeTruthy()
    expect(screen.getByText('缺原币市值（不使用成本）')).toBeTruthy()
    expect(screen.getByText('现金行，非证券持仓')).toBeTruthy()
    expect(screen.getByText('汇率日与市值日不一致')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: '带入期初' }))
    expect(onPick).toHaveBeenCalledTimes(1)
    const entry = (onPick as ReturnType<typeof vi.fn>).mock.calls[0][0] as Entry
    expect(entry.kind).toBe('opening')
    expect(entry.symbol).toBe('AAPL')
    expect(entry.currency).toBe('USD')
    expect(entry.amount).toBe('200.00')
    expect(entry.shares).toBe('2')
    expect(entry.rate).toBe('7.10000000')
    expect(entry.date).toBe(AS_OF)
    expect(entry.fee).toBe('0.00')
    expect(entry.tax).toBe('0.00')
    expect(entry.amount).not.toBe('1.00')
  })

  it('CNY 汇率固定为 1；账本已有同币同代码禁重复', () => {
    setReady([
      row({
        id: 'cny',
        label: '茅台',
        instrument: { market: 'cn', code: '600519' },
        mark: { value: { currency: 'CNY', amount: '150000.00' }, asOf: AS_OF, source: 'manual', verifiedAt: NOW },
        holding: {
          currency: 'CNY',
          amount: '150000.00',
          cost: '120000.00',
          shares: '10',
          fx: null,
        },
      }),
      row({
        id: 'dup',
        label: '已在账本',
        instrument: { market: 'us', code: 'AAPL' },
        mark: { value: { currency: 'CNY', amount: '700.00' }, asOf: AS_OF, source: 'manual', verifiedAt: NOW },
        holding: usdHolding('100.00', '1'),
      }),
    ])

    const ledger: Ledger = {
      ...emptyLedger(TODAY),
      entries: [{
        id: 'e1',
        date: '2026-12-01',
        kind: 'buy',
        currency: 'USD',
        amount: '50.00',
        rate: '7.1',
        fee: '0.00',
        tax: '0.00',
        symbol: 'AAPL',
        shares: '1',
      }],
    }
    renderOpen({ ledger })

    expect(screen.getByRole('button', { name: '带入期初' })).toBeTruthy()
    expect(screen.getByText('账本已有同币同代码持仓')).toBeTruthy()

    // CNY 行展示汇率 1
    expect(screen.getByText('汇率 1')).toBeTruthy()
  })

  it('带入 CNY opening 的 rate 为 1', async () => {
    const user = userEvent.setup()
    setReady([
      row({
        id: 'cny',
        label: '茅台',
        instrument: { market: 'cn', code: '600519' },
        mark: { value: { currency: 'CNY', amount: '150000.00' }, asOf: AS_OF, source: 'manual', verifiedAt: NOW },
        holding: {
          currency: 'CNY',
          amount: '150000.00',
          cost: null,
          shares: '10',
          fx: null,
        },
      }),
    ])
    const { onPick } = renderOpen()
    await user.click(screen.getByRole('button', { name: '带入期初' }))
    const entry = (onPick as ReturnType<typeof vi.fn>).mock.calls[0][0] as Entry
    expect(entry.rate).toBe('1')
    expect(entry.currency).toBe('CNY')
  })

  it('取消回调；源码无远程请求', async () => {
    const user = userEvent.setup()
    const { onCancel } = renderOpen()
    await user.click(screen.getByRole('button', { name: '取消' }))
    expect(onCancel).toHaveBeenCalledTimes(1)

    const here = dirname(fileURLToPath(import.meta.url))
    const src = readFileSync(join(here, 'PlanOpening.tsx'), 'utf8')
    expect(src).not.toMatch(/\bfetch\s*\(/)
    expect(src).not.toMatch(/\bXMLHttpRequest\b/)
    expect(src).not.toMatch(/style=\{\{/)
    expect(src).not.toMatch(/ownerResearchRows|ownerPortfolio/)
  })
})
