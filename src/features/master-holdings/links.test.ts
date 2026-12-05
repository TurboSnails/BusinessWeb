import { describe, expect, it } from 'vitest'
import { buildCompanyRefIndex, holdingLink } from './links'

const index = buildCompanyRefIndex([
  { c: 'NTRA', m: 'us' },
  { c: 'AAPL', m: 'ndx' },
  { c: 'AAPL', m: 'us' },
  { c: 'BRK.B', m: 'us' },
  { c: 'PDD', m: 'adr' },
])

describe('holdingLink', () => {
  it('公司库里有的去研究页，市场按 us 优先', () => {
    expect(holdingLink({ ticker: 'NTRA' }, index)).toMatchObject({ href: '/research-notes/us/NTRA', kind: 'research' })
    expect(holdingLink({ ticker: 'AAPL' }, index)?.href).toBe('/research-notes/us/AAPL')
    expect(holdingLink({ ticker: 'PDD' }, index)?.href).toBe('/research-notes/adr/PDD')
  })
  it('类别股任一代码命中即可，BRK-B 与 BRK.B 视为同一', () => {
    expect(holdingLink({ ticker: 'BRK-B' }, index)?.href).toBe('/research-notes/us/BRK.B')
    expect(holdingLink({ ticker: 'GOOG', tickers: ['GOOG', 'NTRA'] }, index)?.kind).toBe('research')
  })
  it('公司库没有的美股代码去个股分析', () => {
    expect(holdingLink({ ticker: 'STX' }, index)).toMatchObject({ href: '/invest/us-data?tab=stock&s=STX', kind: 'lookup' })
    expect(holdingLink({ ticker: 'STX' }, null)?.kind).toBe('lookup')
  })
  it('代码待核或认股权证不给链接', () => {
    expect(holdingLink({ ticker: null }, index)).toBeNull()
    expect(holdingLink({ ticker: 'SLND/WS' }, index)).toBeNull()
  })
})
