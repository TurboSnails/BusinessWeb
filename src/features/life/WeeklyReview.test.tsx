import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WeeklyReview } from './WeeklyReview'
import { STORAGE_KEY } from './weeklyReviewStore'

afterEach(() => { cleanup(); localStorage.clear() })

const TODAY = '2026-12-21'

function fillAndSave() {
  fireEvent.change(screen.getByLabelText('本周交付了什么（或暂停原因）'), { target: { value: '  完成三个镜头  ' } })
  fireEvent.change(screen.getByLabelText('实际用时（小时）'), { target: { value: '8' } })
  fireEvent.change(screen.getByLabelText('收到什么反馈（没有就写没有）'), { target: { value: '没有' } })
  fireEvent.change(screen.getByLabelText('下周唯一动作'), { target: { value: '剪 30 秒' } })
  fireEvent.click(screen.getByRole('radio', { name: '继续' }))
  fireEvent.click(screen.getByRole('button', { name: '保存' }))
}

describe('WeeklyReview', () => {
  it('标题与本机说明', () => {
    render(<WeeklyReview today={TODAY} />)
    expect(screen.getByRole('heading', { name: '本周复盘' })).toBeTruthy()
    expect(screen.getByText(/只存在这台设备的浏览器里，不上传、不发给 AI/)).toBeTruthy()
    expect(screen.getByText(/本周从 2026-12-21/)).toBeTruthy()
  })

  it('保存后重新渲染能预填', () => {
    const first = render(<WeeklyReview today={TODAY} />)
    fillAndSave()
    expect(screen.getByText(/已保存 \d{2}:\d{2}/)).toBeTruthy()
    first.unmount()
    render(<WeeklyReview today={TODAY} />)
    expect((screen.getByLabelText('本周交付了什么（或暂停原因）') as HTMLTextAreaElement).value).toBe('完成三个镜头')
    expect((screen.getByLabelText('实际用时（小时）') as HTMLInputElement).value).toBe('8')
    expect((screen.getByLabelText('收到什么反馈（没有就写没有）') as HTMLTextAreaElement).value).toBe('没有')
    expect((screen.getByLabelText('下周唯一动作') as HTMLTextAreaElement).value).toBe('剪 30 秒')
    expect((screen.getByRole('radio', { name: '继续' }) as HTMLInputElement).checked).toBe(true)
  })

  it('上周有记录时显示提醒', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      version: 1,
      weeks: {
        '2026-12-14': {
          delivered: '上周交付',
          hours: 7,
          feedback: '没有',
          next: '把样片发出去',
          status: 'continue',
          savedAt: '2026-12-20T12:00:00.000Z',
        },
      },
    }))
    render(<WeeklyReview today={TODAY} />)
    expect(screen.getByText('上周说这周要做：把样片发出去')).toBeTruthy()
  })

  it('坏数据提示且保存不覆盖，清空需页面内确认', () => {
    localStorage.setItem(STORAGE_KEY, '{')
    render(<WeeklyReview today={TODAY} />)
    expect(screen.getByRole('alert').textContent).toMatch(/不会覆盖/)
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(localStorage.getItem(STORAGE_KEY)).toBe('{')
    fireEvent.click(screen.getByRole('button', { name: '清空重来' }))
    expect(localStorage.getItem(STORAGE_KEY)).toBe('{')
    fireEvent.click(screen.getByRole('button', { name: '确认清空' }))
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({ version: 1, weeks: {} })
  })

  it('坏数据时可以先复制原始数据，剪贴板不可用时给手动复制框', async () => {
    localStorage.setItem(STORAGE_KEY, '{"version":1,"weeks":{"bad"')
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render(<WeeklyReview today={TODAY} />)
    expect(screen.queryByRole('button', { name: '复制全部记录' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '复制原始数据' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('{"version":1,"weeks":{"bad"'))
    expect(await screen.findByText('已复制原始数据。')).toBeTruthy()
    writeText.mockRejectedValueOnce(new Error('denied'))
    fireEvent.click(screen.getByRole('button', { name: '复制原始数据' }))
    const box = await screen.findByLabelText(/请手动复制/) as HTMLTextAreaElement
    expect(box.value).toBe('{"version":1,"weeks":{"bad"')
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
  })
})
