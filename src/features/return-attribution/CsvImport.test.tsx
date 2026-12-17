// @vitest-environment jsdom
import React from 'react'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CsvImport } from './CsvImport'
import { CSV_HEADERS, buildTemplateCsv } from './csv'
import { emptyLedger, type Entry, type Ledger } from './types'

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

const TODAY = '2026-12-17'

function entry(over: Partial<Entry> & Pick<Entry, 'id' | 'kind'>): Entry {
  return {
    date: '2026-12-01',
    currency: 'CNY',
    amount: '1000.00',
    rate: '1',
    fee: '0.00',
    tax: '0.00',
    ...over,
  }
}

function renderImport(props: Partial<React.ComponentProps<typeof CsvImport>> = {}) {
  const onSave = props.onSave ?? vi.fn(() => null)
  const onCancel = props.onCancel ?? vi.fn()
  const ledger = props.ledger ?? emptyLedger(TODAY)
  const view = render(
    <CsvImport
      ledger={ledger}
      today={props.today ?? TODAY}
      onSave={onSave}
      onCancel={onCancel}
    />,
  )
  return { ...view, onSave, onCancel, ledger }
}

function makeFile(text: string, name = 'rows.csv'): File {
  return new File([text], name, { type: 'text/csv' })
}

describe('CsvImport', () => {
  it('展示重新估值提示，确认前禁用导入，模板含固定表头', () => {
    renderImport()
    expect(screen.getByText(/重新估值/)).toBeTruthy()
    expect(screen.getByText(/不识别券商/)).toBeTruthy()
    expect((screen.getByRole('button', { name: '确认导入' }) as HTMLButtonElement).disabled).toBe(true)
    expect(buildTemplateCsv()).toContain(CSV_HEADERS.join(','))
    expect(buildTemplateCsv().startsWith('\uFEFF')).toBe(true)
  })

  it('选择文件后预览，确认后追加并清空 marks/rates', async () => {
    const user = userEvent.setup()
    const ledger: Ledger = {
      version: 1,
      asOf: '2026-12-01',
      entries: [entry({ id: 'e1', kind: 'deposit', amount: '5000.00' })],
      marks: [{ currency: 'CNY', symbol: 'ZZ', shares: '1', amount: '1.00' }],
      rates: { USD: '7' },
    }
    const { onSave } = renderImport({ ledger })

    const text = `\uFEFF${CSV_HEADERS.join(',')}\n2026-12-05,入金,CNY,200.00,1,0.00,0.00,,,,,,测`
    const input = screen.getByLabelText('选择 CSV 文件') as HTMLInputElement
    await user.upload(input, makeFile(text))

    await waitFor(() => expect(screen.getByText(/预览（1 条）/)).toBeTruthy())
    expect(screen.getByText('测')).toBeTruthy()
    expect(screen.getByText('入金')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: '确认导入' }))

    expect(onSave).toHaveBeenCalledTimes(1)
    const next = (onSave as ReturnType<typeof vi.fn>).mock.calls[0]![0] as Ledger
    expect(next.entries).toHaveLength(2)
    expect(next.marks).toEqual([])
    expect(next.rates).toEqual({})
    expect(next.asOf).toBe('2026-12-05')
    expect(next.entries[1]).toMatchObject({ kind: 'deposit', amount: '200.00', note: '测' })
  })

  it('重复导入显示错误且不调用 onSave', async () => {
    const user = userEvent.setup()
    const ledger: Ledger = {
      version: 1,
      asOf: '2026-12-01',
      entries: [entry({ id: 'e1', kind: 'deposit', amount: '1000.00' })],
      marks: [],
      rates: {},
    }
    const { onSave } = renderImport({ ledger })
    const text = `${CSV_HEADERS.join(',')}\n2026-12-01,入金,CNY,1000.00,1,0.00,0.00,,,,,,`
    await user.upload(screen.getByLabelText('选择 CSV 文件'), makeFile(text))
    await waitFor(() => expect(screen.getByText(/预览（1 条）/)).toBeTruthy())
    await user.click(screen.getByRole('button', { name: '确认导入' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/禁止重复导入/)
    expect(onSave).not.toHaveBeenCalled()
  })

  it('取消回调', async () => {
    const user = userEvent.setup()
    const { onCancel } = renderImport()
    await user.click(screen.getByRole('button', { name: '取消' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('非法表头在选文件阶段报错', async () => {
    const user = userEvent.setup()
    renderImport()
    await user.upload(
      screen.getByLabelText('选择 CSV 文件'),
      makeFile('日期,金额\n2026-01-01,1\n'),
    )
    expect((await screen.findByRole('alert')).textContent).toMatch(/表头/)
    expect(screen.queryByText(/预览/)).toBeNull()
  })

  it('下载模板按钮触发本地 Blob 下载', async () => {
    const user = userEvent.setup()
    const createObjectURL = vi.fn(() => 'blob:mock')
    const revokeObjectURL = vi.fn()
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL })
    const click = vi.fn()
    const realCreate = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation((tag: string, options?: string | ElementCreationOptions) => {
      const el = realCreate(tag, options as ElementCreationOptions)
      if (tag === 'a') Object.defineProperty(el, 'click', { value: click })
      return el
    })

    renderImport()
    await user.click(screen.getByRole('button', { name: '下载 CSV 模板' }))
    expect(createObjectURL).toHaveBeenCalled()
    expect(createObjectURL).toHaveBeenCalledWith(expect.objectContaining({ type: expect.stringContaining('text/csv') }))
    expect(click).toHaveBeenCalled()
  })
})
