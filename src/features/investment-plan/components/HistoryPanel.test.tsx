import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createEmptyPlan, type PlanDocument } from '../types'
import { HistoryPanel } from './HistoryPanel'

afterEach(() => { cleanup(); vi.useRealTimers() })

const now = '2027-01-10T12:00:00.000Z'

function setup(ok: boolean) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(now))
  let saved: PlanDocument | null = null
  const doc = createEmptyPlan(now, 'local-one')
  const onPatch = vi.fn(async (change: (latest: PlanDocument) => PlanDocument) => {
    if (!ok) return { ok: false, reason: 'quota' }
    saved = change(doc)
    return { ok: true, document: saved }
  })
  render(<HistoryPanel doc={doc} now={now} onPatch={onPatch} />)
  return { onPatch, saved: () => saved }
}

describe('年度复盘', () => {
  it('一月默认复盘上一年，记录的是所选年份', async () => {
    const { saved } = setup(true)
    expect((screen.getByLabelText('复盘哪一年') as HTMLSelectElement).value).toBe('2026')
    fireEvent.change(screen.getByLabelText('是否遵守了事先规则'), { target: { value: '基本遵守' } })
    fireEvent.click(screen.getByRole('button', { name: '保存 2026 年复盘' }))
    await waitFor(() => expect(saved()?.annualReviews[0]?.year).toBe(2026))
    expect(saved()?.annualReviews[0]?.followedRules).toBe('基本遵守')
    expect(await screen.findByText('已保存 2026 年复盘。')).toBeTruthy()
    expect((screen.getByLabelText('是否遵守了事先规则') as HTMLTextAreaElement).value).toBe('')
  })

  it('保存失败时保留草稿并提示', async () => {
    setup(false)
    fireEvent.change(screen.getByLabelText('下一年要核对什么'), { target: { value: '检查日照做' } })
    fireEvent.change(screen.getByLabelText('复盘哪一年'), { target: { value: '2027' } })
    fireEvent.click(screen.getByRole('button', { name: '保存 2027 年复盘' }))
    expect(await screen.findByText(/没有保存成功，草稿还在/)).toBeTruthy()
    expect((screen.getByLabelText('下一年要核对什么') as HTMLTextAreaElement).value).toBe('检查日照做')
  })
})
