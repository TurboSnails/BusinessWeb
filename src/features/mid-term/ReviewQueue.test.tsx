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
/** 复核快照按次返回（最后一份一直用），公司库的新结论单独给 */
const serve = (refs: Record<string, unknown>, ...docs: unknown[]) => vi.mocked(loadDataJson).mockImplementation(async file =>
  file === 'company-refs.json' ? { items: refs } : docs.length > 1 ? docs.shift() : docs[0])
function openDesk(view = 'review') {
  render(<MemoryRouter initialEntries={[`/invest?section=midterm&view=${view}`]}><TopicDesk /></MemoryRouter>)
}

afterEach(() => {
  cleanup()
  localStorage.removeItem('theme-monitor:reviewed:' + REVIEW_DAY)
  vi.resetAllMocks()
})

it('标记按事件保存，有新触发时会单独提示，可恢复旧提醒', async () => {
  serve({}, snapshot)
  openDesk()
  fireEvent.click(await screen.findByText('标记已处理'))
  expect(screen.queryByRole('article')).toBeNull()
  cleanup()
  serve({}, { ...snapshot, alerts: [alert, { ...alert, id: 'second' }] })
  openDesk()
  expect(await screen.findByText('待复核 1')).toBeTruthy()
  fireEvent.click(screen.getByText('已处理 1'))
  fireEvent.click(screen.getByText('恢复待复核'))
  fireEvent.click(screen.getByText('待复核 2'))
  expect(screen.getAllByRole('article')).toHaveLength(2)
})

it('快照版本不一致时提示重试，不显示零风险，恢复后可跳转至对应公司', async () => {
  serve({}, { ...snapshot, baseline: '2000-01-01' }, snapshot)
  openDesk()
  fireEvent.click(await screen.findByText('重试'))
  expect((await screen.findByRole('link')).getAttribute('href')).toBe('/invest/mid-term/ai#mt-company-INTC')
})

it('公司库后来重算过的，以新结论为准：不再算「价格达线」，写明多少才算便宜', async () => {
  const q = (price: number) => ({ price, priceDate: '2026-12-23', currency: 'USD' })
  serve({
    'us:MSFT': { n: '微软', r: '条件关注', w: { d: '2026-12-22', g: 424 }, q: q(460.21) },
    'us:LRCX': { n: '泛林', r: '观察', w: { d: '2026-12-24', g: 131.67 }, q: q(181.28) },
    'adr:TSM': { n: '台积电', r: '观察', w: { d: '2026-12-22', g: 309.53 }, q: q(349.85) },
  }, snapshot)
  openDesk('companies')
  expect(await screen.findByRole('button', { name: '价格达线 1' })).toBeTruthy()
  expect(screen.getByText('12 月 22 日新结论：先不买，约 424 美元才算便宜')).toBeTruthy()
})
