import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { loadDataJson } from '../../utils/dataJson'
import TopicDesk from './TopicDesk'
import { REVIEW_DAY } from './review'

vi.mock('../../utils/dataJson', async importOriginal => ({
  ...await importOriginal<typeof import('../../utils/dataJson')>(),
  loadDataJson: vi.fn(),
}))
const alert = {
  id: 'first', topic: 'ai', kind: 'risk', day: REVIEW_DAY, code: 'INTC',
  title: '测试提醒', detail: '等待证据', source: '',
}
const snapshot = {
  baseline: REVIEW_DAY, day: REVIEW_DAY, missing: [], models: 1, alerts: [alert], quotes: {},
  sources: { earnings: REVIEW_DAY, disclosures: REVIEW_DAY, news: REVIEW_DAY, actions: REVIEW_DAY },
}
function openDesk() {
  render(<MemoryRouter initialEntries={['/invest?section=midterm&view=review']}><TopicDesk /></MemoryRouter>)
}

afterEach(() => {
  cleanup()
  localStorage.removeItem('theme-monitor:reviewed:' + REVIEW_DAY)
  vi.resetAllMocks()
})

it('标记按事件保存，有新触发时会单独提示，可恢复旧提醒', async () => {
  vi.mocked(loadDataJson).mockResolvedValueOnce(snapshot)
  openDesk()
  fireEvent.click(await screen.findByText('标记已处理'))
  expect(screen.queryByRole('article')).toBeNull()
  cleanup()
  vi.mocked(loadDataJson).mockResolvedValueOnce({ ...snapshot, alerts: [alert, { ...alert, id: 'second' }] })
  openDesk()
  expect(await screen.findByText('待复核 1')).toBeTruthy()
  fireEvent.click(screen.getByText('已处理 1'))
  fireEvent.click(screen.getByText('恢复待复核'))
  fireEvent.click(screen.getByText('待复核 2'))
  expect(screen.getAllByRole('article')).toHaveLength(2)
})

it('快照版本不一致时提示重试，不显示零风险，恢复后可跳转至对应公司', async () => {
  vi.mocked(loadDataJson).mockResolvedValueOnce({ ...snapshot, baseline: '2000-01-01' }).mockResolvedValueOnce(snapshot)
  openDesk()
  fireEvent.click(await screen.findByText('重试'))
  expect((await screen.findByRole('link')).getAttribute('href')).toBe('/invest/mid-term/ai#mt-company-INTC')
})
