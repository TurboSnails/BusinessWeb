import { describe, expect, it } from 'vitest'
import { avatarInitial, masterProfile, shortName, VALUE_PROFILES } from './profiles'

const TWELVE: [string, string][] = [
  ['buffett', '沃伦·巴菲特'], ['duan-yongping', '段永平'], ['li-lu', '李录'], ['ackman', '比尔·阿克曼'],
  ['akre', '查克·阿克雷'], ['terry-smith', '特里·史密斯'], ['druckenmiller', '斯坦利·德鲁肯米勒'], ['dalio', '瑞·达利欧'],
  ['marks', '霍华德·马克斯'], ['tudor-jones', '保罗·都铎·琼斯'], ['soros', '乔治·索罗斯'], ['grantham', '杰里米·格兰瑟姆'],
]

describe('masterProfile', () => {
  it('12 位都有一句话风格与依据；宏观组取研究页的 oneLiner', () => {
    for (const [slug, name] of TWELVE) {
      const p = masterProfile(slug, name)
      expect(p.oneLiner, slug).toBeTruthy()
      expect(p.basis, slug).toBeTruthy()
    }
    expect(masterProfile('druckenmiller', '斯坦利·德鲁肯米勒').oneLiner).toMatch(/^盯住央行和流动性/)
    expect(masterProfile('druckenmiller', '斯坦利·德鲁肯米勒').role).toBe('宏观交易：流动性、信用与趋势')
  })

  it('价值组的句子不写业绩数字', () => {
    for (const p of Object.values(VALUE_PROFILES)) {
      expect(p.oneLiner).not.toMatch(/\d+(\.\d+)?\s*%|年化|倍/)
    }
  })

  it('头像取姓氏首字，切换条用短名', () => {
    expect(avatarInitial('buffett', '沃伦·巴菲特')).toBe('巴')
    expect(avatarInitial('duan-yongping', '段永平')).toBe('段')
    expect(avatarInitial('tudor-jones', '保罗·都铎·琼斯')).toBe('都')
    expect(shortName('druckenmiller', '斯坦利·德鲁肯米勒')).toBe('德鲁肯米勒')
    expect(shortName('tudor-jones', '保罗·都铎·琼斯')).toBe('都铎·琼斯')
  })
})
