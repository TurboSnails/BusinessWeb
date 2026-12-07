import { describe, expect, it } from 'vitest'
import { isRatedUp, parseRating, ratingConflict, ratingGroup, ratingTone } from './rating'
import { ratingBucket } from '../signals/ratingBucket'
import { toneOf } from '../../data/notionNotes'
import { parseCompanyRatings, themeResearchCode } from './companyRatings'

describe('parseRating', () => {
  it('按开头用语归档，括号里的修饰不改档位', () => {
    expect(parseRating('回避').level).toBe('avoid')
    expect(parseRating('暂不考虑').level).toBe('avoid')
    expect(parseRating('优先跟踪').level).toBe('priority')
    expect(parseRating('条件关注（战术仓位，非核心底仓）').level).toBe('conditional')
    expect(parseRating('逢低增持').level).toBe('conditional')
    expect(parseRating('观察（不回避周期）').level).toBe('watch')
    expect(parseRating('未估值（数据不足）').level).toBe('unrated')
    expect(parseRating('等待证据').level).toBe('watch')
    expect(parseRating('观察／等待估值证据').level).toBe('watch')
  })

  it('谨慎修饰单独标记，回避不再叠加', () => {
    expect(parseRating('高位观察').caution).toBe(true)
    expect(parseRating('观察（周期高点，不追）').caution).toBe(true)
    expect(parseRating('高质量不追价').caution).toBe(true)
    expect(parseRating('观察（周期复苏已被定价）').caution).toBe(false)
    expect(parseRating('回避（高位）').caution).toBe(false)
  })
})

describe('派生口径一致', () => {
  it('ratingBucket 沿用中文五档', () => {
    expect(ratingBucket('首选')).toBe('优先关注')
    expect(ratingBucket('优先观察')).toBe('条件关注')
    expect(ratingBucket('中性观察')).toBe('观察')
    expect(ratingBucket('暂缓')).toBe('回避')
    expect(ratingBucket('未估值（数据不足）')).toBe('未估值')
  })

  it('财报前瞻与公司页颜色来自同一判断', () => {
    const cases: [string, string, string][] = [
      ['回避', 'bad', 'red'],
      ['高风险观察', 'warn', 'orange'],
      ['条件关注', 'good', 'green'],
      ['观察', 'watch', 'blue'],
      ['未估值（数据不足）', 'none', 'gray'],
    ]
    for (const [label, tone, color] of cases) {
      expect(ratingTone(label)).toBe(tone)
      expect(toneOf(label)).toBe(color)
    }
    expect(ratingTone(null)).toBe('none')
  })

  it('isRatedUp：条件关注及以上', () => {
    expect(isRatedUp('优先跟踪')).toBe(true)
    expect(isRatedUp('条件关注（好公司，当前价赔率不足）')).toBe(true)
    expect(isRatedUp('中性观察')).toBe(false)
    expect(isRatedUp(undefined)).toBe(false)
  })
})

describe('ratingConflict', () => {
  it('一边回避、一边观察及以上才算冲突，以公司库为准', () => {
    const c = ratingConflict('回避', '观察／等待估值证据')
    expect(c?.primary.level).toBe('avoid')
    expect(c?.message).toContain('以公司库为准')
    expect(ratingConflict('观察', '回避')).not.toBeNull()
    expect(ratingConflict('观察', '条件关注')).toBeNull()
    expect(ratingConflict('回避', '暂不考虑')).toBeNull()
    expect(ratingConflict('未估值（数据不足）', '回避')).toBeNull()
    expect(ratingConflict(undefined, '观察')).toBeNull()
    expect(ratingConflict('回避', undefined)).toBeNull()
    expect(ratingConflict('回避', '  ')).toBeNull()
    expect(ratingConflict('', '回避')).toBeNull()
  })
})

describe('companyRatings', () => {
  it('company-refs items → market:code 评级', () => {
    const m = parseCompanyRatings({ version: 1, items: { 'cn:000723': { n: '美锦能源', r: '回避' }, 'us:X': { n: 'X', r: '' } } })
    expect(m?.get('cn:000723')).toBe('回避')
    expect(m?.has('us:X')).toBe(false)
    expect(parseCompanyRatings({ items: [] })).toBeNull()
  })

  it('港股代码换成主题研究写法', () => {
    expect(themeResearchCode('hk', '00700')).toBe('0700.HK')
    expect(themeResearchCode('hk', '09988')).toBe('9988.HK')
    expect(themeResearchCode('cn', '000723')).toBe('000723')
  })
})

describe('ratingGroup', () => {
  it('中线题材里的评级写法都归到读者能区分的组', () => {
    const cases: [string, string][] = [
      ['持有', 'hold'], ['观察（优先重估）', 'conditional'], ['条件关注', 'conditional'],
      ['高质量不追价', 'pricey'], ['不追价（周期顶部定价风险）', 'pricey'],
      ['高风险观察', 'risky'], ['高风险观察（12-07 解禁 39.55%）', 'risky'],
      ['观察', 'watch'], ['事件观察（不估值）', 'watch'], ['只作参考', 'watch'], ['等待证据', 'watch'],
      ['回避', 'avoid'], ['回避（同一家公司，买 H 股）', 'avoid'], ['观察（A 股 688347 回避）', 'watch'],
      ['H 股：条件关注；A 股：不追价', 'conditional'], ['优先关注', 'priority'], ['未估值', 'unrated'],
    ]
    for (const [raw, group] of cases) expect([raw, ratingGroup(raw)]).toEqual([raw, group])
  })

  it('不改原档位：持有仍是观察档，提醒邮件口径不变', () => {
    expect(parseRating('持有').level).toBe('watch')
    expect(isRatedUp('持有')).toBe(false)
  })
})
