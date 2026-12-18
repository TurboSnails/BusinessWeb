import { cleanup, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fixture from './__fixtures__/week.sample.json'
import { rankThemeEvents } from './filters'
import { parseFinanceNews } from './parse'
import ThemeNews from './ThemeNews'
import { loadDataset } from '../../utils/dataJson'

vi.mock('../../utils/dataJson', async original => ({
  ...await original<typeof import('../../utils/dataJson')>(),
  loadDataset: vi.fn(),
}))

const load = vi.mocked(loadDataset)

beforeEach(() => {
  load.mockResolvedValue({ data: fixture, meta: null, freshness: null })
})

afterEach(() => {
  cleanup()
  load.mockReset()
})

describe('题材页本周相关新闻', () => {
  it('只取该题材命中的事件，本周要闻排在前面并按要闻顺序', () => {
    const view = parseFinanceNews(fixture)
    const ranked = rankThemeEvents(view, 'ai')
    expect(ranked.slice(0, 2).map(event => event.id)).toEqual(['wscn:article:1006', 'wscn:article:1001'])
    for (const event of ranked) {
      expect(event.itemIds.some(id => view.relevanceById.get(id)?.themes.includes('ai'))).toBe(true)
    }
    expect(rankThemeEvents(view, 'ai').map(event => event.id)).not.toContain('wscn:article:1004')
  })

  it('大盘综述、花边、只在摘录里提到题材词的不进题材页', () => {
    const view = parseFinanceNews(fixture)
    const base = view.items[0]
    const wrap = { ...base, id: 'wrap', eventId: 'wrap', category: 'market' as const, title: 'A股收盘：创业板指涨1.29%，机器人概念股持续走强', excerpt: null }
    const excerptOnly = { ...base, id: 'ex', eventId: 'ex', category: 'company' as const, title: '某公司公布季度业绩', excerpt: '公司称人形机器人业务收入增长' }
    const real = { ...base, id: 'real', eventId: 'real', category: 'industry' as const, title: '人形机器人产业标准体系建设指南发布', excerpt: null }
    const soft = { ...base, id: 'soft', eventId: 'soft', category: 'industry' as const, title: '周末刷屏！人形机器人跳舞视频走红', excerpt: null, soft: true }
    const items = [wrap, excerptOnly, real, soft]
    const events = items.map(item => ({ id: item.id, itemIds: [item.id], category: item.category, markets: [], latestAt: item.publishedAt, day: item.day }))
    const custom = parseFinanceNews({ ...fixture, items, events, headlines: [], hot: { day: [], week: [] }, counts: { items: 4, events: 4 } })
    expect(rankThemeEvents(custom, 'robotics').map(event => event.id)).toEqual(['real'])
  })

  it('列最多 5 个事件、外链带 noreferrer，并链接到已筛题材的财经热点', async () => {
    render(<MemoryRouter><ThemeNews theme="ai" /></MemoryRouter>)
    const list = await screen.findByRole('list')
    const links = within(list).getAllByRole('link')
    expect(links.length).toBeGreaterThan(0)
    expect(links.length).toBeLessThanOrEqual(5)
    expect(links[0].textContent).toBe('英伟达发布新一代数据中心 GPU')
    for (const link of links) expect(link.getAttribute('rel')).toBe('noreferrer')
    expect(screen.getByRole('link', { name: /在财经热点里看更多/ }).getAttribute('href')).toBe('/invest/news?theme=ai')
  })

  it('传闻类事件标「待核实」', async () => {
    const items = fixture.items.map(item => item.id === 'wscn:article:1006' ? { ...item, unverified: true } : item)
    load.mockResolvedValue({ data: { ...fixture, items }, meta: null, freshness: null })
    render(<MemoryRouter><ThemeNews theme="ai" /></MemoryRouter>)
    const first = (await screen.findAllByRole('listitem'))[0]
    expect(within(first).getByText('待核实')).toBeTruthy()
  })

  it('没有命中时说明可能遗漏，读取失败时给重试而不是挡住题材页', async () => {
    const empty = { ...fixture, items: [], events: [], headlines: [], counts: { items: 0, events: 0 }, hot: { day: [], week: [] } }
    load.mockResolvedValue({ data: empty, meta: null, freshness: null })
    render(<MemoryRouter><ThemeNews theme="oncology" /></MemoryRouter>)
    expect(await screen.findByText(/没有匹配到和这个题材相关的新闻/)).toBeTruthy()
    cleanup()
    load.mockRejectedValue(new Error('offline'))
    render(<MemoryRouter><ThemeNews theme="oncology" /></MemoryRouter>)
    expect(await screen.findByRole('button', { name: '重试' })).toBeTruthy()
  })
})
