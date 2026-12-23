import { expect, it } from 'vitest'
import { THEME_STOP_PCT } from '../plan/decisionLines'
import { comoveOver, comoveTotals } from './comove'
import { OWNER_LINES } from './ownerPortfolio'

it('分组用的题材名在作者持仓里都存在', () => {
  for (const theme of ['AI趋势·芯片', 'AI趋势·云']) expect(OWNER_LINES.some(l => l.theme === theme)).toBe(true)
})

it('芯片和云合并计算，别的题材不算进去；只有一边时不列', () => {
  const parts = [{ theme: 'AI趋势·芯片', share: 36 }, { theme: 'AI趋势·云', share: 6.9 }, { theme: '白银', share: 30 }]
  expect(comoveTotals(parts)).toEqual([{ label: 'AI 芯片和 AI 云', total: 42.9, limit: THEME_STOP_PCT }])
  expect(comoveTotals([parts[0], parts[2]])).toEqual([])
})

it('按仓位汇总：超过线才返回，正好等于不算超过', () => {
  const seats = (chip: number) => [
    { label: '半导体制造', codes: ['TSM'], actual: chip },
    { label: 'AI 云', codes: ['GOOG', 'MSFT'], actual: 7 },
    { label: '白银', codes: ['SLV'], actual: 50 },
    { label: '待选', codes: [], actual: 0 },
  ]
  expect(comoveOver(seats(THEME_STOP_PCT - 7))).toBeNull()
  expect(comoveOver(seats(THEME_STOP_PCT - 6))).toEqual({ label: 'AI 芯片和 AI 云', total: THEME_STOP_PCT + 1, limit: THEME_STOP_PCT })
})
