import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildDailyAnalysis } from '../../../server/daily-analysis.mjs'
// @ts-expect-error Raw network fixture is intentionally shared with node:test.
import { fixtureFetch } from '../../../scripts/fixtures/market-sentiment.mjs'
import { snapshotSchema } from './data'
import { dailySnapshot } from './fixtures'

describe('optional sentiment preserves existing snapshot validation', () => {
  it('accepts old snapshots with no sentiment', () => {
    expect(snapshotSchema.safeParse(dailySnapshot()).success).toBe(true)
  })
  it('accepts a complete backend fixture without expanding the seven legacy sources', async () => {
    const snapshot = await buildDailyAnalysis({ fetchImpl: fixtureFetch(), now: new Date('2026-10-21T08:00:00Z'), history: [] })
    expect(snapshot.sentiment?.breadth.status).toBe('ready')
    expect(snapshot.sentiment?.sources.length).toBeGreaterThan(0)
    const parsed = snapshotSchema.parse(snapshot)
    // 「市场情绪」这块页面在用，读进来不能丢（2026-12-25 之前整份被丢掉，页面一直写「没拿到」）
    expect(parsed.sentiment).toEqual(snapshot.sentiment)
    // 情绪面是别的日子的、或者有一块对不上：不带，其它数据照常
    expect(snapshotSchema.parse({ ...snapshot, sentiment: { ...snapshot.sentiment, asOf: '2026-10-20' } }).sentiment).toBeUndefined()
    expect(snapshotSchema.parse({ ...snapshot, sentiment: { ...snapshot.sentiment, turnover: { status: 'ready' } } }).sentiment).toBeUndefined()
  })
  it('站内归档里有情绪面的交易日，读进来都还在', () => {
    const { snapshots } = JSON.parse(readFileSync('public/data/daily-analysis.json', 'utf8')) as { snapshots: { dataDate: string; sentiment?: unknown }[] }
    expect(snapshots.some(s => s.sentiment)).toBe(true)
    for (const s of snapshots) expect(!!snapshotSchema.parse(s).sentiment, s.dataDate).toBe(!!s.sentiment)
  })
})
