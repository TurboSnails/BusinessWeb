import { describe, expect, it } from 'vitest'
import { autoDcfExclusion } from './participation'

const auto = (price: number, extra = {}) => autoDcfExclusion({ price, current: 100, mos: price / 100 - 1, source: 'auto', credibility: 'high', ...extra })

describe('autoDcfExclusion', () => {
  it('两侧边界对称：恰好 0.5 倍与 2 倍仍参与，越过即不参与', () => {
    expect(auto(50)).toBeNull()
    expect(auto(200)).toBeNull()
    expect(auto(49.9)?.reason).toContain('低于 0.5 倍')
    expect(auto(200.1)?.reason).toContain('高于 2 倍')
    expect(auto(100)).toBeNull()
  })
  it('低可信度、缺现价不参与；没有合理价不归这里管', () => {
    expect(auto(100, { credibility: 'low' })?.short).toBe('模型可信度低')
    expect(auto(100, { current: null })?.short).toBe('缺少现价')
    expect(autoDcfExclusion({ price: null, mos: null, status: 'financial' })).toBeNull()
    expect(autoDcfExclusion(undefined)).toBeNull()
  })
  it('本人保存的 DCF 不受偏离限制', () => {
    expect(auto(10, { source: 'mine' })).toBeNull()
  })
})
