import { describe, expect, it } from 'vitest'
import coreReview from './coreReview.json'
import { decisionPlain } from './decisionPlain'

describe('固态电池旧结论的大白话', () => {
  it('每一种旧结论都有对应的说法，不再出现「竞选」「晋级」', () => {
    for (const { decision, name } of coreReview.outcomes) {
      expect(decisionPlain(decision), name).not.toBe(decision)
      expect(decisionPlain(decision), name).not.toMatch(/竞选|晋级|核心|主体/)
    }
  })
})
