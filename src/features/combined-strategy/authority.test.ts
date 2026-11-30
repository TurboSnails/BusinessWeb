import { describe, expect, it } from 'vitest'
import { STAGES } from '../macro/stages'
import {
  compareSides,
  marketCycleRow,
  radarRow,
  reconcileSummary,
  riskStageRow,
  sideOfTier,
  tenMonthRow,
  twoHundredDayRow,
} from './authority'

describe('综合策略权威状态机', () => {
  it('五档归为进攻、中性、防守三侧；缺读数不判一致', () => {
    expect(sideOfTier('offense')).toBe('offense')
    expect(sideOfTier('lean-offense')).toBe('offense')
    expect(sideOfTier('neutral')).toBe('neutral')
    expect(sideOfTier('lean-defense')).toBe('defense')
    expect(sideOfTier('defense')).toBe('defense')
    expect(compareSides('offense', 'defense')).toEqual({
      agreement: 'disagree',
      label: '分歧：本项偏守，主结论偏攻',
    })
    expect(compareSides(null, 'defense').label).toBe('暂无读数')
  })

  it('十个月均线是已计入主结论的战术修正，规则是下调一档', () => {
    const row = tenMonthRow({ below: true, display: '月均价低于十个月均线' })
    expect(row.trend).toBe('ten-month')
    expect(row.side).toBe('defense')
    expect(row.agreement).toBe('included')
    expect(row.note).toContain('下调一档')
    expect(row.note).not.toContain('最多偏防守')
  })

  it('雷达、200 日线与牛熊周期和主结论反向时明确标分歧', () => {
    const rows = [
      radarRow('defense', 'offense'),
      twoHundredDayRow({ status: 'warn', value: '低于 200 日线', observedOn: '2026-11-27' }, 'offense'),
      marketCycleRow({ state: '趋势防守', weekEnding: '2026-11-28' }, 'offense'),
    ]
    expect(rows.map(row => row.agreement)).toEqual(['disagree', 'disagree', 'disagree'])
    expect(rows[1].asOf).toBe('2026-11-27')
    expect(rows[1].trend).toBe('two-hundred-day')
    expect(rows[2].trend).toBe('twenty-week')
    expect(reconcileSummary('lean-offense', rows)).toContain('3 项诊断和它不一致')
  })

  it('阶段灯回答主动额度与备用金；只有防御以上对进攻主结论另标方向分歧', () => {
    expect(riskStageRow(STAGES[1], 'offense').agreement).toBe('other-question')
    const row = riskStageRow(STAGES[2], 'offense')
    expect(row.agreement).toBe('disagree')
    expect(row.label).toContain('阶段防御')
    expect(riskStageRow(STAGES[2], 'defense').agreement).toBe('other-question')
  })
})
