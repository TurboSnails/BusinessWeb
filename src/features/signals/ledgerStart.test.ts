import { readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LEDGER_FIRST_YEAR, ledgerYearsAvailable } from './ledgerStart'

describe('信号台账起始年', () => {
  it('与 public/data 里最早的台账文件一致', () => {
    const years = readdirSync(resolve(__dirname, '../../../public/data'))
      .map(f => /^signal-ledger-(\d{4})\.json$/.exec(f)?.[1])
      .filter((y): y is string => !!y)
      .map(Number)
    expect(years.length).toBeGreaterThan(0)
    expect(Math.min(...years)).toBe(LEDGER_FIRST_YEAR)
  })

  it('过滤起始年之前的年份', () => {
    expect(ledgerYearsAvailable([LEDGER_FIRST_YEAR - 1, LEDGER_FIRST_YEAR])).toEqual([LEDGER_FIRST_YEAR])
    expect(ledgerYearsAvailable([LEDGER_FIRST_YEAR, LEDGER_FIRST_YEAR + 1])).toEqual([LEDGER_FIRST_YEAR, LEDGER_FIRST_YEAR + 1])
  })
})
