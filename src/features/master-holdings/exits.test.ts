import { describe, expect, it } from 'vitest'
import { classifyExits, hasSidePosition, isClosedOptionShell, isDisplayHolding, optionsNotRelisted, prevOptionNotional } from './exits'
import { edgarBrowseCik } from './MasterCards'
import type { HoldingRow, MasterEntry } from './types'

const holding = (key: string, extra: Partial<HoldingRow> = {}): HoldingRow => ({
  key,
  cusip: `${key}100`,
  issuer: key,
  ticker: key,
  exchCode: 'US',
  value: 0,
  weight: 0,
  shares: 0,
  options: [],
  action: 'hold',
  sharesChangePct: null,
  quartersHeld: 0,
  ...extra,
})

const master = (holdings: HoldingRow[], exits: MasterEntry['exits']): MasterEntry => ({
  slug: 'x',
  name: 'X',
  group: 'macro',
  filer: 'X',
  cik: '1',
  status: 'ok',
  period: '2026-09-30',
  filedAt: '2026-11-16',
  accession: null,
  edgarUrl: null,
  nextPeriod: null,
  nextDeadline: null,
  totalValue: 1,
  holdings,
  exits,
})

describe('classifyExits', () => {
  it('真正清仓与清股票仍留期权/可转债分开；空壳残留算清仓', () => {
    const gone = { key: 'GONE', issuer: 'Gone Inc', ticker: 'GONE', prevWeight: 0.05 }
    const ghost = { key: 'GHOST', issuer: 'Ghost Inc', ticker: 'GHOST', prevWeight: 0.02 }
    const side = { key: 'SIDE', issuer: 'Side Inc', ticker: 'SIDE', prevWeight: 0.03 }
    const { cleared, stockGoneSideLeft } = classifyExits(master(
      [
        holding('GHOST'),
        holding('SIDE', { options: [{ putCall: 'Put', value: 1e6 }] }),
        holding('KEEP', { shares: 100, value: 1e6, weight: 1 }),
      ],
      [gone, ghost, side],
    ))
    expect(cleared.map(e => e.key)).toEqual(['GONE', 'GHOST'])
    expect(stockGoneSideLeft.map(e => e.key)).toEqual(['SIDE'])
    expect(stockGoneSideLeft[0].residual.options).toHaveLength(1)
  })
})

describe('isDisplayHolding / hasSidePosition', () => {
  it('空壳不展示；期权或可转债要展示', () => {
    expect(isDisplayHolding(holding('A'))).toBe(false)
    expect(isDisplayHolding(holding('B', { options: [{ putCall: 'Call', value: 1 }] }))).toBe(true)
    expect(isDisplayHolding(holding('C', { other: [{ kind: 'PRN', cusip: '1', value: 1, principal: 1 }] }))).toBe(true)
    expect(isDisplayHolding(holding('D', { shares: 10, value: 100, weight: 0.1 }))).toBe(true)
    expect(hasSidePosition(holding('E', { options: [{ putCall: 'Put', value: 1 }] }))).toBe(true)
  })
})

describe('optionsNotRelisted / isClosedOptionShell', () => {
  it('上季有期权、本季无侧仓的空壳按名义值排序；已在 exits 的不算；保密时不推断', () => {
    const iwm = holding('IWM', { prevOptions: [{ putCall: 'Call', value: 99_149_000 }] })
    const spy = holding('SPY', { prevOptions: [{ putCall: 'Call', value: 67_209_000 }] })
    const meta = holding('META', { prevOptions: [{ putCall: 'Call', value: 28_165_000 }] })
    const stockExitShell = holding('EXIT', { prevOptions: [{ putCall: 'Put', value: 1e6 }] })
    const empty = holding('EMPTY')
    expect(isClosedOptionShell(iwm)).toBe(true)
    expect(isClosedOptionShell(empty)).toBe(false)
    expect(isDisplayHolding(iwm)).toBe(false)
    expect(prevOptionNotional(iwm)).toBe(99_149_000)

    const m = master(
      [holding('KEEP', { shares: 10, value: 1e6, weight: 1 }), iwm, spy, meta, stockExitShell, empty],
      [{ key: 'EXIT', issuer: 'Exit', ticker: 'EXIT', prevWeight: 0.01 }],
    )
    expect(optionsNotRelisted(m).map(r => r.key)).toEqual(['IWM', 'SPY', 'META'])
    expect(optionsNotRelisted({ ...m, confidentialOmitted: true })).toEqual([])
  })
})

describe('edgarBrowseCik', () => {
  it('优先用原件 URL 路径里的申报主体 CIK，避免旧实体字段误导', () => {
    expect(edgarBrowseCik({
      cik: '1336528',
      edgarUrl: 'https://www.sec.gov/Archives/edgar/data/2026053/000117266126005427/0001172661-26-005427-index.html',
    })).toBe('2026053')
    expect(edgarBrowseCik({
      cik: '949509',
      edgarUrl: 'https://www.sec.gov/Archives/edgar/data/1001085/000119312526467250/0001193125-26-467250-index.html',
    })).toBe('1001085')
    expect(edgarBrowseCik({ cik: '1536411', edgarUrl: null })).toBe('1536411')
  })
})
