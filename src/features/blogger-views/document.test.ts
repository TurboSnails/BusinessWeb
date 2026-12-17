import { describe, expect, it } from 'vitest'
import { BLOGGER_VIEWS } from '../../data/bloggerViews'
import { groupOf, parseBloggerDocument } from './document'

describe('博主稿分章', () => {
  it.each(BLOGGER_VIEWS.map(v => [v.slug, v.markdown] as const))('%s：说明加各章按原顺序拼回整份正文，一字不改', (_slug, markdown) => {
    const doc = parseBloggerDocument(markdown)
    expect(doc.chapters.length).toBeGreaterThan(10)
    expect(doc.preamble + doc.chapters.map(c => c.html).join('')).toBe(doc.html)
    doc.chapters.forEach((c, i) => {
      expect(c.id).toBe(`blogger-view-section-${i + 1}`)
      expect(c.html.startsWith(`<h2 id="${c.id}">`)).toBe(true)
      for (const item of c.items) expect(c.html).toContain(`id="${item.id}"`)
    })
    // 三组都有章节，且按 总览 → 原文主题 → 反证与复盘 的顺序出现
    const order = doc.chapters.map(c => c.group)
    expect(order[0]).toBe('overview')
    expect(order[order.length - 1]).toBe('review')
    expect(new Set(order)).toEqual(new Set(['overview', 'topics', 'review']))
    expect(order.join()).toBe([...order].sort((a, b) => ['overview', 'topics', 'review'].indexOf(a) - ['overview', 'topics', 'review'].indexOf(b)).join())
  })

  it('分组按标题关键字', () => {
    expect(groupOf('总体框架')).toBe('overview')
    expect(groupOf('90 条思路速览')).toBe('overview')
    expect(groupOf('十三、思路之间的矛盾：哪些有区分，哪些仍未解决')).toBe('review')
    expect(groupOf('十四、总评与建议保留的部分')).toBe('review')
    expect(groupOf('一、环境、复盘与主线识别')).toBe('topics')
  })
})
