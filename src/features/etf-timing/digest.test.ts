import { describe, expect, it } from 'vitest'
import { asEtfTiming } from './model'
import { fixture, y1Fixture } from './fixtures'
import { buildTimingDigest, composeTimingEmail, missedWeekdays, previousWeekday, staleTimingAlert, TIMING_FOOTER, Y1_TITLE } from './digest'

const rule = (holding: boolean, date?: string, side: 'buy' | 'sell' = 'buy', pending: 'buy' | 'sell' | null = null) => ({ holding, pending, lastSignal: date ? { date, side } : null })

function data(over: Record<string, unknown> = {}) {
  const f = fixture()
  f.latest.items = [
    { code: '512760', name: '芯片ETF', close: 1.234, date: '2026-11-13', hs: rule(false, '2026-11-13', 'buy', 'buy'), cyb: rule(false) },
    { code: '510050', name: '上证50ETF', close: 3.1, date: '2026-11-13', hs: rule(false, '2026-11-13', 'sell'), cyb: rule(true) },
    { code: '159995', name: '芯片ETF华夏', close: 1.5, date: '2026-11-13', hs: rule(true, '2026-11-13', 'sell', 'sell'), cyb: rule(true) },
    { code: '159915', name: '创业板ETF', close: 2.5, date: '2026-11-13', hs: rule(true, '2026-11-05'), cyb: rule(false) },
  ] as never
  f.latest.timing.hs300Bull = true
  f.history = [
    { asOf: '2026-11-12', complete: true, hs300Bull: true, cybBull: true, n: 4, hsHolding: 1, cybHolding: 2, missing: 0 },
    { asOf: '2026-11-13', complete: true, hs300Bull: true, cybBull: true, n: 4, hsHolding: 2, cybHolding: 2, missing: 0 },
  ]
  return asEtfTiming({ ...f, ...over })!
}

describe('previousWeekday', () => {
  it('跳过周末', () => {
    expect(previousWeekday('2026-11-17')).toBe('2026-11-16') // 周二 → 周一
    expect(previousWeekday('2026-11-16')).toBe('2026-11-13') // 周一 → 周五
    expect(previousWeekday('2026-11-14')).toBe('2026-11-13') // 周六 → 周五
  })
})

describe('buildTimingDigest', () => {
  it('只列数据日当天的新信号，区分卖出执行时点', () => {
    const r = buildTimingDigest(data(), '2026-11-14')
    if (!('digest' in r)) throw new Error('expected digest')
    const d = r.digest
    expect(d.key).toBe('timing|2026-11-13')
    expect(d.buys.map(b => b.code)).toEqual(['512760'])
    expect(d.sells.map(s => [s.code, s.nextOpen])).toEqual([['159995', true], ['510050', false]])
    expect(d.flipped).toBe(false)
    expect(d.empty).toBe(false)
  })

  it('上一份快照之后的信号都算新信号；上一份缺数据时把那天也算进来', () => {
    const base = data()
    base.latest!.items[3].hs = rule(true, '2026-11-12') as never // 上一份当天的信号
    const ok = buildTimingDigest(base, '2026-11-14')
    if (!('digest' in ok)) throw new Error('expected digest')
    expect(ok.digest.buys.map(b => b.code)).toEqual(['512760'])
    base.history[0].complete = false
    const gap = buildTimingDigest(base, '2026-11-14')
    if (!('digest' in gap)) throw new Error('expected digest')
    expect(gap.digest.buys.map(b => [b.code, b.date])).toEqual([['512760', '2026-11-13'], ['159915', '2026-11-12']])
    expect(composeTimingEmail(gap.digest, 'https://x.test').text).toContain('信号日 2026-11-12')
    expect(composeTimingEmail(gap.digest, 'https://x.test').text).toContain('（2026-11-12 起）')
    expect(composeTimingEmail(ok.digest, 'https://x.test').text).toContain('（2026-11-12 之后）')
  })

  it('上一天运行失败时，跨两天的信号都列出', () => {
    const base = data()
    base.history = base.history.filter(h => h.asOf !== '2026-11-12')
    base.history.unshift({ asOf: '2026-11-11', complete: true, hs300Bull: true, cybBull: true, n: 4, hsHolding: 1, cybHolding: 2, missing: 0 })
    base.latest!.items[3].hs = rule(true, '2026-11-12') as never
    const r = buildTimingDigest(base, '2026-11-14')
    if (!('digest' in r)) throw new Error('expected digest')
    expect(r.digest.prevAsOf).toBe('2026-11-11')
    expect(r.digest.buys.map(b => b.code)).toEqual(['512760', '159915'])
  })

  it('择时状态翻转也算有事', () => {
    const base = data()
    base.latest!.items = base.latest!.items.filter(i => i.code === '159915')
    base.latest!.timing.hs300Bull = false
    const r = buildTimingDigest(base, '2026-11-14')
    if (!('digest' in r)) throw new Error('expected digest')
    expect(r.digest).toMatchObject({ flipped: true, prevBull: true, bull: false, empty: false })
  })

  it('没有新信号也没翻转时为空', () => {
    const base = data()
    base.latest!.items = base.latest!.items.filter(i => i.code === '159915')
    const r = buildTimingDigest(base, '2026-11-14')
    expect('digest' in r && r.digest.empty).toBe(true)
  })

  it('快照早于前一个工作日时跳过，不把旧信号当新信号', () => {
    expect(buildTimingDigest(data(), '2026-11-18')).toEqual({ skip: 'stale' })
    expect(buildTimingDigest(data(), '2026-11-16')).toHaveProperty('digest') // 周一早上看上周五
  })

  it('无数据时跳过', () => {
    expect(buildTimingDigest(null, '2026-11-14')).toEqual({ skip: 'no-data' })
    expect(buildTimingDigest(data({ latest: null }), '2026-11-14')).toEqual({ skip: 'no-data' })
  })
})

describe('composeTimingEmail', () => {
  it('标题列计数，正文带免责与实验页链接，HTML 转义', () => {
    const r = buildTimingDigest(data(), '2026-11-14')
    if (!('digest' in r)) throw new Error('expected digest')
    r.digest.buys[0].name = '<芯片>'
    const m = composeTimingEmail(r.digest, 'https://x.test')
    expect(m.subject).toBe('ETF 择时观察 · 11-13 · 买入信号 1、卖出信号 2')
    expect(m.text).toContain(TIMING_FOOTER)
    expect(m.text).toContain('https://x.test/lab/etf-timing')
    expect(m.text).toContain('（已按当日收盘离场）')
    expect(m.html).toContain('&lt;芯片&gt;')
    expect(m.html).not.toContain('<芯片>')
  })

  it('数据不完整时写明名单总数与实际取到的只数', () => {
    const base = data()
    base.latest!.summary.missing = 2
    base.latest!.complete = false
    const r = buildTimingDigest(base, '2026-11-14')
    if (!('digest' in r)) throw new Error('expected digest')
    const m = composeTimingEmail(r.digest, 'https://x.test')
    expect(m.text).toContain(`冻结名单 ${r.digest.n + 2} 只（本次取到 ${r.digest.n} 只）`)
    expect(m.text).toContain('数据不完整：缺 2 只')
  })

  it('翻转写进标题，偏防守时说明不开新仓', () => {
    const base = data()
    base.latest!.items = base.latest!.items.filter(i => i.code === '159915')
    base.latest!.timing.hs300Bull = false
    const r = buildTimingDigest(base, '2026-11-14')
    if (!('digest' in r)) throw new Error('expected digest')
    const m = composeTimingEmail(r.digest, 'https://x.test')
    expect(m.subject).toBe('ETF 择时观察 · 11-13 · 择时转偏防守')
    expect(m.text).toContain('与 2026-11-12 相比由偏进攻转为偏防守')
    expect(m.text).toContain('不开新仓')
  })
})

describe('并行观察（朋友规则 Y1）段落', () => {
  const mail = (over: Record<string, unknown> = {}, today = '2026-11-14') => {
    const r = buildTimingDigest(data(over), today)
    if (!('digest' in r)) throw new Error('expected digest')
    return { d: r.digest, m: composeTimingEmail(r.digest, 'https://x.test') }
  }

  it('没有 y1Parallel（第一次运行前）、未开始或日期对不上时不出现，原消息逐字不变', () => {
    const base = mail()
    expect(base.d.y1).toBeNull()
    expect(base.m.text).not.toContain('并行观察')
    for (const y1 of [{ status: 'not-started', startsOn: '2026-11-30', days: 0 }, y1Fixture('2026-11-12'), { status: 'error', error: 'x' }, 'bad']) {
      const r = mail({ y1Parallel: y1 })
      expect(r.d.y1).toBeNull()
      expect(r.m).toEqual(base.m)
    }
  })

  it('同一数据日：列 Y1 新买入信号（代码 + 名称 + 原因），标出本站同日也买的，卖出不列；放在原有内容之后', () => {
    const { d, m } = mail({ y1Parallel: y1Fixture() })
    expect(d.y1!.buys.map(b => b.code)).toEqual(['159915', '512760'])
    const base = mail().m
    expect(m.subject).toBe(base.subject)
    const at = m.text.indexOf(Y1_TITLE)
    expect(at).toBeGreaterThan(m.text.indexOf('新出现的卖出信号'))
    expect(m.text.slice(0, at)).toBe(base.text.slice(0, at))
    expect(m.text).toContain('- 159915 创业板ETF（站上10日线）')
    expect(m.text).toContain('- 512760 芯片ETF（金叉；本站规则同日也有买入信号）')
    expect(m.text).toContain('Y1 持有 13 / 76 只，本站规则持有 17 只')
    expect(m.text).not.toContain('上证50ETF（熊市破10日线')
    expect(m.html).toContain(`<h3 style="margin:16px 0 6px;font-size:15px">${Y1_TITLE}</h3>`)
  })

  it('最多列 15 只，其余写「另有 N 只」；Y1 有信号也不让本来为空的消息发出去', () => {
    const { m } = mail({ y1Parallel: y1Fixture('2026-11-13', 15) })
    expect(m.text).toContain('Y1 新买入信号 17 只')
    expect(m.text).toContain('另有 2 只，见实验页')
    const quiet = data({ y1Parallel: y1Fixture('2026-11-13', 15) })
    quiet.latest!.items = quiet.latest!.items.filter(i => i.code === '159915')
    const r = buildTimingDigest(quiet, '2026-11-14')
    expect('digest' in r && r.digest.empty).toBe(true)
  })

  it('Y1 没有新买入信号时写明', () => {
    const y1 = y1Fixture()
    y1.latest.signals = y1.latest.signals.filter(s => s.side === 'sell')
    expect(mail({ y1Parallel: y1 }).m.text).toContain('Y1 今天没有新买入信号。')
  })
})

describe('staleTimingAlert', () => {
  it('数漏掉的工作日，跳过周末', () => {
    expect(missedWeekdays('2026-11-13', '2026-11-16')).toBe(0) // 周一早上看上周五
    expect(missedWeekdays('2026-11-13', '2026-11-17')).toBe(1) // 漏周一
    expect(missedWeekdays('2026-11-12', '2026-11-17')).toBe(2) // 漏周五、周一
  })

  it('漏一天不提醒，漏两天以上提醒一次，正文说明休市可忽略', () => {
    const d = data()
    expect(staleTimingAlert(d, '2026-11-17', 'https://x.test')).toBeNull()
    expect(staleTimingAlert(d, '2026-11-18', 'https://x.test')).toMatchObject({ key: 'timing-stale|2026-11-13', missed: 2 })
    const m = staleTimingAlert(d, '2026-11-18', 'https://x.test')!
    expect(m.subject).toBe('ETF 择时观察 · 影子运行已 2 个工作日没有更新')
    expect(m.text).toContain('休市')
    expect(m.text).toContain('https://x.test/lab/etf-timing')
    expect(staleTimingAlert(null, '2026-11-18', 'https://x.test')).toBeNull()
  })
})
