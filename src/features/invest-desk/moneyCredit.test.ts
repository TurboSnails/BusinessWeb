import { expect, it } from 'vitest'
import { buildMoneyCredit, difference, gapState, moneySchema } from './moneyCredit'

const months = Array.from({length:24}, (_,i)=>[
  new Date(Date.UTC(2025,i,1)).toISOString().slice(0,7), i < 12 ? 10 : 20, i < 12 ? 100 : 105, i < 12 ? 200 : 190,
])
function fixture(rows = months) {
  return {
    'cn-money-credit':{ years:{2025:{months:rows.slice(0,12)},2026:{months:rows.slice(12)}},gdp:{2025:12000} },
    'cn-market-data': {series:{
      cnM1Yoy:{history:[['2026-09-30',2],['2026-11-30',4],['2026-12-31',3],['2027-01-31',99]]},
      cnM2Yoy:{history:[['2026-09-30',7],['2026-11-30',7],['2026-12-31',7]]},
      cnPpi:{history:[['2026-12-31',-1.2]]},
    }},
  }
}
it('社融使用两个完整的 12 个月，贷款按上年同月，剪刀差不使用未来数据',()=>{
  const data = moneySchema.parse(buildMoneyCredit(fixture(),'2027-01-20'))
  expect(data.months.at(-1)).toMatchObject({month:'2026-12',gap:-4,impulse:1,firm:5,home:-5,ppi:-1.2})
  expect(difference(data.months,'gap',3)).toBe(1)
  expect(difference(data.months,'gap',6)).toBeUndefined()
  expect(gapState(data.months).tone).toBe('unknown')
})
it('社融缺月时不补零、不影响其他读数',()=>{
  const data = buildMoneyCredit(fixture(months.slice(1)), '2027-01-20')!
  expect(data.months.at(-1)?.impulse).toBeUndefined()
  expect(data.months.at(-1)?.gap).toBe(-4)
})
it('剪刀差用连续两个单月变化区分扩大、收窄和反复',()=>{
  const state = (...gaps:number[])=>gapState(gaps.map(gap=>({gap,month:'2026-11'})))
  expect(state(-1,-2,-3).tone).toBe('risk')
  expect(state(-3,-2,-1).label).toBe('负差连续收窄')
  expect(state(-4,-2.7,-2.9).label).toBe('负差再度扩大')
  expect(state(1,2,3).tone).toBe('support')
  expect(state(3,2,1).tone).toBe('watch')
})
