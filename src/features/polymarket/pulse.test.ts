import { describe, expect, it } from 'vitest'
import { binaryHint, probabilityHint, pulseLine } from './pulse'
import type { PolymarketSentiment, PolyEvent } from './model'

const baseEvent = (over: Partial<PolyEvent>): PolyEvent => ({
  slug: 'x',
  title: 'X',
  labelZh: '测试事件',
  group: 'macro',
  url: 'https://example.com',
  kind: 'binary',
  shape: 'binary',
  leadLabel: null,
  price: 0.12,
  change1d: 0,
  change1w: 0,
  change1m: 0,
  volume: 0,
  volume24hr: 0,
  liquidity: 0,
  endDate: null,
  markets: [],
  ...over,
})

describe('polymarket pulse', () => {
  it('没有 movers 时说明滤掉了薄盘', () => {
    const data = {
      fetchedAt: '2026-12-12T00:00:00.000Z',
      groups: [],
      movers: [],
      missing: [],
      counts: { events: 0, markets: 0, missing: 0 },
    } satisfies PolymarketSentiment
    expect(pulseLine(data)).toMatch(/没有既够活跃|少看一眼/)
  })

  it('有 movers 时点名并带成交', () => {
    const data = {
      fetchedAt: '2026-12-12T00:00:00.000Z',
      groups: [],
      movers: [{
        slug: 'ai',
        title: 'AI 泡沫何时破裂',
        label: '2026-12-31',
        url: 'https://example.com',
        group: 'equity',
        shape: 'deadline' as const,
        price: 0.5,
        change1d: -0.13,
        volume24hr: 64_000,
      }],
      missing: [],
      counts: { events: 1, markets: 1, missing: 0 },
    } satisfies PolymarketSentiment
    const line = pulseLine(data)
    expect(line).toContain('AI 泡沫何时破裂')
    expect(line).toContain('往下砸了')
    expect(line).toContain('50.0%')
    expect(line).toContain('$64K')
  })

  it('probabilityHint：极端价说基本定了', () => {
    expect(probabilityHint(0.95, false)).toContain('基本定了')
    expect(probabilityHint(0.05, true)).toContain('基本没戏')
    expect(probabilityHint(0.5, false)).toContain('没站队')
    expect(binaryHint(baseEvent({ price: 0.12 }))).toContain('不太会发生')
    expect(binaryHint(baseEvent({ kind: 'multi', shape: 'exclusive', price: 0.5 }))).toBeNull()
  })
})
