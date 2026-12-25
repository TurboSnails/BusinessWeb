import { describe, expect, it } from 'vitest'
import { parseReviewedGates } from '../research/reviewedGates'
import { cheapTask } from './cheapTask'

const item = (n: string, price: number, g: number, r = '条件关注（好公司，当前价赔率不足）') =>
  ({ n, r, w: { d: '2026-12-25', g }, q: { price, priceDate: '2026-12-26', currency: 'USD' } })
const task = (items: Record<string, unknown>) => cheapTask(parseReviewedGates({ items }))

describe('等着的好公司到价提醒', () => {
  it('都还远，或者数据没读到：不出声', () => {
    expect(cheapTask(null)).toBeNull()
    expect(task({ 'us:FAR': item('还很贵', 100, 80), 'us:MEH': item('普通公司', 100, 99, '观察') })).toBeNull()
  })

  it('差 5% 以内先说一声，点开直接到这家公司', () => {
    expect(task({ 'adr:EDU': item('新东方', 44.81, 43.39), 'us:FAR': item('还很贵', 100, 80) })).toMatchObject({
      title: '新东方快到便宜价了', note: '新东方再跌 3% 到 43.39 美元。没到就不买。', to: '/research-notes/adr/EDU', tone: 'info',
    })
  })

  it('到价了只说到价的；有两家以上到公司库去看', () => {
    const one = task({ 'adr:EDU': item('新东方', 43, 43.39), 'us:BKNG': item('缤客', 150, 143.13) })
    expect(one).toMatchObject({ title: '新东方跌到便宜价了', to: '/research-notes/adr/EDU' })
    expect(one!.note).toContain('先看最新消息和财报')
    expect(task({ 'adr:EDU': item('新东方', 43, 43.39), 'us:BKNG': item('缤客', 140, 143.13) })).toMatchObject({ to: '/research-notes?tab=companies' })
  })
})
