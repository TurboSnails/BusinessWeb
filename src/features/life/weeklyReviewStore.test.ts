// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import {
  STORAGE_KEY,
  TEXT_LIMIT,
  clearWeeklyReview,
  askText,
  daysBetween,
  exportText,
  lastTalk,
  monthSummary,
  normalizeDraft,
  readWeeklyReview,
  saveWeek,
  weekStart,
  writeWeeklyReview,
  type WeekRecord,
} from './weeklyReviewStore'

afterEach(() => { localStorage.clear() })

const rec = (patch: Partial<WeekRecord> = {}): WeekRecord => ({
  delivered: '交付',
  hours: 8,
  talked: null,
  paid: null,
  talkedOn: '',
  feedback: '没有',
  wrong: '',
  next: '做下一件事',
  stop: '',
  status: 'continue',
  savedAt: '2026-12-20T12:00:00.000Z',
  ...patch,
})

describe('weekStart', () => {
  it('周一就是当天', () => {
    expect(weekStart('2026-12-21')).toBe('2026-12-21')
  })

  it('周日算上一周', () => {
    expect(weekStart('2026-12-20')).toBe('2026-12-14')
  })

  it('跨年：2027-01-03 周日属于 2026-12-28 那一周', () => {
    expect(weekStart('2027-01-03')).toBe('2026-12-28')
    expect(weekStart('2027-01-04')).toBe('2027-01-04')
    expect(weekStart('2026-01-01')).toBe('2025-12-29')
  })
})

describe('read / write', () => {
  it('坏 JSON 返回空并标 broken，保存不覆盖', () => {
    localStorage.setItem(STORAGE_KEY, '{')
    const read = readWeeklyReview()
    expect(read.broken).toBe(true)
    expect(read.store.weeks).toEqual({})
    const saved = saveWeek('2026-12-21', { delivered: 'x', hours: 1, feedback: '', next: '', status: 'continue' })
    expect(saved.ok).toBe(false)
    expect(writeWeeklyReview({ version: 1, weeks: {} })).toBe(false)
    expect(localStorage.getItem(STORAGE_KEY)).toBe('{')
  })

  it('清空重来才会覆盖坏数据', () => {
    localStorage.setItem(STORAGE_KEY, '{bad')
    expect(clearWeeklyReview()).toBe(true)
    expect(readWeeklyReview()).toEqual({ broken: false, store: { version: 1, weeks: {} } })
  })

  it('字段 trim，超长或用时越界拒绝', () => {
    expect(normalizeDraft({ delivered: '  a  ', hours: '8', feedback: ' 没有 ', next: ' 下一步 ', status: 'adjust' })).toEqual({
      ok: true,
      fields: { delivered: 'a', hours: 8, talked: null, paid: null, talkedOn: '', feedback: '没有', wrong: '', next: '下一步', stop: '', status: 'adjust' },
    })
    expect(normalizeDraft({ delivered: '', hours: '', feedback: '', next: '', status: null })).toEqual({
      ok: true,
      fields: { delivered: '', hours: null, talked: null, paid: null, talkedOn: '', feedback: '', wrong: '', next: '', stop: '', status: null },
    })
    expect(normalizeDraft({ delivered: '', hours: 0, feedback: '', next: '', status: 'pause' }).ok).toBe(true)
    expect(normalizeDraft({ delivered: '', hours: 80, feedback: '', next: '', status: 'pause' }).ok).toBe(true)
    expect(normalizeDraft({ delivered: '', hours: 80.1, feedback: '', next: '', status: null }).ok).toBe(false)
    expect(normalizeDraft({ delivered: '', hours: -1, feedback: '', next: '', status: null }).ok).toBe(false)
    expect(normalizeDraft({ delivered: '字'.repeat(TEXT_LIMIT + 1), hours: null, feedback: '', next: '', status: null }).ok).toBe(false)
  })

  it('按周一写入，重新读取仍在', () => {
    const saved = saveWeek('2026-12-20', {
      delivered: '  片子  ',
      hours: '9',
      feedback: ' 没有 ',
      next: ' 发一版 ',
      status: 'continue',
    }, new Date('2026-12-20T08:05:00'))
    expect(saved.ok).toBe(true)
    const read = readWeeklyReview()
    expect(read.broken).toBe(false)
    expect(read.store.weeks['2026-12-14']).toMatchObject({
      delivered: '片子',
      hours: 9,
      feedback: '没有',
      next: '发一版',
      status: 'continue',
    })
  })
})

describe('monthSummary', () => {
  it('只统计该月周一，合计用时、结论和最近一条下周动作', () => {
    const weeks = {
      '2026-11-30': rec({ hours: 4, status: 'pause', next: '十一月' }),
      '2026-12-07': rec({ hours: 8, status: 'continue', next: '第一周' }),
      '2026-12-14': rec({ hours: null, status: 'adjust', next: '第二周' }),
      '2026-12-21': rec({ hours: 6.5, status: null, next: '第三周' }),
      '2027-01-04': rec({ hours: 10, status: 'continue', next: '一月' }),
    }
    expect(monthSummary(weeks, '2026-12')).toEqual({
      weekCount: 3,
      totalHours: 14.5,
      talked: 0,
      paid: 0,
      talkedBlank: 3,
      paidBlank: 3,
      counts: { continue: 1, adjust: 1, pause: 0, unset: 1 },
      latestNext: '第三周',
    })
  })
})

describe('2026-12-30 新加的四栏', () => {
  const old = { delivered: '旧', hours: 7, feedback: '没有', next: '发出去', status: 'continue', savedAt: '2026-12-20T12:00:00.000Z' }

  it('以前的记录没有这四栏，照样读得出来，再保存也不丢', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, weeks: { '2026-12-14': old } }))
    const read = readWeeklyReview()
    expect(read.broken).toBe(false)
    expect(read.store.weeks['2026-12-14']).toEqual({ ...old, talked: null, paid: null, talkedOn: '', wrong: '', stop: '' })
    const saved = saveWeek('2026-12-30', { delivered: '', hours: '', talked: '2', paid: 0, talkedOn: '2026-12-29', feedback: '', wrong: ' 以为有人要 ', next: '', stop: ' 没人回 ', status: null })
    expect(saved.ok).toBe(true)
    const weeks = readWeeklyReview().store.weeks
    expect(weeks['2026-12-14'].next).toBe('发出去')
    expect(weeks['2026-12-28']).toMatchObject({ talked: 2, paid: 0, talkedOn: '2026-12-29', wrong: '以为有人要', stop: '没人回' })
  })

  it('人数只收 0–99 的整数；存进来的坏值按损坏处理，不悄悄改掉', () => {
    const base = { delivered: '', hours: '', feedback: '', next: '', status: null }
    for (const talked of ['-1', '1.5', '100', 'abc']) expect(normalizeDraft({ ...base, talked }).ok).toBe(false)
    expect(normalizeDraft({ ...base, talked: '0', paid: '' })).toMatchObject({ ok: true, fields: { talked: 0, paid: null } })
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, weeks: { '2026-12-14': { ...old, talked: 1.5 } } }))
    expect(readWeeklyReview().broken).toBe(true)
  })

  it('多久没说上话：按写明的那天算，不按那周的周日算', () => {
    expect(lastTalk({ '2026-12-28': rec({ talked: 0 }), '2027-01-04': rec() })).toBeNull()
    expect(lastTalk({ '2026-12-28': rec({ talked: 1, talkedOn: '2026-12-28' }), '2027-01-04': rec({ talked: 0 }) })).toBe('2026-12-28')
    // 补记项目开始以前的，不拿来算，免得刚开始就说已经很久没聊
    expect(lastTalk({ '2026-12-14': rec({ talked: 1, talkedOn: '2026-12-15' }) }, '2026-12-28')).toBeNull()
    // 周一回的话，两周后的周一就是 14 天
    expect(daysBetween('2026-12-28', '2027-01-10')).toBe(13)
    expect(daysBetween('2026-12-28', '2027-01-11')).toBe(14)
  })

  it('传了打开时的保存时间就核对：别处改过便不覆盖；不传照旧能存', () => {
    const base = { hours: '', feedback: '', next: '', status: null }
    const first = saveWeek('2027-01-04', { ...base, delivered: '甲', base: '' }, new Date('2027-01-04T01:00:00Z'))
    expect(first.ok).toBe(true)
    expect(saveWeek('2027-01-04', { ...base, delivered: '乙', base: '' })).toMatchObject({ ok: false, conflict: '2027-01-04T01:00:00.000Z' })
    expect(readWeeklyReview().store.weeks['2027-01-04'].delivered).toBe('甲')
    expect(saveWeek('2027-01-04', { ...base, delivered: '乙', base: '2027-01-04T01:00:00.000Z' }).ok).toBe(true)
    expect(saveWeek('2027-01-04', { ...base, delivered: '丙' }).ok).toBe(true)
  })

  it('写了人数就要写日期，日期要落在那一周里；这样不会拿上周的日期算这周的付款', () => {
    const base = { delivered: '', hours: '', feedback: '', next: '', status: null }
    for (const draft of [{ paid: 1 }, { talked: 2 }, { talkedOn: '2027-01-05' }, { talked: 0, talkedOn: '2027-01-05' }]) {
      expect(saveWeek('2027-01-04', { ...base, ...draft }).ok).toBe(false)
    }
    for (const talkedOn of ['2027-01-03', '2027-01-11', '2026-02-30', '昨天']) {
      expect(saveWeek('2027-01-04', { ...base, paid: 1, talkedOn }).ok).toBe(false)
    }
    expect(readWeeklyReview().store.weeks).toEqual({})
    expect(saveWeek('2027-01-04', { ...base, paid: 1, talkedOn: '2027-01-10' }).ok).toBe(true)
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, weeks: { '2026-12-14': { ...old, talkedOn: '2026-13-01' } } }))
    expect(readWeeklyReview().broken).toBe(true)
  })

  it('本月小结加总人次，并说明有几周没填', () => {
    expect(monthSummary({ '2026-12-07': rec({ talked: 2, paid: 1 }), '2026-12-14': rec() }, '2026-12')).toMatchObject({ talked: 2, paid: 1, talkedBlank: 1, paidBlank: 1 })
  })

  it('贴给 AI 的文字只有这一周，写明由本人拍板', () => {
    const text = askText('2026-12-28', rec({ talked: 1, stop: '没人回' }))
    expect(text).toMatch(/^挖商机，做这周的复盘/)
    expect(text).toContain('做不做由我定')
    expect(text).toContain('和可能的客户说上话：1 个人')
    expect(text).toContain('看到什么就停：没人回')
    expect(text.match(/^## /gm)).toHaveLength(1)
  })
})

describe('exportText', () => {
  it('按周倒序输出 Markdown', () => {
    const text = exportText({
      '2026-12-07': rec({ delivered: '早', next: 'A' }),
      '2026-12-14': rec({ delivered: '晚', hours: null, status: 'pause', next: 'B' }),
    })
    expect(text.startsWith('# 本周复盘')).toBe(true)
    expect(text.indexOf('## 2026-12-14')).toBeLessThan(text.indexOf('## 2026-12-07'))
    expect(text).toContain('本周交付：晚')
    expect(text).toContain('实际用时：未记')
    expect(text).toContain('这周结论：暂停')
  })
})
