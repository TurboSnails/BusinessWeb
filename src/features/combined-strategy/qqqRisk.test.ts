import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { dayDiff, evaluateQqqRisk, nyClock, signedPct, type QqqRiskReading } from './qqqRisk'

/** 以 lastDate 结尾、逐日递增的日期（周末不影响逻辑） */
function datesEndingAt(lastDate: string, n: number): string[] {
  const end = Date.parse(`${lastDate}T00:00:00Z`)
  return Array.from({ length: n }, (_, i) => new Date(end - (n - 1 - i) * 86_400_000).toISOString().slice(0, 10))
}

function file(opts: {
  n?: number
  last?: string
  closes?: number[]
  fetchedAt?: string | null
  asOf?: string | null
} = {}): Record<string, unknown> {
  const n = opts.closes?.length ?? opts.n ?? 300
  const last = opts.last ?? '2026-12-15'
  const out: Record<string, unknown> = {
    dates: datesEndingAt(last, n),
    close: opts.closes ?? Array.from({ length: n }, () => 100),
    adjClose: Array.from({ length: n }, () => 1),
  }
  if (opts.fetchedAt !== null) out.fetchedAt = opts.fetchedAt ?? '2026-12-15T22:00:00.000Z' // 纽约 17:00
  if (opts.asOf !== null) out.asOf = opts.asOf ?? last
  return out
}

const NOW = new Date('2026-12-16T15:00:00Z')

function ready(raw: unknown, now = NOW): QqqRiskReading {
  const r = evaluateQqqRisk(raw, now)
  if (r.status !== 'ready') throw new Error(`expected ready, got ${JSON.stringify(r)}`)
  return r.reading
}

describe('evaluateQqqRisk 均线与状态', () => {
  it('收盘在 200 日线上 → 未触发；200/250 日线为简单均线，偏离按 close/ma−1', () => {
    const closes = Array.from({ length: 300 }, (_, i) => i + 1)
    const r = ready(file({ closes }))
    const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length
    expect(r.close).toBe(300)
    expect(r.ma200).toBeCloseTo(mean(closes.slice(-200)), 10)
    expect(r.ma250).toBeCloseTo(mean(closes.slice(-250)), 10)
    expect(r.dev200).toBeCloseTo(300 / r.ma200 - 1, 12)
    expect(r.dev250).toBeCloseTo(300 / r.ma250 - 1, 12)
    expect(r.triggered).toBe(false)
  })

  it('收盘低于 200 日线 → 已触发', () => {
    const closes = Array.from({ length: 300 }, () => 100)
    closes[299] = 90
    const r = ready(file({ closes }))
    expect(r.triggered).toBe(true)
    expect(r.dev200).toBeLessThan(0)
  })

  it('收盘恰好等于 200 日线 → 未触发', () => {
    const r = ready(file({ closes: Array.from({ length: 300 }, () => 100) }))
    expect(r.dev200).toBe(0)
    expect(r.triggered).toBe(false)
  })

  it('用 close 不用 adjClose', () => {
    const raw = file({ closes: Array.from({ length: 300 }, () => 100) })
    raw.adjClose = Array.from({ length: 300 }, (_, i) => i)
    expect(ready(raw).close).toBe(100)
  })

  it('近一年最高收盘只看一年内，回撤 ≤ 0', () => {
    const closes = Array.from({ length: 500 }, () => 100)
    closes[10] = 500 // 一年多以前的高点，不算
    closes[400] = 125 // 一年内的高点
    const raw = file({ closes })
    const r = ready(raw)
    expect(r.high).toBe(125)
    expect(r.highDate).toBe((raw.dates as string[])[400])
    expect(r.drawdown).toBeCloseTo(100 / 125 - 1, 12)
  })

  it('当天就是一年最高 → 回撤为 0', () => {
    const closes = Array.from({ length: 300 }, (_, i) => 100 + i)
    const r = ready(file({ closes }))
    expect(r.drawdown).toBe(0)
    expect(r.highDate).toBe(r.date)
  })
})

describe('evaluateQqqRisk 盘中剔除（按纽约时间 16:00）', () => {
  const closes = Array.from({ length: 300 }, (_, i) => (i === 299 ? 1 : 100))

  it('抓取在纽约 16:00 前 → 剔除当日盘中价，用前一交易日', () => {
    // 2026-12-15T16:26Z = 纽约 11:26（与当前快照同型）
    const r = ready(file({ closes, fetchedAt: '2026-12-15T16:26:09.618Z' }))
    expect(r.droppedIntraday).toBe(true)
    expect(r.date).toBe('2026-12-14')
    expect(r.close).toBe(100)
  })

  it('纽约 15:59 剔除，16:00 保留', () => {
    expect(ready(file({ closes, fetchedAt: '2026-12-15T20:59:00Z' })).date).toBe('2026-12-14')
    const kept = ready(file({ closes, fetchedAt: '2026-12-15T21:00:00Z' }))
    expect(kept.droppedIntraday).toBe(false)
    expect(kept.date).toBe('2026-12-15')
  })

  it('夏令时按 EDT 算：20:30Z 是纽约 16:30，保留；19:30Z 是 15:30，剔除', () => {
    const summer = (fetchedAt: string) => file({ closes, last: '2026-07-15', fetchedAt })
    const now = new Date('2026-07-16T12:00:00Z')
    expect(ready(summer('2026-07-15T20:30:00Z'), now).date).toBe('2026-07-15')
    expect(ready(summer('2026-07-15T19:30:00Z'), now).date).toBe('2026-07-14')
  })

  it('抓取在之后的日子（如周末）→ 最后一条已收盘，保留', () => {
    const r = ready(file({ closes, last: '2026-12-11', fetchedAt: '2026-12-12T15:00:00Z' }))
    expect(r.date).toBe('2026-12-11')
    expect(r.droppedIntraday).toBe(false)
  })

  it('缺 fetchedAt 时退回 generatedAt', () => {
    const raw = file({ closes, fetchedAt: null })
    raw.generatedAt = '2026-12-15T16:26:09.618Z'
    expect(ready(raw).date).toBe('2026-12-14')
  })
})

describe('evaluateQqqRisk 数据异常与历史不足', () => {
  const bad = (raw: unknown) => evaluateQqqRisk(raw, NOW).status

  it('恰好 250 条可用，249 条历史不足；剔除盘中后不足也算不足', () => {
    expect(bad(file({ n: 250 }))).toBe('ready')
    const r = evaluateQqqRisk(file({ n: 249 }), NOW)
    expect(r).toEqual({ status: 'invalid', message: '历史不足 250 个交易日' })
    expect(bad(file({ n: 250, fetchedAt: '2026-12-15T16:26:00Z' }))).toBe('invalid')
  })

  it('结构异常、长度不一、空数组', () => {
    expect(bad(null)).toBe('invalid')
    expect(bad('x')).toBe('invalid')
    expect(bad({ dates: [], close: [] })).toBe('invalid')
    const raw = file()
    ;(raw.close as number[]).pop()
    expect(bad(raw)).toBe('invalid')
  })

  it('日期无效或未按顺序', () => {
    const a = file(); (a.dates as string[])[100] = '2026-02-30'
    const b = file(); (b.dates as string[])[100] = (b.dates as string[])[99]
    const c = file(); (c.dates as unknown[])[5] = 20260101
    for (const raw of [a, b, c]) expect(bad(raw)).toBe('invalid')
  })

  it('收盘价为 NaN、0、负数、字符串、null 都算无效', () => {
    for (const v of [Number.NaN, 0, -1, '100', null, Number.POSITIVE_INFINITY]) {
      const raw = file(); (raw.close as unknown[])[150] = v
      expect(bad(raw)).toBe('invalid')
    }
  })

  it('缺抓取时间、抓取时间无效、数据日晚于抓取日 → 无效', () => {
    expect(bad(file({ fetchedAt: null }))).toBe('invalid')
    expect(bad(file({ fetchedAt: 'not-a-date' }))).toBe('invalid')
    expect(bad(file({ fetchedAt: '2026-12-14T22:00:00Z' }))).toBe('invalid')
  })

  it('抓取时间在当前时刻之后 → 无效', () => {
    expect(evaluateQqqRisk(file({ fetchedAt: '2026-12-16T15:00:01Z' }), NOW)).toEqual({ status: 'invalid', message: '抓取时间晚于当前时间' })
    expect(bad(file({ fetchedAt: '2026-12-16T15:00:00Z' }))).toBe('ready')
  })

  it('asOf 存在但与最后一条日期不等 → 无效（早于、晚于、格式错都算）；缺省可用', () => {
    for (const asOf of ['2026-12-14', '2026-12-16', 'bad']) expect(bad(file({ asOf }))).toBe('invalid')
    const raw = file(); raw.asOf = 20261215
    expect(bad(raw)).toBe('invalid')
    expect(bad(file({ asOf: null }))).toBe('ready')
  })

  it('symbol 显式不是 QQQ → 无效；缺省或 QQQ 可用', () => {
    for (const symbol of ['SPY', 'qqq', '']) {
      const raw = file(); raw.symbol = symbol
      expect(bad(raw)).toBe('invalid')
    }
    const ok = file(); ok.symbol = 'QQQ'
    expect(bad(ok)).toBe('ready')
    expect(bad(file())).toBe('ready')
  })

  it('seriesStatus 显式不是 ok → 无效；缺省或 ok 可用', () => {
    for (const seriesStatus of ['stale', 'partial', 'error', '']) {
      const raw = file(); raw.seriesStatus = seriesStatus
      expect(bad(raw)).toBe('invalid')
    }
    const ok = file(); ok.seriesStatus = 'ok'
    expect(bad(ok)).toBe('ready')
  })
})

describe('evaluateQqqRisk 过期', () => {
  it('已收盘日期距纽约今天 5 天仍给结论，6 天不给', () => {
    const raw = file({ last: '2026-12-10', fetchedAt: '2026-12-10T22:00:00Z' })
    expect(evaluateQqqRisk(raw, new Date('2026-12-15T17:00:00Z')).status).toBe('ready')
    expect(evaluateQqqRisk(raw, new Date('2026-12-16T17:00:00Z'))).toEqual({ status: 'stale', date: '2026-12-10', ageDays: 6 })
  })

  it('过期按剔除盘中后的日期算', () => {
    const raw = file({ last: '2026-12-11', fetchedAt: '2026-12-11T15:00:00Z' })
    const r = evaluateQqqRisk(raw, new Date('2026-12-16T17:00:00Z'))
    expect(r).toEqual({ status: 'stale', date: '2026-12-10', ageDays: 6 })
  })

  it('“今天”按纽约日期：UTC 已到次日但纽约还没到', () => {
    const raw = file({ last: '2026-12-10', fetchedAt: '2026-12-10T22:00:00Z' })
    // 2026-12-16T03:00Z = 纽约 12-15 22:00 → 距 5 天
    expect(evaluateQqqRisk(raw, new Date('2026-12-16T03:00:00Z')).status).toBe('ready')
  })
})

describe('工具函数', () => {
  it('nyClock / dayDiff', () => {
    expect(nyClock(new Date('2026-12-15T16:26:00Z'))).toEqual({ date: '2026-12-15', minutes: 11 * 60 + 26 })
    expect(nyClock(new Date('2026-12-16T04:30:00Z'))).toEqual({ date: '2026-12-15', minutes: 23 * 60 + 30 })
    expect(dayDiff('2026-12-10', '2026-12-16')).toBe(6)
    expect(dayDiff('2026-02-28', '2026-03-01')).toBe(1)
  })

  it('signedPct 带正负号，用全角减号，0 不带符号', () => {
    expect(signedPct(0.0123)).toBe('+1.2%')
    expect(signedPct(-0.0345)).toBe('−3.5%')
    expect(signedPct(0)).toBe('0.0%')
    expect(signedPct(-0.0001)).toBe('0.0%')
  })
})

describe('仓库里的 QQQ.json', () => {
  it('能读出结论或过期，绝不把抓取当日的盘中价当收盘', () => {
    const raw = JSON.parse(readFileSync(resolve(__dirname, '../../../public/data/portfolio-prices/QQQ.json'), 'utf8')) as {
      dates: string[]; fetchedAt: string
    }
    const fetched = nyClock(new Date(raw.fetchedAt))
    const r = evaluateQqqRisk(raw, new Date(new Date(raw.fetchedAt).getTime() + 3600_000))
    expect(r.status).toBe('ready')
    if (r.status !== 'ready') return
    const last = raw.dates[raw.dates.length - 1]
    const intraday = last === fetched.date && fetched.minutes < 16 * 60
    expect(r.reading.droppedIntraday).toBe(intraday)
    expect(r.reading.date).toBe(intraday ? raw.dates[raw.dates.length - 2] : last)
  })
})
