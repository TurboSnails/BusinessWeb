import { describe, expect, it } from 'vitest'
import { STATE_RULES } from './engine'
import { cycleLead } from './plainLead'

const five = (...states: string[]) => states.map((state, i) => ({ id: `m${i}`, name: `指数${i}`, state }))

describe('市场周期最上面的一句话', () => {
  it('每种状态都有大白话', () => {
    for (const { state } of STATE_RULES) expect(cycleLead(five(state, '震荡观察'))!.rows).toHaveLength(2)
  })
  it('先数有几个偏弱', () => {
    expect(cycleLead(five('趋势防守', '趋势防守', '趋势防守', '趋势防守', '趋势防守'))).toMatchObject({ title: '5 个大盘指数都偏弱', tone: 'bad' })
    expect(cycleLead(five('趋势防守', '震荡观察', '趋势持有观察', '震荡观察', '等待证据'))).toMatchObject({ title: '5 个大盘指数里，1 个偏弱', tone: 'mid' })
    expect(cycleLead(five('趋势持有观察', '震荡观察'))).toMatchObject({ title: '2 个大盘指数，没有一个偏弱', tone: 'good' })
  })
  it('一个都没有数据时不说话', () => {
    expect(cycleLead(five('等待证据', '等待证据'))).toBeNull()
  })
})
