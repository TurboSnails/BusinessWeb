import { describe, expect, it } from 'vitest'
import { fromLegacyKey } from '../../../scripts/lib/security-id.mjs'
import { candidateIdentity, candidateSecurityId, canonicalCandidateCode, findCandidate, identityOfRef, lookupByResearchKey, researchKeysOf, sameCandidate } from './identity'

describe('候选身份 = 证券主数据主键', () => {
  it('us / ndx / adr 都是 US.*，港股补零，A 股按交易所', () => {
    expect(candidateSecurityId('us', 'NVDA')).toBe('US.NVDA')
    expect(candidateSecurityId('ndx', 'NVDA')).toBe('US.NVDA')
    expect(candidateSecurityId('adr', 'ARM')).toBe('US.ARM')
    expect(candidateSecurityId('us', 'BRK.B')).toBe('US.BRK-B')
    expect(candidateSecurityId('hk', '700')).toBe('HK.00700')
    expect(candidateSecurityId('hk', '0700.HK')).toBe('HK.00700')
    expect(candidateSecurityId('cn', '600519')).toBe('CN.SH.600519')
    expect(candidateSecurityId('cn', '000001')).toBe('CN.SZ.000001')
  })
  it('与 scripts/lib/security-id.mjs 的 fromLegacyKey 一致（同一份规则，不另写）', () => {
    for (const key of ['us:NVDA', 'ndx:HONA', 'adr:PDD', 'us:BRK.B', 'hk:700', 'hk:00700', 'hk:9988', 'cn:600519', 'cn:300750', 'cn:920001', 'cn:000001']) {
      const [market, code] = key.split(':')
      expect(candidateSecurityId(market, code)).toBe(fromLegacyKey(key)?.id)
    }
  })
  it('不能识别的代码保留原写法作身份，不与主键相撞', () => {
    expect(candidateSecurityId('cn', '12345')).toBeNull()
    expect(candidateSecurityId('adr', '^GSPC')).toBeNull()
    expect(candidateSecurityId('jp', '7203')).toBeNull()
    expect(candidateIdentity({ market: 'cn', code: '12345' })).toBe('cn:12345')
    expect(candidateIdentity({ market: 'adr', code: '^GSPC' })).toBe('adr:^GSPC')
    expect(canonicalCandidateCode('cn', '12345')).toBe('12345')
  })
  it('规范代码：港股 5 位、美股类别股用点号', () => {
    expect(canonicalCandidateCode('hk', '700')).toBe('00700')
    expect(canonicalCandidateCode('us', 'brk-b')).toBe('BRK.B')
    expect(canonicalCandidateCode('ndx', 'nvda')).toBe('NVDA')
    expect(canonicalCandidateCode('cn', '600519')).toBe('600519')
  })
  it('旧写法 market:code 与主键都能找到同一条（「我的计划」candidateRef 仍按旧写法存）', () => {
    const list = [{ market: 'us' as const, code: 'NVDA' }, { market: 'hk' as const, code: '00700' }]
    expect(findCandidate(list, 'ndx:NVDA')).toBe(list[0])
    expect(findCandidate(list, { market: 'adr', code: 'NVDA' })).toBe(list[0])
    expect(findCandidate(list, 'US.NVDA')).toBe(list[0])
    expect(findCandidate(list, 'hk:700')).toBe(list[1])
    expect(findCandidate(list, 'cn:600519')).toBeUndefined()
    expect(findCandidate(list, null)).toBeUndefined()
    expect(identityOfRef('nonsense')).toBeNull()
    expect(sameCandidate({ market: 'us', code: 'BRK.B' }, { market: 'ndx', code: 'BRK-B' })).toBe(true)
  })
  it('研究池旧键：规范代码 + 美股另外两个分组', () => {
    expect(researchKeysOf({ market: 'ndx', code: 'ARM' })).toEqual(['ndx:ARM', 'us:ARM', 'adr:ARM'])
    expect(researchKeysOf({ market: 'hk', code: '700' })).toEqual(['hk:700', 'hk:00700'])
    expect(researchKeysOf({ market: 'hk', code: '00700' })).toEqual(['hk:00700'])
  })
  it('lookupByResearchKey：条目分组与研究池不同、港股旧写法都能取到', () => {
    const map = new Map([['adr:ARM', '公司ARM'], ['hk:00700', '腾讯']])
    expect(lookupByResearchKey(map, { market: 'ndx', code: 'ARM' })).toBe('公司ARM')
    expect(lookupByResearchKey(map, { market: 'hk', code: '700' })).toBe('腾讯')
    expect(lookupByResearchKey(undefined, { market: 'us', code: 'NVDA' })).toBeUndefined()
  })
  // 类别股在证券主数据是两条主键（related.share-class），identity 只认代码规则、不读主数据，故不归并
  it('类别股 GOOG/GOOGL、FOX/FOXA、NWS/NWSA 各是不同证券身份', () => {
    expect(candidateSecurityId('us', 'GOOG')).toBe('US.GOOG')
    expect(candidateSecurityId('us', 'GOOGL')).toBe('US.GOOGL')
    expect(sameCandidate({ market: 'us', code: 'GOOG' }, { market: 'us', code: 'GOOGL' })).toBe(false)
    expect(sameCandidate({ market: 'us', code: 'FOX' }, { market: 'us', code: 'FOXA' })).toBe(false)
    expect(sameCandidate({ market: 'us', code: 'NWS' }, { market: 'us', code: 'NWSA' })).toBe(false)
    expect(findCandidate([{ market: 'us', code: 'GOOGL' }], 'us:GOOG')).toBeUndefined()
  })
})
