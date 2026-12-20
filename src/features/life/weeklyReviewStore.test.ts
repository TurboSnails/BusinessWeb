// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import {
  STORAGE_KEY,
  TEXT_LIMIT,
  clearWeeklyReview,
  exportText,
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
  feedback: '没有',
  next: '做下一件事',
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
      fields: { delivered: 'a', hours: 8, feedback: '没有', next: '下一步', status: 'adjust' },
    })
    expect(normalizeDraft({ delivered: '', hours: '', feedback: '', next: '', status: null })).toEqual({
      ok: true,
      fields: { delivered: '', hours: null, feedback: '', next: '', status: null },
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
      counts: { continue: 1, adjust: 1, pause: 0, unset: 1 },
      latestNext: '第三周',
    })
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
