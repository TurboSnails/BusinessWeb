import { describe, expect, it } from 'vitest'
import { capexStatus, spendStatus, stallStatus } from './DangerCheck'

describe('危险组合判定', () => {
  it('降价吃掉用量：花费转负 = 已出现，增速不到用量一半 = 部分出现', () => {
    expect(spendStatus(0.081, -0.106)).toBe('已出现')
    expect(spendStatus(0.27, 0.12)).toBe('部分出现')
    expect(spendStatus(0.52, 0.3)).toBe('未出现')
    expect(spendStatus(-0.05, -0.1)).toBe('未出现')
  })
  it('年化收入两次相差不到 3% 视为停滞', () => {
    expect(stallStatus(50, 50)).toBe('部分出现')
    expect(stallStatus(40, 50)).toBe('未出现')
  })
  it('资本开支同比超过 30% 视为仍然激进', () => {
    expect(capexStatus(0.84)).toBe('已出现')
    expect(capexStatus(0.1)).toBe('部分出现')
    expect(capexStatus(undefined)).toBe('数据不足')
  })
})
