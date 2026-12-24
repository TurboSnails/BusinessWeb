import { describe, expect, it } from 'vitest'
import { ownStage, researchStage } from './maturity'
import { PAUSED_SCENARIO_CHANGE, parseScenarioPriceText as sp } from '../../data/scenarioPrice'

describe('研究成熟度', () => {
  it('核读过原件的为「数字核对过」；有数字情景价的手工页为「初步估算」；其余为「只粗筛过」', () => {
    expect(researchStage({ reviewed: true })).toBe('verified')
    expect(researchStage({ researchReport: 'research/x.md', scenarios: [{ name: '基准', price: sp('[MISSING]'), assumption: '', change: '', trigger: '' }] })).toBe('verified')
    expect(researchStage({ scenarios: [{ name: '基准', price: sp('$120'), assumption: '', change: '', trigger: '' }] })).toBe('draft')
    expect(researchStage({ auto: true, scenarios: [{ name: '基准', price: sp('$120'), assumption: '', change: '', trigger: '' }] })).toBe('screen')
    expect(researchStage({ scenarios: [{ name: '基准', price: sp('[MISSING]（未认证）'), assumption: '', change: '', trigger: '' }] })).toBe('screen')
    expect(researchStage({})).toBe('screen')
  })
  it('暂停情景的价不算可用情景价；正常情景与区间照旧', () => {
    const sc = (price: string, change: string) => ({ name: '基准', price: sp(price), assumption: '', change, trigger: '' })
    expect(researchStage({ scenarios: [sc('$120', PAUSED_SCENARIO_CHANGE)] })).toBe('screen')
    expect(researchStage({ scenarios: [sc('$120', PAUSED_SCENARIO_CHANGE), sc('$150', '+10%')] })).toBe('draft')
    expect(researchStage({ scenarios: [sc('$120', '+10%')] })).toBe('draft')
  })
  it('本人层：决策记录优先于自行估值', () => {
    expect(ownStage(true, false)).toBe('recorded')
    expect(ownStage(false, true)).toBe('valued')
    expect(ownStage(false, false)).toBe('none')
  })
})
