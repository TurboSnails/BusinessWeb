import React from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AssessmentForm } from './AssessmentForm'

afterEach(cleanup)
const TODAY = '2026-12-18'

function setup() {
  const onSave = vi.fn()
  const onCancel = vi.fn()
  render(<AssessmentForm today={TODAY} onSave={onSave} onCancel={onCancel} />)
  return { onSave, onCancel, user: userEvent.setup() }
}
const save = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: '保存评估' }))
const pasteText = (user: ReturnType<typeof userEvent.setup>, label: RegExp, text: string) =>
  user.click(screen.getByLabelText(label)).then(() => user.paste(text))

describe('AssessmentForm', () => {
  it('不预选任何结论，空提交显示错误且不保存', async () => {
    const { onSave, user } = setup()
    for (const r of screen.getAllByRole('radio')) expect((r as HTMLInputElement).checked).toBe(false)
    await save(user)
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getAllByRole('alert').length).toBe(3)
  })

  it('支持且按计划：trim 后保存，不带 followUp', async () => {
    const { onSave, user } = setup()
    await user.click(screen.getByLabelText('得到支持'))
    await user.click(screen.getByLabelText('按计划执行'))
    await pasteText(user, /依据/, '  订单持续增长  ')
    await save(user)
    expect(onSave).toHaveBeenCalledWith({ verdict: 'supported', execution: 'followed', mistakes: [], evidence: '订单持续增长', lesson: '' })
    expect('followUp' in onSave.mock.calls[0][0]).toBe(false)
  })

  it('偏离或有错误标签时经验必填', async () => {
    const { onSave, user } = setup()
    await user.click(screen.getByLabelText('得到支持'))
    await user.click(screen.getByLabelText('偏离计划'))
    await pasteText(user, /依据/, '依据')
    await save(user)
    expect(screen.getByText(/需要写下经验/)).toBeTruthy()
    await pasteText(user, /经验/, ' 下次先看现金流 ')
    await user.click(screen.getByLabelText('仓位过重'))
    await save(user)
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ mistakes: ['size'], lesson: '下次先看现金流' }))
  })

  it('证伪时经验必填；错误标签单独勾选也要求经验', async () => {
    const { onSave, user } = setup()
    await user.click(screen.getByLabelText('已证伪'))
    await user.click(screen.getByLabelText('暂无可核对的执行'))
    await pasteText(user, /依据/, '依据')
    await save(user)
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByText(/需要写下经验/)).toBeTruthy()
  })

  it('证据不足：必须有晚于今天的合法复查日期', async () => {
    const { onSave, user } = setup()
    await user.click(screen.getByLabelText('证据不足'))
    await user.click(screen.getByLabelText('暂无可核对的执行'))
    await pasteText(user, /依据/, '依据')
    await save(user)
    expect(screen.getByText('请填写复查日期')).toBeTruthy()
    const d = screen.getByLabelText(/复查日期/)
    await user.type(d, TODAY)
    await save(user)
    expect(screen.getByText(/须晚于/, { selector: 'p' })).toBeTruthy()
    expect(onSave).not.toHaveBeenCalled()
    await user.clear(d)
    await user.type(d, '2027-01-15')
    await save(user)
    expect(onSave).toHaveBeenCalledWith({ verdict: 'pending', execution: 'none', mistakes: [], evidence: '依据', lesson: '', followUp: '2027-01-15' })
  })

  it('切换离开证据不足后不再带 followUp', async () => {
    const { onSave, user } = setup()
    await user.click(screen.getByLabelText('证据不足'))
    await user.type(screen.getByLabelText(/复查日期/), '2027-01-15')
    await user.click(screen.getByLabelText('得到支持'))
    expect(screen.queryByLabelText(/复查日期/)).toBeNull()
    await user.click(screen.getByLabelText('按计划执行'))
    await pasteText(user, /依据/, '依据')
    await save(user)
    expect('followUp' in onSave.mock.calls[0][0]).toBe(false)
  })

  it('依据超长报错；取消回调触发', async () => {
    const { onSave, onCancel, user } = setup()
    await user.click(screen.getByLabelText('得到支持'))
    await user.click(screen.getByLabelText('按计划执行'))
    await pasteText(user, /依据/, 'a'.repeat(601))
    await save(user)
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByText(/依据最多 600 字/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '取消' }))
    expect(onCancel).toHaveBeenCalled()
  })
})
