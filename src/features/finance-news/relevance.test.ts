import { describe, expect, it } from 'vitest'
import fixture from './__fixtures__/week.sample.json'
import { parseFinanceNews } from './parse'
import { MID_TERM_THEMES } from '../../data/midTermThemes'
import { matchOwner, matchThemes, ownerAliases, THEME_TERMS } from './relevance'
import type { NewsItem } from './types'

function item(title: string, symbols: string[] = [], excerpt: string | null = null): NewsItem {
  return {
    id: title, kind: 'article', title, excerpt, url: 'https://example.com', publishedAt: '2026-12-18T00:00:00Z',
    day: '2026-12-18', category: 'other', markets: [], assets: [], symbols, important: false, unverified: false, soft: false,
    pageviews: null, eventId: title,
  }
}

describe('题材与作者组合匹配', () => {
  it('英文公司名和带边界的代码命中作者组合', () => {
    expect(matchOwner(item('Microsoft (MSFT) beats'))).toContain('MSFT')
    expect(matchOwner(item('GOOGLE increases cloud investment'))).toContain('GOOG')
    expect(matchOwner(item('台积电扩产', ['TSM']))).toContain('TSM')
  })

  it('Review Focus 3：短代码、英文词片段和中文负语境不会误报', () => {
    expect(matchOwner(item('GOOGL rises'))).not.toContain('GOOG')
    expect(matchOwner(item('MSFTX rises'))).not.toContain('MSFT')
    expect(matchThemes(item('AIGC 应用'))).not.toContain('ai')
    expect(matchOwner(item('白银时代'))).not.toContain('SLV')
    expect(matchOwner(item('白银市公布经济数据'))).not.toContain('SLV')
    expect(matchOwner(item('白银价格创新高'))).toContain('SLV')
  })

  it('题材匹配使用有区分度的词组和源站代码', () => {
    expect(matchThemes(item('Natera 推出新一代 ctDNA 检测'))).toContain('oncology')
    expect(matchThemes(item('数据中心 GPU 需求增长'))).toContain('ai')
    expect(matchThemes(item('某公司公告', ['TSM']))).toContain('ai')
  })

  it('跨题材公司和只作参考公司不会把新闻误挂到题材', () => {
    expect(matchThemes(item('英伟达股价大涨12%'))).not.toContain('adas')
    expect(matchThemes(item('某公司公告', ['NVDA']))).not.toContain('adas')
    expect(matchThemes(item('地平线发布新一代智驾芯片'))).toContain('adas')
    expect(matchThemes(item('诺和诺德新一代减肥针获美批准', [], '该药已获美国FDA批准'))).not.toContain('biotech-global')
  })

  it('题材公司名只在标题里才算命中，摘录里顺带提到不算', () => {
    expect(MID_TERM_THEMES.find(theme => theme.id === 'robotics')!.companies.some(c => c.name === 'Symbotic')).toBe(true)
    expect(THEME_TERMS.robotics).toContain('Symbotic')
    expect(matchThemes(item('Symbotic发布年度业绩'))).toContain('robotics')
    expect(matchThemes(item('美股收盘：纳指涨1.2%', [], '个股方面，Symbotic涨8%'))).not.toContain('robotics')
  })

  it('解析时预计算的匹配表与直接匹配结果一致', () => {
    const view = parseFinanceNews(fixture)
    expect(view.relevanceById.size).toBe(view.items.length)
    for (const entry of view.items) {
      expect(view.relevanceById.get(entry.id)).toEqual({ themes: matchThemes(entry), owner: matchOwner(entry) })
    }
    expect(ownerAliases()).toBe(ownerAliases())
  })
})
