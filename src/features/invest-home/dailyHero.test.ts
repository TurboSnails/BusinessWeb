import { describe, expect, it } from 'vitest'
import { MID_MONTH_NOTE, OFFSET_TITLE, PENDING_TEXT, type MonthEnd } from '../invest-desk/decisionMonthEnd'
import { compareTasks, taskSummary, TIER_SCOPE, dailyHero, dailyVerdict, triggerPosition, type DailyRules, type Task } from './dailyHero'

const plan = { guidance: null, tier: '偏进攻', share: 85, target: 85, previous: 85, date: '2026-11-30', unchanged: true, review: '2026-12-31' }
const steady: MonthEnd = { status: 'steady', asOf: '2026-12-21', remaining: 7, offset: null }
const line = { close: 7349.2, threshold: 7767.5, remaining: 7 }
const change: MonthEnd = { status: 'change', direction: 'down', from: 'lean-offense', to: 'neutral', asOf: '2026-12-21', remaining: 7, condition: '条件。', line }
const rules = (over: Partial<DailyRules> = {}): DailyRules => ({ loading: false, plan, monthEnd: steady, cap: 100, signals: [], ...over })
const task = (tone: Task['tone'], title: string, kind?: Task['kind']): Task => ({ title, note: title + '说明。', to: '/x', tone, kind })
const monthTask = task('info', '按月调整的那 40%，股票月底可能从 85% 降到 70%', 'month-end')
const run = (tasks: Task[], r = rules(), checking = false) => dailyHero({ tasks, checking, nextReview: '2026-12-31', rules: r })
const text = (h: ReturnType<typeof run>) => [h.lead, h.title, ...h.body, h.official, ...h.notes].join('|')

describe('深色块放哪件事', () => {
  it('月底可能换档：先说今天不用操作和哪天再看，条件、位置图、正式档位和截至日期都在，另外留意不再重复', () => {
    const hero = run([monthTask, task('info', '添加关注公司')], rules({ monthEnd: change }))
    expect(hero).toMatchObject({ state: 'wait', title: '今天不用操作', lead: '股票比例 1 月 2 日中午再看', body: [`${monthTask.title}。`, TIER_SCOPE], why: ['条件。'], line })
    expect(hero.body.join('')).toContain('方案里每月调一次的那份标普，你还没买，没有东西要卖。')
    expect(text(hero)).not.toContain('要先处理')
    expect(hero.official).toBe('正式档位：偏进攻，目标 85% · 2026-11-30 正式定档 · 下次看 1 月 2 日中午')
    expect(hero.notes.join('')).toBe(`截至 2026-12-21 收盘。${MID_MONTH_NOTE}`)
    expect(hero.rest.map(t => t.title)).toEqual(['添加关注公司'])
  })

  it('今天就能先买的那两样没买：大标题先说这件，不再写「今天不用操作」；月底换档留在另外留意', () => {
    const start: Task = { title: '按方案买还没开始。今天可以先买货币基金和红利低波', note: '不用等信号。', to: '/table', tone: 'info', kind: 'start-now' }
    const hero = run([monthTask, start], rules({ monthEnd: change }))
    expect(hero).toMatchObject({ state: 'wait', starting: true, lead: '按方案买还没开始', title: '今天可以先买货币基金和红利低波', link: { to: '/table', label: '看买多少' } })
    expect(text(hero)).not.toContain('今天不用操作')
    expect(hero.rest.map(t => t.title)).toEqual([monthTask.title])
    // 休市或收盘后只说哪天能买，今天仍然不用动；有事要先处理时排在后面
    expect(run([monthTask, { ...start, kind: 'start' }], rules({ monthEnd: change })).title).toBe('今天不用操作')
    expect(run([task('watch', '财报后核对'), start]).title).toBe('财报后核对')
  })

  it('已触发的减仓在等行情时也显示，只有依据放进折叠区', () => {
    const reduce: Task = { ...task('watch', '甲公司先减一半', 'reduce'), note: '甲公司已触发减仓，先减一半。', details: ['财报已达到减仓条件。'] }
    const hero = run([reduce], rules({ loading: true, monthEnd: null }), true)
    expect(hero).toMatchObject({ state: 'task', title: reduce.title, body: [reduce.note], why: reduce.details, rest: [] })
  })

  it('资料不全时不说「今天不用操作」，月底换档留在另外留意', () => {
    const hero = run([task('unknown', '行情缺失'), monthTask], rules({ monthEnd: change }))
    expect(hero.state).toBe('gap')
    expect(text(hero)).not.toContain('今天不用操作')
    expect(hero.rest.map(t => t.title)).toEqual([monthTask.title])
  })

  it('没有触发线数据不画图', () => {
    expect(run([monthTask], rules({ monthEnd: { ...change, line: null } })).line).toBeNull()
  })

  it('超限优先：深色块放超限，月底换档完整留在另外留意，正式档位仍在', () => {
    const hero = run([task('risk', '持仓超限'), monthTask], rules({ monthEnd: change }))
    expect(hero).toMatchObject({ title: '持仓超限', line: null, link: { to: '/x' } })
    expect(hero.lead).toContain('1 件事')
    expect(hero.official).toContain('目标 85%')
    expect(hero.rest).toMatchObject([{ title: monthTask.title, note: monthTask.note + TIER_SCOPE }])
  })

  it('其他待办优先且月底没有变化时，月底状态写在正式档位下面', () => {
    expect(run([task('watch', '财报后核对')]).notes[0]).toContain('暂无月底换档迹象，剩余 7 个交易日')
  })

  it('宏观与均线抵消：没有待办时用它作标题，并说明今天无事', () => {
    const offset = task('info', OFFSET_TITLE, 'offset')
    const hero = run([offset, task('info', '其他')], rules({ monthEnd: { ...steady, offset: '两项抵消。', line } }))
    expect(hero).toMatchObject({ state: 'clear', title: OFFSET_TITLE, body: ['比例不用改，今天什么都不用做。'], why: ['两项抵消。'], line })
    expect(hero.lead).toContain('今天没有需要处理的事')
    expect(hero.notes[0]).toContain('剩余 7 个交易日')
    expect(hero.rest.map(t => t.title)).toEqual(['其他'])
  })

  it('月底收盘到结果上线之间：说哪天能看到，不说资料出了问题；过了日子还没有才算缺', () => {
    const awaiting = { month: '2026-12', ready: '1 月 2 日中午' }
    const noPlan = task('unknown', '股票比例先不变，等结果', 'no-plan')
    const hero = run([noPlan], rules({ plan: null, monthEnd: { status: 'unknown', reason: '正式档位缺失或过期' }, awaiting }))
    expect(hero).toMatchObject({ state: 'wait', lead: '股票比例 1 月 2 日中午再看', title: '12 月底的结果还没出来', official: '正式档位：12 月底的还没出来。', rest: [] })
    expect(run([task('watch', '白银到期'), noPlan], rules({ plan: null, awaiting })).title).toBe('白银到期')
    expect(run([noPlan], rules({ plan: null, awaiting: null })).state).toBe('gap')
  })

  it('读数停更：写待补充的事项，不说今天无事', () => {
    const hero = run([task('unknown', '月底股票要不要少放，数据还没到', 'month-gap')], rules({ monthEnd: { status: 'unknown', reason: '停在 2026-12-21' } }))
    expect(hero).toMatchObject({ state: 'gap', title: '月底股票要不要少放，数据还没到', line: null, rest: [] })
    expect(hero.lead).toContain('先不按它们买卖')
    expect(hero.official).toContain('目标 85%')
  })

  it('正式档位缺失：不给比例；另有待办时仍在档位那行说明，且只说一遍', () => {
    const none = rules({ plan: null, monthEnd: { status: 'unknown', reason: '正式档位缺失或过期' } })
    const gap = task('unknown', '股票比例先不变，等结果', 'no-plan')
    const alone = run([gap], none)
    expect(text(alone).match(/最新结果还没拿到/g)).toHaveLength(1)
    expect(text(alone)).not.toMatch(/85%|74%/)
    const other = run([task('watch', '计划待办'), gap], none)
    expect(other.title).toBe('计划待办')
    expect(other.official).toContain('最新结果还没拿到')
    expect(other.rest).toEqual([])
  })

  it.each([
    [{ status: 'pending' } as MonthEnd, PENDING_TEXT],
    [{ status: 'closed', asOf: '2026-12-31' } as MonthEnd, '等待正式定档'],
    [steady, '暂无月底换档迹象'],
  ])('无事可做时说明月底状态：%o', (monthEnd, words) => {
    const hero = run([task('info', '关注')], rules({ monthEnd }))
    expect(hero.state).toBe('clear')
    expect(hero.title).toBe('今天没有需要处理的事，不用盯盘。')
    expect(hero.body.join('')).toContain(words)
    // 哪天再看只说一遍
    expect(text(hero).match(/1 月 2 日中午/g)).toHaveLength(1)
  })

  it('读数没到齐：不先下结论，也不让次要事项占住深色块；超限除外', () => {
    const loading = rules({ loading: true, plan: null, monthEnd: null })
    const hero = run([task('watch', '财报后核对')], loading, true)
    expect(hero.state).toBe('checking')
    expect(hero.rest).toHaveLength(1)
    expect(hero.official).toBe('核对正式档位中…')
    expect(run([task('risk', '持仓超限')], loading, true).title).toBe('持仓超限')
    expect(run([], rules(), true).state).toBe('checking')
  })

  it('财报日历另有固定位置，不在另外留意里重复', () => {
    expect(run([task('info', '未来 14 天财报', 'calendar')]).rest).toEqual([])
  })
})

describe('市场红色提醒与「不用盯盘」', () => {
  it('有红色提醒：不列为待办，不说不用盯盘，并说明是什么', () => {
    const hero = run([], rules({ signals: ['QQQ 回撤提醒'] }))
    expect(hero.state).toBe('clear')
    expect(hero.title).toBe('今天没有需要处理的事。')
    expect(hero.body.join('')).toContain('QQQ 回撤提醒。只是提醒，不用做什么，也不用改股票比例')
  })
  it('市场读数还没到或读不到：不说不用盯盘', () => {
    expect(run([], rules({ signals: null })).title).toBe('今天没有需要处理的事。')
    expect(dailyVerdict([], { checking: false, nextReview: null }).text).toBe('今天没有需要处理的事，不用盯盘。')
  })
})

it('位置图：收盘在触发线哪一侧、差距大小都与读数一致，且不出界', () => {
  const near = triggerPosition(line)
  expect(near.close).toBeLessThan(near.threshold)
  const above = triggerPosition({ close: 7800, threshold: 7767.5, remaining: 7 })
  expect(above.close).toBeGreaterThan(above.threshold)
  expect(above.close - above.threshold).toBeLessThan(near.threshold - near.close)
  for (const close of [1000, 20000]) {
    const { close: x } = triggerPosition({ close, threshold: 7767.5, remaining: 7 })
    expect(x).toBeGreaterThanOrEqual(0)
    expect(x).toBeLessThanOrEqual(100)
  }
})

it('本机风险先于模拟减仓，同级先看本人，未展示的提醒完整保留', () => {
  const simulated = { ...task('watch', '模拟财报'), source: 'simulation' } as const
  const reduction = { ...task('watch', '模拟减仓', 'reduce'), source: 'simulation' } as const
  const local = task('watch', '我的复查')
  const risk = task('risk', '持仓超限')
  const tasks = [simulated, reduction, local, risk].sort(compareTasks)
  expect(tasks).toEqual([risk, reduction, local, simulated])
  const hero = run(tasks)
  expect(hero.title).toBe('持仓超限')
  expect(hero.rest).toEqual([reduction, local, simulated])
  expect(taskSummary([])).toBe('')
  expect(taskSummary(hero.rest.slice(0, 2))).toBe('模拟减仓；我的复查')
  expect(taskSummary(hero.rest)).toBe('模拟减仓；我的复查；另有 1 项')
})
