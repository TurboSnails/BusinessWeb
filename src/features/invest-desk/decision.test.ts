import { plainStatus } from './plainStatus'
import { describe, expect, it } from 'vitest'
import { combinedStrategyFixture } from '../combined-strategy/fixture'
import { dailyFocus, marketFocus, officialPlan, signalOf } from './decision'
import { makeBoard } from './model'
import type { PostureSnapshot } from './posture'
import type { Reading } from './types'

const today = '2026-12-18'
const posture: PostureSnapshot = {
  date: '2026-12-17', official: false, stale: false, partial: false, final: 'defense', regime: 'defense',
  lastOfficial: { date: '2026-11-30', final: 'lean-offense' },
}
const file = combinedStrategyFixture({ generatedAt: '2026-12-18T01:00:00Z' })
file.current.official = { month: '2026-11', tier: 'lean-offense', previousTier: 'lean-offense' }
file.current.nextReview = '2026-12-31'
file.current.macroTier = 'defense'
file.current.heat = 'hot'
file.current.steps = [{ title: '做法', text: '分批投入' }]

describe('正式档与市场观察分开', () => {
  it('按正式档和本机上限计算，月中预估变化不换仓、不沿用另一格的做法', () => {
    expect(officialPlan(file, posture, today, 60)).toMatchObject({
      tier: '偏进攻', target: 51, share: 85, guidance: null, unchanged: true, review: '2026-12-31',
    })
    expect(officialPlan(file, posture, today, 0)?.target).toBe(0)
  })
  it('档位一致才显示策略的做法', () => {
    const aligned = { ...file, current: { ...file.current, macroTier: 'lean-offense' as const } }
    expect(officialPlan(aligned, { ...posture, final: 'lean-offense' }, today, 100)?.guidance)
      .toEqual({ label: '偏热', action: '分批投入' })
  })
  it('过期、缺失、冲突、未来数据不出比例', () => {
    for (const change of [{ stale: true }, { partial: true }, { lastOfficial: null }, { date: '2026-12-20' },
      { lastOfficial: { date: '2026-11-30', final: 'neutral' as const } }]) {
      expect(officialPlan(file, { ...posture, ...change }, today, 60)).toBeNull()
    }
    expect(officialPlan(file, posture, '2027-01-07', 60)).toBeNull()
    expect(officialPlan({ ...file, generatedAt: '2026-12-21' }, posture, today, 60)).toBeNull()
  })
})

const board = makeBoard('cn', today, {})
function reading(state: string, date = today): Reading {
  return { ...board.readings[0], state, metrics: [{
    label: '测试', unit: '%', points: [[date, 10]], frequency: '日', source: '', note: '',
  }] }
}
it('过期红色信号变灰，不覆盖仍有效的关注项', () => {
  const danger = { ...reading('盈利下行'), id: 'earnings' as const }
  const warning = reading('估值偏高')
  expect(marketFocus({ ...board, readings: [warning, danger] }).tone).toBe('risk')
  const old = reading('盈利下行', '2026-10-01')
  expect(signalOf(old, board).tone).toBe('unknown')
  expect(marketFocus({ ...board, readings: [old, warning] }).tone).toBe('watch')
  expect(signalOf(reading('宽度过半'), board).tone).toBe('support')
  expect(signalOf(reading('融资同比增加'), board).tone).toBe('neutral')
  expect(marketFocus(board).tone).toBe('unknown')
})
it('纳指远期 PE 过期不能靠同期滚动 PE 得出偏低结论', () => {
  const r = reading('估值偏低')
  r.metrics.push({ ...reading('', '2026-12-01').metrics[0], label: '纳指100远期PE' })
  expect(signalOf(r, { ...board, market: 'qqq' })).toMatchObject({ status: '待更新', tone: 'unknown' })
})

describe('QQQ 回撤提醒进入每日页', () => {
  const breadth = { ...reading('宽度过半'), id: 'trend' as const }
  const qqqBoard = { ...board, market: 'qqq' as const, readings: [breadth] }
  const qqqReading = { date: '2026-12-17', close: 641.2, ma200: 660, ma250: 650, dev200: 641.2 / 660 - 1, dev250: 0, high: 720, highDate: '2026-10-01', drawdown: 641.2 / 720 - 1, triggered: true, droppedIntraday: false }

  it('触发时排在「宽度过半」之前，并写明不改仓位', () => {
    const focus = dailyFocus(qqqBoard, { status: 'ready', reading: qqqReading })
    expect(focus).toMatchObject({ tone: 'risk', state: '跌得有点多', date: '2026-12-17' })
    expect(focus.fact).toBe('收盘 641.20，比近 200 天的平均价低 2.8%')
    expect(focus.action).toContain('比一年里最高时低 10.9%。只是提醒，不用改股票比例')
    const warned = { ...qqqBoard, readings: [breadth, { ...reading('盈利下行'), id: 'earnings' as const }] }
    expect(dailyFocus(warned, { status: 'ready', reading: qqqReading }).action).toContain('还有一条：赚的钱在变少')
  })
  it('未触发沿用六维读数；过期、读取失败说明暂不判断', () => {
    expect(dailyFocus(qqqBoard, { status: 'ready', reading: { ...qqqReading, triggered: false } })).toMatchObject({ state: '一半以上走势好', note: null })
    const old = dailyFocus(qqqBoard, { status: 'stale', date: '2026-12-01', ageDays: 17 })
    expect(old.state).toBe('一半以上走势好')
    expect(old.note).toContain('2026-12-01')
    expect(dailyFocus(qqqBoard, { status: 'error', message: 'x' }).note).toContain('暂不判断')
  })
  it('只影响 QQQ 一行', () => {
    expect(dailyFocus({ ...qqqBoard, market: 'us' }, { status: 'ready', reading: qqqReading }).state).toBe('一半以上走势好')
  })
})

it('北京时间已跨年，美东仍在 12 月，刚生成的策略仍可执行 12 月档位', () => {
  expect(officialPlan({ ...file, generatedAt: '2026-12-31T19:30:00Z' }, posture, '2026-12-31', 100)?.target).toBe(85)
})

it('跨年夜收盘后已发布并对齐的定档，在 1 月 1 日仍有效', () => {
  const january = { ...file, generatedAt: '2027-01-01T03:00:00Z', current: { ...file.current,
    official: { month: '2026-12', tier: 'neutral' as const, previousTier: 'lean-offense' as const } } }
  const yearEnd = { ...posture, date: '2026-12-31', lastOfficial: { date: '2026-12-31', final: 'neutral' as const } }
  expect(officialPlan(january, yearEnd, '2027-01-01', 100)?.target).toBe(70)
})

it('日线和月末档位即使同日一致，盘中生成的档位也不给仓位', () => {
  const premature = { ...file, generatedAt: '2026-12-31T20:59:00Z', current: { ...file.current,
    official: { month: '2026-12', tier: 'neutral' as const, previousTier: 'lean-offense' as const } } }
  const yearEnd = { ...posture, date: '2026-12-31', lastOfficial: { date: '2026-12-31', final: 'neutral' as const } }
  const afterClose = new Date('2026-12-31T21:10:00Z')
  expect(officialPlan(premature, yearEnd, afterClose, 100)).toBeNull()
  expect(officialPlan({ ...premature, generatedAt: '2026-12-31T21:05:00Z' }, yearEnd, afterClose, 100)?.target).toBe(70)
})

it('状态换成大白话只影响显示：每个写得出的状态都有说法，着色仍按原状态', () => {
  for (const s of ['估值中性', '萨姆规则未触发', '融资同比增加', '同比为正', '宽度过半', '南向净流入', '外部利率平稳', '科技跑赢', '超预期参半', '杠杆净空']) expect(plainStatus(s)).not.toBe(s)
  expect(plainStatus('医疗保健参与度最高')).toBe('医疗保健走势好的最多')
  expect(plainStatus('待更新')).toBe('待更新')
  expect(signalOf(reading('估值偏高'), board)).toMatchObject({ status: '估值偏高', word: '偏贵', tone: 'watch' })
})
