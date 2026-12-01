import { describe, expect, it } from 'vitest'
import { buildCandidateNames, candidateName, candidateOptionText } from './candidateNames'

// 虚构公司库条目（ZZ 开头的代码不对应真实公司）
const names = buildCandidateNames([
  { c: 'ZZAA', n: '样例甲', m: 'us' },
  { c: 'ZZBB', n: '样例乙', m: 'ndx' },
  { c: '09999', n: '样例港股', m: 'hk' },
  { c: '600000', n: '样例A股', m: 'cn' },
  { c: 'ZZCC', n: 'ZZCC', m: 'adr' },
  { c: 'ZZEMPTY', n: ' ', m: 'us' },
])

describe('candidateNames', () => {
  it('按候选身份查：美股三个分组互通，港股 4 位 / 5 位写法都对得上', () => {
    expect(candidateName(names, { market: 'ndx', code: 'ZZAA' })).toBe('样例甲')
    expect(candidateName(names, { market: 'us', code: 'ZZBB' })).toBe('样例乙')
    expect(candidateName(names, { market: 'hk', code: '9999' })).toBe('样例港股')
    expect(candidateName(names, { market: 'cn', code: '600000' })).toBe('样例A股')
    expect(candidateName(names, { market: 'us', code: 'ZZEMPTY' })).toBeNull()
    expect(candidateName(null, { market: 'us', code: 'ZZAA' })).toBeNull()
  })

  it('选项文字：市场 + 代码 + 名称；没载入或名称就是代码时只显示代码', () => {
    expect(candidateOptionText({ market: 'us', code: 'ZZAA' }, names)).toBe('标普500 ZZAA 样例甲')
    expect(candidateOptionText({ market: 'hk', code: '09999' }, names)).toBe('港股 09999 样例港股')
    expect(candidateOptionText({ market: 'adr', code: 'ZZCC' }, names)).toBe('美股非标普 ZZCC')
    expect(candidateOptionText({ market: 'us', code: 'ZZAA' })).toBe('标普500 ZZAA')
  })
})
