import { describe, expect, it } from 'vitest'
import { parseThreeMarketVotes } from './threeMarketVotes'
import { threeMarketVotesFixture } from './threeMarketVotes.fixture'
import { threeMarketVotesHintText } from './ThreeMarketVotesHint'

describe('threeMarketVotesHintText', () => {
  it('两地各一句、注明研究规则与不改美股档位', () => {
    const text = threeMarketVotesHintText(parseThreeMarketVotes(threeMarketVotesFixture()))
    expect(text).toMatch(/^A 股 \/ 港股研究读数（\d{4} 年 \d+ 月(预估|月末)）：/)
    expect(text).toContain('A股')
    expect(text).toContain('港股')
    expect(text).toContain('L-117')
    expect(text).toContain('不改美股档位')
  })
})
