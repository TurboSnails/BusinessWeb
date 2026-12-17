import { describe, expect, it } from 'vitest'
import { BROAD_ETFS, BROAD_ETF_REDUCTIONS } from './broadEtf'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { extractEtfJudgment, latestEtfNote } from '../utils/etfJudgment'

const METRIC_KEYS = [
  'name',
  'indexName',
  'managementFeePct',
  'custodyFeePct',
  'annualFeePct',
  'aumYi',
  'aumAsOf',
  'turnoverYi',
  'quoteAsOf',
  'sourceUrl',
  'quoteUrl',
  'quoteTimestamp',
] as const

describe('宽基 ETF 首选', () => {
  it('10只宽基均有独立报告，列表能提取各自综合判断', () => {
    for (const item of BROAD_ETFS) {
      const note = latestEtfNote(item.code)
      expect(note, item.code).toBeDefined()
      const text = readFileSync(resolve('public/notes', `${note!.slug}.md`), 'utf8')
      expect(extractEtfJudgment(text, note!.date), item.code).toMatch(/^2026-10-13 收盘｜/)
    }
  })
  it('10类各一只，含指定加入的A50和纳指ETF，比较产品跟踪同一指数', () => {
    expect(BROAD_ETFS).toHaveLength(10)
    expect(new Set(BROAD_ETFS.map(item => item.family)).size).toBe(10)
    expect(new Set(BROAD_ETFS.map(item => item.code)).size).toBe(10)
    expect(BROAD_ETFS.map(item => item.code)).toEqual(expect.arrayContaining(['159593', '159941']))
    expect(BROAD_ETF_REDUCTIONS).toHaveLength(13)
    expect(BROAD_ETF_REDUCTIONS.every(removed => !BROAD_ETFS.some(item => item.family === removed.family))).toBe(true)
    for (const item of BROAD_ETFS) {
      expect(item.selectedAsOf).toBe('2026-10-13')
      expect(item.candidates.some(candidate => candidate.code === item.code)).toBe(true)
      for (const candidate of item.candidates) {
        expect(candidate.indexName, candidate.code).toBe(item.indexName)
        expect(candidate.annualFeePct).toBeCloseTo(candidate.managementFeePct + candidate.custodyFeePct)
        expect(candidate.aumAsOf).toBe('2026-09-30')
        expect(candidate.quoteAsOf).toBe('2026-12-17')
        expect(candidate.aumYi).toBeGreaterThan(0)
        expect(candidate.turnoverYi).toBeGreaterThan(0)
      }
    }
  })

  it('顶层指标与同代码候选一致，且规模/行情时点在全部明细内统一', () => {
    const aumAsOf = new Set<string>()
    const quoteAsOf = new Set<string>()
    for (const item of BROAD_ETFS) {
      const selected = item.candidates.find(candidate => candidate.code === item.code)
      expect(selected, item.code).toBeDefined()
      for (const key of METRIC_KEYS) {
        expect(item[key], `${item.code}.${key}`).toEqual(selected![key])
      }
      aumAsOf.add(item.aumAsOf)
      quoteAsOf.add(item.quoteAsOf)
      for (const candidate of item.candidates) {
        aumAsOf.add(candidate.aumAsOf)
        quoteAsOf.add(candidate.quoteAsOf)
        expect(candidate.quoteTimestamp, candidate.code).toMatch(/^20261217(1[5-9]|2[0-3])\d{4}$/)
        expect(Number(candidate.quoteTimestamp.slice(8, 14)), candidate.code).toBeGreaterThanOrEqual(150000)
      }
    }
    expect([...aumAsOf]).toEqual(['2026-09-30'])
    expect([...quoteAsOf]).toEqual(['2026-12-17'])
  })
})
