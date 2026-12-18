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

  it('创新药出海：授权交易、政策节点和大药企收购命中，大药企自家新药获批和财报不算', () => {
    expect(matchThemes(item('中国小核酸，全球BD之王'))).toContain('biotech-global')
    expect(matchThemes(item('布局罕见肥胖症，阿斯利康签署最终协议，拟以最高112亿美元收购Rhythm'))).toContain('biotech-global')
    expect(matchThemes(item('美国公布首批生物安全法关注企业名单'))).toContain('biotech-global')
    expect(matchThemes(item('药明生物股价大跌'))).toContain('biotech-global')
    expect(matchThemes(item('辉瑞重申2026财年指引，并提供2027财年指引'))).not.toContain('biotech-global')
    expect(matchThemes(item('新一代“减肥神药”获批！诺和诺德要与礼来再争一次'))).not.toContain('biotech-global')
    expect(matchThemes(item('礼来与英伟达合作建设AI超算'))).not.toContain('biotech-global')
  })

  it('其他五个题材补的词：模型与存储、FSD 与 L4、多癌早筛、零部件、对华芯片', () => {
    expect(matchThemes(item('谷歌发布新一代AI决策模型Gemini Decision 2'))).toContain('ai')
    expect(matchThemes(item('大摩：美光HBM明年初涨价或近100%'))).toContain('ai')
    expect(matchThemes(item('甲骨文财季云收入增长80%，上调全年收入指引'))).toContain('ai')
    expect(matchThemes(item('特斯拉：欧盟国家已投票批准在全欧洲推广FSD。'))).toContain('adas')
    expect(matchThemes(item('东风集团自研首款L4级产品定档2027年底'))).toContain('adas')
    expect(matchThemes(item('一次抽血筛查100种癌症！全球首款获批FDA'))).toContain('oncology')
    expect(matchThemes(item('恒立液压丝杠获海外大单'))).toContain('robotics')
    expect(matchThemes(item('特朗普：美国愿向中国出口更多芯片'))).toContain('cn-semis')
    expect(matchThemes(item('华为营收有望首破万亿，昇腾发货超百万'))).toContain('cn-semis')
  })

  it('补词不放宽到泛词：单独的 AI、资本开支、海外芯片新闻不挂题材', () => {
    expect(matchThemes(item('央视新闻：既要AI跑得快，又要饭碗端得稳'))).not.toContain('ai')
    expect(matchThemes(item('埃克森美孚下调明年资本开支'))).not.toContain('ai')
    expect(matchThemes(item('小鹏分拆芯片业务，瞄准整车之外的生意'))).not.toContain('cn-semis')
    expect(matchThemes(item('SpaceX联手博通研发AI芯片？马斯克否认'))).not.toContain('cn-semis')
  })

  it('括号里是业务名的公司不拆成母公司名，避免「百度」把所有百度新闻挂到智能驾驶', () => {
    expect(THEME_TERMS.adas).not.toContain('百度')
    expect(matchThemes(item('百度发布文心大模型新版本'))).not.toContain('adas')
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
