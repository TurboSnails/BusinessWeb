import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { resetCombinedStrategyCache } from '../features/combined-strategy/load'
import { resetCompositeCache } from '../features/macro-posture/composite/load'
import { resetDataJsonCache } from '../utils/dataJson'
import DailyDecision from './DailyDecision'
import InvestHub from './InvestHub'

afterEach(() => {
  cleanup()
  resetDataJsonCache()
  resetCombinedStrategyCache()
  resetCompositeCache()
  vi.unstubAllGlobals()
})

// macro-posture-recent.json 是构建时从日线切出的近段；这里用整份日线代替，结构相同
const rules = ['combined-strategy.json', 'macro-posture-recent.json', 'macro-posture.json']
it.each(['/invest/daily', '/invest'])('%s 优先请求正式读数，慢响应不会抢先给出结论', async path => {
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} unobserve() {} })
  const requests = new Map<string, RequestPriority | undefined>()
  let release!: () => void
  const slow = new Promise<void>(done => { release = done })
  vi.stubGlobal('fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
    const file = String(url).split('/data/')[1]?.split('?')[0]
    if (!file) return new Response(null, { status: 404 })
    requests.set(file, init?.priority)
    if (file === 'macro-posture-recent.json') await slow
    try {
      return new Response(readFileSync(resolve(__dirname, '../../public/data', file === 'macro-posture-recent.json' ? 'macro-posture-daily.json' : file), 'utf8'))
    } catch {
      return new Response(null, { status: 404 })
    }
  })
  const daily = path === '/invest/daily'
  const { container } = render(<MemoryRouter initialEntries={[path]}>{daily ? <DailyDecision /> : <InvestHub />}</MemoryRouter>)
  const hero = container.querySelector('[aria-label="今天最重要的事"]')!
  await waitFor(() => expect([...requests.keys()].sort()).toEqual(rules))
  expect(requests.get(rules[0])).toBe('high')
  expect(hero.getAttribute('data-state')).toBe('checking')
  await act(async () => { release() })
  await waitFor(() => expect(hero.getAttribute('data-state')).not.toBe('checking'))
  if (daily) {
    expect(requests.has('us-market-data.json')).toBe(false)
    expect(requests.has('tech-etf-compare.json')).toBe(false)
    fireEvent(window, new Event('beforeprint'))
    await waitFor(() => expect(requests.get('us-market-data.json')).toBe('low'))
    expect(requests.get('tech-etf-compare.json')).toBe('low')
  }
})
