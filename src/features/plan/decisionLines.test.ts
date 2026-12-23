import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { COOLING_DAYS } from '../candidates/cooling'
import { TIER_TARGET_PCT } from '../investment-plan/ownerKelly'
import { GATES } from '../playbook/gates'
import * as L from './decisionLines'
import { COOLING_MS } from './preTrade'

describe('全站共用的判断线', () => {
  it('凯利第一档、冷静期和买入门槛与这里的数一致', () => {
    expect(TIER_TARGET_PCT[1]).toBe(L.ACCOUNT_CAP_PCT)
    expect(COOLING_DAYS).toBe(L.COOLING_DAYS)
    expect(COOLING_MS).toBe(L.COOLING_DAYS * 86_400_000)
    expect(GATES.find(g => g.id === 'cool')!.q).toContain(`满 ${L.COOLING_DAYS} 天`)
    expect(GATES.find(g => g.id === 'channel')!.q).toContain(`不超过 ${L.PREMIUM_LINE_PCT}%`)
  })

  it('旧条文只能以「已停用」或书中案例的身份出现', () => {
    const old = /4%[~—–到]\s?5%|−15% 全部止损|成本 −10%|无条件清仓|溢价 ?>1\.5%|48 小时|满 1 个月/
    for (const file of ['src/data/notionNotes.ts', 'src/data/investmentMethod.ts', 'src/features/plan/preTrade.ts', 'src/features/plan/screening.ts', 'src/features/investment-plan/plan2026Data.ts', 'src/features/invest-start/content.ts']) {
      const bad = readFileSync(file, 'utf8').split('\n').filter(line => old.test(line) && !/停用|书中/.test(line))
      expect(bad, file).toEqual([])
    }
  })
})
