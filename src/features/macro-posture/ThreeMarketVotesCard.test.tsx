import React from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { datasetPayload } from '../../utils/datasetEnvelope'
import { resetDataJsonCache } from '../../utils/dataJson'
import ThreeMarketVotesSection, { THREE_MARKET_VERIFIED_PATH, ThreeMarketVotesCard } from './ThreeMarketVotesCard'
import { threeMarketVotesFixture } from './threeMarketVotes.fixture'
import { parseThreeMarketVotes } from './threeMarketVotes'
import type { ThreeMarketVotesState } from './threeMarketVotesLoad'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  resetDataJsonCache()
})

const ready = (): ThreeMarketVotesState => ({
  status: 'ready',
  data: parseThreeMarketVotes(datasetPayload(threeMarketVotesFixture())),
})

function renderCard(market: 'cn' | 'hk', state: ThreeMarketVotesState, onRetry?: () => void) {
  return render(
    <MemoryRouter>
      <ThreeMarketVotesCard market={market} state={state} onRetry={onRetry} />
    </MemoryRouter>,
  )
}

describe('ThreeMarketVotesCard', () => {
  it('A股：四张票、建议 75%、月份、性质标签与链接', () => {
    renderCard('cn', ready())
    const card = screen.getByTestId('mp-three-market-votes')
    expect(within(card).getByRole('heading', { name: '三地分仓位读数（研究规则 L-117）' })).toBeTruthy()
    expect(screen.getByTestId('mp-votes-share').textContent).toBe('75%')
    expect(card.textContent).toContain('2026 年 12 月 · 本月预估，月末收盘后才冻结')
    expect(card.textContent).toContain('有利 3 / 4 张')
    for (const tag of ['研究规则「历史未证伪」', '不进综合策略', '余量很薄（好处主要来自 2008）', '不是买卖指令']) {
      expect(within(card).getByText(tag)).toBeTruthy()
    }
    expect(within(screen.getByTestId('mp-vote-trend')).getByText('不利')).toBeTruthy()
    expect(within(screen.getByTestId('mp-vote-valuation')).getByText('有利')).toBeTruthy()
    expect(screen.getByTestId('mp-vote-valuation').textContent).toContain('近 10 年分位 66%（≥ 80% 才算偏贵）')
    expect(card.textContent).toContain('「历史未证伪」：')
    expect(card.textContent).toContain('2026-12 起每月末冻结一次')
    expect(card.textContent).toContain('2030-01 第一次判定')
    expect(within(card).getByRole('link', { name: '通过检验 · 三地分仓位' }).getAttribute('href')).toBe(THREE_MARKET_VERIFIED_PATH)
  })

  it('港股：趋势缺数据 → 暂缺 1 张票，算不出', () => {
    renderCard('hk', ready())
    expect(screen.getByTestId('mp-votes-share').textContent).toBe('暂缺 1 张票，算不出')
    expect(within(screen.getByTestId('mp-vote-trend')).getByText('缺数据')).toBeTruthy()
    expect(screen.getByTestId('mp-three-market-votes').textContent).toContain('有 1 张票还没有数据')
  })

  it('加载中、缺文件、出错都只占一小块，出错可重试', () => {
    const { unmount } = renderCard('cn', { status: 'loading' })
    expect(screen.getByRole('status').textContent).toContain('加载中')
    unmount()

    const missing = renderCard('cn', { status: 'missing' })
    expect(screen.getByRole('status').textContent).toContain('还没生成')
    missing.unmount()

    const retry = vi.fn()
    renderCard('cn', { status: 'error' }, retry)
    expect(screen.getByRole('status').textContent).toContain('下面的宏观指标不受影响')
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('自带取数：读 three-market-votes.json 后显示读数；404 显示还没生成', async () => {
    const fetcher = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify(threeMarketVotesFixture()), { status: 200 }))
    vi.stubGlobal('fetch', fetcher)
    const { unmount } = render(<MemoryRouter><ThreeMarketVotesSection market="cn" /></MemoryRouter>)
    expect((await screen.findByTestId('mp-votes-share')).textContent).toBe('75%')
    expect(String(fetcher.mock.calls[0][0])).toContain('data/three-market-votes.json')
    unmount()

    resetDataJsonCache()
    vi.stubGlobal('fetch', vi.fn(async () => new Response('not found', { status: 404 })))
    render(<MemoryRouter><ThreeMarketVotesSection market="hk" /></MemoryRouter>)
    expect((await screen.findByText(/还没生成/)).textContent).toContain('三地分仓位读数还没生成')
  })
})
