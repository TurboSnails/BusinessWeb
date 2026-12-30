import React from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WeeklyReview as Review } from './WeeklyReview'
import { STORAGE_KEY } from './weeklyReviewStore'

afterEach(() => { cleanup(); localStorage.clear() })

const TODAY = '2026-12-21'
const WeeklyReview = ({ today }: { today: string }) => <MemoryRouter><Review today={today} /></MemoryRouter>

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

  it('填表之前先对账：没和客户说过话、下一个期限；过了 14 天只是不建新卡', () => {
    const first = render(<WeeklyReview today="2026-12-30" />)
    expect(screen.getByTestId('wr-clock').textContent).toMatch(/只看这台设备的记录.*从 2026-12-28 开始算，还没有记录。到 2027-01-11/)
    expect(screen.getByText('下一个期限 2027-01-11')).toBeTruthy()
    expect(screen.getByRole('link', { name: '看四个期限' }).getAttribute('href')).toBe('/life/opportunities#opp-deadline')
    first.unmount()
    render(<WeeklyReview today="2027-01-12" />)
    expect(screen.getByTestId('wr-clock').textContent).toMatch(/已经 15 天没和客户说上话，就先不建新的机会卡.*查线索、推进手上的照常/)
  })

  it('记了人数要写哪天，按那天算；下周打开会带出「看到什么就停」', () => {
    const first = render(<WeeklyReview today="2026-12-30" />)
    const day = screen.getByLabelText('这周最近一次回话或付钱是哪天')
    const save = () => fireEvent.click(screen.getByRole('button', { name: '保存' }))
    fireEvent.change(screen.getByLabelText('和几个可能的客户说上话（回了话才算）'), { target: { value: '2' } })
    fireEvent.change(screen.getByLabelText('下周唯一动作'), { target: { value: '再问两个人' } })
    fireEvent.change(screen.getByLabelText('这件事，看到什么就停'), { target: { value: '没人说得出卡在哪' } })
    save()
    expect(screen.getByText('写了有人回话或付钱，就填上最近一次是哪天')).toBeTruthy()
    // 将来的、别的周的日期，浏览器自己拦下，存不进去
    for (const value of ['2026-12-31', '2026-12-27']) {
      fireEvent.change(day, { target: { value } })
      save()
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
    }
    fireEvent.change(day, { target: { value: '2026-12-28' } })
    save()
    expect(screen.getByTestId('wr-clock').textContent).toMatch(/上次是 2026-12-28，过了 2 天。到 2027-01-11/)
    first.unmount()
    render(<WeeklyReview today="2027-01-05" />)
    expect(screen.getByText(/上周说这周要做：再问两个人/).textContent).toContain('看到这个就停：没人说得出卡在哪')
  })

  it('漏记的能回前一周补，存进那一周，再回到这一周', () => {
    render(<WeeklyReview today="2027-01-05" />)
    const delivered = () => screen.getByLabelText('本周交付了什么（或暂停原因）') as HTMLTextAreaElement
    fireEvent.change(delivered(), { target: { value: '这周的' } })
    expect(screen.getByText('有修改，还没保存。')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '写前一周' }))
    expect(screen.getByText('有修改还没保存。先点「保存」，再换。')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    fireEvent.click(screen.getByRole('button', { name: '写前一周' }))
    expect(screen.getByText(/正在写 2026-12-28（周一）那一周/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('几个人付了钱'), { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText('这周最近一次回话或付钱是哪天'), { target: { value: '2027-01-02' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(screen.getByText('已存进 2026-12-28 那一周。下面是这一周。')).toBeTruthy()
    expect(delivered().value).toBe('这周的')
    expect(screen.getByTestId('wr-clock').textContent).toMatch(/上次是 2027-01-02，过了 3 天/)
    fireEvent.click(screen.getByRole('button', { name: '写前一周' }))
    fireEvent.click(screen.getByRole('button', { name: '回到这一周' }))
    expect(delivered().value).toBe('这周的')
  })

  it('手动复制框一改就收起；复制还没跑完就改了，也不把旧文字写回来', async () => {
    let fail = () => {}
    const writeText = vi.fn(() => new Promise<void>((_, reject) => { fail = () => reject(new Error('denied')) }))
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render(<WeeklyReview today={TODAY} />)
    fillAndSave()
    const copy = () => fireEvent.click(screen.getByRole('button', { name: '复制全部记录' }))
    const change = (value: string) => fireEvent.change(screen.getByLabelText('本周交付了什么（或暂停原因）'), { target: { value } })
    copy()
    fail()
    expect(await screen.findByLabelText(/请手动复制/)).toBeTruthy()
    change('改过')
    expect(screen.queryByLabelText(/请手动复制/)).toBeNull()
    expect(screen.queryByText(/请手动复制/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    copy()
    change('又改了')
    await act(async () => { fail() })
    expect(screen.queryByLabelText(/请手动复制/)).toBeNull()
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
  })

  it('改了没保存就复制，先拦下：不把删掉的旧话贴出去', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render(<WeeklyReview today={TODAY} />)
    const ask = () => fireEvent.click(screen.getByRole('button', { name: '复制这周，让 AI 起草决策单' }))
    ask()
    expect(await screen.findByText('这周还没写，先填好点「保存」。')).toBeTruthy()
    fillAndSave()
    fireEvent.change(screen.getByLabelText('本周交付了什么（或暂停原因）'), { target: { value: '' } })
    expect(screen.getByText('有修改，还没保存。')).toBeTruthy()
    ask()
    fireEvent.click(screen.getByRole('button', { name: '复制全部记录' }))
    expect(await screen.findByText('有修改还没保存。先点「保存」，再复制。')).toBeTruthy()
    expect(writeText).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    ask()
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    expect(writeText.mock.calls[0][0]).not.toContain('完成三个镜头')
    expect(writeText.mock.calls[0][0]).toContain('下周唯一动作：剪 30 秒')
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
  })

  it('两个标签页改同一周：后存的不盖掉先存的，由本人选留哪份', () => {
    render(<WeeklyReview today={TODAY} />)
    const delivered = () => screen.getByLabelText('本周交付了什么（或暂停原因）') as HTMLTextAreaElement
    const stored = () => JSON.parse(localStorage.getItem(STORAGE_KEY)!).weeks[TODAY].delivered
    const elsewhere = (text: string, savedAt: string) => localStorage.setItem(STORAGE_KEY, JSON.stringify({
      version: 1, weeks: { [TODAY]: { delivered: text, hours: null, feedback: '', next: '', status: null, savedAt } },
    }))
    const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
    fireEvent.change(delivered(), { target: { value: '这边写的' } })
    elsewhere('那边存的', '2026-12-21T01:00:00.000Z')
    click('保存')
    expect(screen.getByText('没有保存：这一周在别的标签页改过。')).toBeTruthy()
    expect(stored()).toBe('那边存的')
    expect(delivered().value).toBe('这边写的')
    // 看提示的时候那边又存了一次：不能直接盖，再问一遍
    elsewhere('那边第二次存的', '2026-12-21T01:30:00.000Z')
    click('用这里写的')
    expect(stored()).toBe('那边第二次存的')
    click('用这里写的')
    expect(stored()).toBe('这边写的')
    expect(screen.queryByRole('button', { name: '用那边存的' })).toBeNull()
    fireEvent.change(delivered(), { target: { value: '再写一次' } })
    elsewhere('那边又存了', '2026-12-21T02:00:00.000Z')
    click('保存')
    click('用那边存的')
    expect(delivered().value).toBe('那边又存了')
    expect(stored()).toBe('那边又存了')
  })

  describe('页面开着跨过周日', () => {
    const SUNDAY = '2026-12-27'
    const MONDAY = '2026-12-28'
    const delivered = () => screen.getByLabelText('本周交付了什么（或暂停原因）') as HTMLTextAreaElement
    const weeks = () => JSON.parse(localStorage.getItem(STORAGE_KEY)!).weeks
    const monday = { delivered: '周一已经写过', hours: 1, feedback: '', next: '', status: null, savedAt: '2026-12-28T01:00:00.000Z' }

    it('没有没保存的内容，直接换到新的一周', () => {
      const view = render(<WeeklyReview today={SUNDAY} />)
      fillAndSave()
      view.rerender(<WeeklyReview today={MONDAY} />)
      expect(delivered().value).toBe('')
      expect(screen.getByText(/本周从 2026-12-28/)).toBeTruthy()
      expect(screen.getByText(/上周说这周要做：剪 30 秒/)).toBeTruthy()
    })

    it('有没保存的草稿：提示出来，保存仍存进原来那周，不盖掉新的一周', () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, weeks: { [MONDAY]: monday } }))
      const view = render(<WeeklyReview today={SUNDAY} />)
      fireEvent.change(delivered(), { target: { value: '周日的草稿' } })
      view.rerender(<WeeklyReview today={MONDAY} />)
      expect(delivered().value).toBe('周日的草稿')
      expect(screen.getByText(/新的一周开始了。下面是 2026-12-21 那一周的/)).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: '保存' }))
      expect(weeks()['2026-12-21'].delivered).toBe('周日的草稿')
      expect(weeks()[MONDAY].delivered).toBe('周一已经写过')
      expect(delivered().value).toBe('周一已经写过')
      expect(screen.getByText('已存进 2026-12-21 那一周。下面是这一周。')).toBeTruthy()
    })

    it('草稿不要了，也能直接写新的一周', () => {
      const view = render(<WeeklyReview today={SUNDAY} />)
      fireEvent.change(delivered(), { target: { value: '周日的草稿' } })
      view.rerender(<WeeklyReview today={MONDAY} />)
      fireEvent.click(screen.getByRole('button', { name: '不要了，写这一周' }))
      expect(delivered().value).toBe('')
      expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
    })
  })
})
