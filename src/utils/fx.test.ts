import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resetDataJsonCache } from './dataJson'
import { fxRate, fxTableSchema, loadFxTable } from './fx'

afterEach(() => resetDataJsonCache())

describe('fx.json 前端读取', () => {
  it('仓库里的 fx.json 符合前端结构并带外壳', () => {
    const raw = JSON.parse(readFileSync(new URL('../../public/data/fx.json', import.meta.url), 'utf8')) as Record<string, unknown>
    expect(fxTableSchema.safeParse(raw).success).toBe(true)
    expect(raw.schemaVersion).toBe(1)
    expect(raw.calendar).toBe('cn')
    for (const c of ['USD', 'HKD', 'EUR', 'JPY', 'GBP', 'RUB', 'TWD']) expect((raw.rates as Record<string, unknown>)[c]).toBeTruthy()
  })

  it('loadFxTable 拆外壳、算新鲜度；换算经人民币交叉', async () => {
    const body = {
      schemaVersion: 1, source: [{ id: 'cfets-ccpr', url: null, fetchedAt: null }], asOf: '2026-11-30', generatedAt: '2026-11-30T22:00:00Z',
      frequency: 'daily', expectedLagDays: 3, calendar: 'cn', units: {}, currency: 'CNY', status: 'complete',
      base: 'CNY', date: '2026-11-30',
      rates: { USD: { cny: 6.708, date: '2026-11-30', source: 'cfets-ccpr' }, HKD: { cny: 0.85656, date: '2026-11-30', source: 'cfets-ccpr' } },
      history: null,
    }
    const fetcher = vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch
    const { data, meta, freshness } = await loadFxTable({ fetcher, now: new Date('2026-12-01T12:00:00Z') })
    expect(meta?.asOf).toBe('2026-11-30')
    expect(freshness?.stale).toBe(false)
    expect(fxRate(data, 'USD', 'HKD')?.rate).toBeCloseTo(7.8313, 4)
    expect(fxRate(data, 'HKD', 'USD')?.sources).toEqual(['cfets-ccpr'])
    expect(fxRate(data, 'EUR', 'CNY')).toBeNull()
  })
})
