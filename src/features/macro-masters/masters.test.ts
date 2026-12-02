import { describe, expect, it } from 'vitest'
import { MASTER_ARTICLES, renderMasterArticleMarkdown } from './articles'
import { MASTERS, indicatorCoverage, masterBySlug } from './masters'
import { READING_LABELS, READING_THEMES } from './readings'
import type { ReadingKey } from './types'

const ORDER = ['druckenmiller', 'dalio', 'marks', 'tudor-jones', 'zweig', 'grantham', 'soros', 'templeton', 'kostolany'] as const

function indicator(slug: string, name: string) {
  const value = masterBySlug(slug)?.indicators.find(item => item.name === name)
  expect(value).toBeDefined()
  return value!
}

describe('MASTERS', () => {
  it('按约定顺序收录九位大师且 slug 唯一', () => {
    expect(MASTERS.map(master => master.slug)).toEqual(ORDER)
    expect(new Set(MASTERS.map(master => master.slug)).size).toBe(9)
    expect(MASTERS.map(master => masterBySlug(master.slug)?.slug)).toEqual(ORDER)
    expect(masterBySlug('missing')).toBeUndefined()
    expect(masterBySlug(undefined)).toBeUndefined()
  })

  it('每位大师都有完整摘要、3–5 条核心思路和至少一项指标', () => {
    for (const master of MASTERS) {
      expect(master.name.trim()).not.toBe('')
      expect(master.nameEn.trim()).not.toBe('')
      expect(master.oneLiner.trim()).not.toBe('')
      expect(master.tags.length).toBeGreaterThan(0)
      expect(master.ideas.length).toBeGreaterThanOrEqual(3)
      expect(master.ideas.length).toBeLessThanOrEqual(5)
      expect(master.limits.trim()).not.toBe('')
      expect(['quant', 'qualitative']).toContain(master.kind)
      expect(master.indicators.length).toBeGreaterThanOrEqual(1)
    }
  })

  it('每位大师都有四个非空的靠不靠谱字段', () => {
    for (const master of MASTERS) {
      expect(master.track.testability.trim()).not.toBe('')
      expect(master.track.bestFor.trim()).not.toBe('')
      expect(master.track.notFor.trim()).not.toBe('')
      expect(master.track.misses.trim()).not.toBe('')
    }
  })

  it('可靠性措辞使用可核对的时间与事实，不加入九位之间的排名', () => {
    const granthamMisses = masterBySlug('grantham')!.track.misses
    expect(granthamMisses).toContain('1998 年到 2001 年')
    expect(granthamMisses).toContain('从 310 亿美元缩到 200 亿美元')
    expect(granthamMisses).not.toContain('1998–2000')
    expect(masterBySlug('zweig')!.track.testability).toBe('规则写得细：优惠利率规则和 4% 模型都可以直接回测，但宽度推力的样本极少。')
    expect(masterBySlug('zweig')!.track.testability).not.toContain('九位中')
  })

  it('读数键全部有标签，近似读数说明口径差别且不与同口径读数重叠', () => {
    for (const master of MASTERS) {
      const indicatorNames = new Set<string>()
      for (const item of master.indicators) {
        expect(item.name.trim()).not.toBe('')
        expect(item.howToRead.trim()).not.toBe('')
        expect(indicatorNames.has(item.name)).toBe(false)
        indicatorNames.add(item.name)
        expect(['quote', 'paraphrase', 'unverified']).toContain(item.evidence)
        for (const key of [...(item.readings ?? []), ...(item.proxyReadings ?? [])]) expect(READING_LABELS).toHaveProperty(key)
        if (item.proxyReadings?.length) expect(item.proxyNote?.trim()).not.toBe('')
        for (const key of item.readings ?? []) expect(item.proxyReadings ?? []).not.toContain(key)
        if (!item.readings?.length && !item.proxyReadings?.length) expect(item.external?.trim()).not.toBe('')
      }
    }
  })

  it('保留审查要求的口径、证据等级和历史规则', () => {
    expect(indicator('druckenmiller', '美联储资产负债表（2021 年买债回顾）').readings).toEqual(['fedAssets'])
    expect(indicator('druckenmiller', '财政部现金账户（TGA）对冲缩表').readings).toEqual(['tga'])
    expect(indicator('druckenmiller', '财政部现金账户（TGA）对冲缩表').proxyReadings).toEqual(['netLiquidity'])
    expect(indicator('tudor-jones', '10 年期实际收益率与历史均值').readings).toEqual(['realYield10'])
    expect(indicator('tudor-jones', '金融条件指数').proxyReadings).toEqual(['nfci'])
    expect(indicator('zweig', '优惠利率指标').howToRead).toContain('前一轮高点低于 8% 时，首次降息即买入')
    expect(indicator('zweig', '优惠利率指标').readings).toEqual(['primeRate'])
    expect(indicator('zweig', '兹威格宽度推力').evidence).toBe('unverified')
    expect(indicator('zweig', '兹威格宽度推力').proxyReadings).toEqual(['advDecLine'])
    expect(indicator('grantham', 'Fortune 转述：CAPE 等历史估值极值').evidence).toBe('paraphrase')
    expect(indicator('grantham', 'GMO 7 年预测：二手方法说明').evidence).toBe('paraphrase')
    expect(indicator('soros', '仓位拥挤').proxyReadings).toEqual(['cftcLevSpx', 'hfGrossExposure'])
    expect(masterBySlug('grantham')?.ideas[0]).toContain('在他统计的发达国家股市样本内')
    expect(indicator('kostolany', '本人比喻：主人是经济').howToRead).toContain('主人是经济发展')
    expect(indicator('kostolany', '本站配套：企业盈利预期').evidence).toBe('unverified')
    expect(indicator('dalio', '现金的实际回报').readings).toBeUndefined()
    expect(indicator('dalio', '现金的实际回报').proxyReadings).toEqual(['realRate'])
    expect(indicator('dalio', '现金的实际回报').proxyNote).toMatch(/间接关联/)
  })

  it('每个新 ReadingKey 至少被一位大师引用，且都出现在某个 READING_THEMES', () => {
    const NEW_KEYS: ReadingKey[] = [
      'tga', 'mmfAssets', 'cftcLevSpx', 'hfGrossExposure', 'volumeRatio',
      'corePce', 'claims', 'fedFunds', 'nominalGdpYoy', 'dotMedian',
      'privateCreditGdp', 'govDebtGdp', 'hyYield', 'cccSpread', 'm2Yoy',
      'inflationExp', 'primeRate', 'discountRate', 'consumerCreditYoy', 'profitGdp',
    ]
    const used = new Set<ReadingKey>()
    for (const master of MASTERS) {
      for (const item of master.indicators) {
        for (const key of [...(item.readings ?? []), ...(item.proxyReadings ?? [])]) used.add(key)
      }
    }
    const themed = new Set(READING_THEMES.flatMap(t => t.keys))
    for (const key of NEW_KEYS) {
      expect(used.has(key), `${key} 未被任何大师引用`).toBe(true)
      expect(themed.has(key), `${key} 未进入 READING_THEMES`).toBe(true)
    }
  })

  it('九位大师都有对应的研究正文', () => {
    expect(Object.keys(MASTER_ARTICLES).sort()).toEqual([...ORDER].sort())
    for (const slug of ORDER) {
      expect(MASTER_ARTICLES[slug].length).toBeGreaterThan(1000)
      expect(MASTER_ARTICLES[slug]).toContain('可映射到本站数据的指标清单')
    }
  })
})

describe('研究文档链接', () => {
  it('相对链接按文章目录解析为 GitHub 绝对地址，不影响外部链接与锚点', () => {
    const { html } = renderMasterArticleMarkdown('zweig', [
      '[邻近文件](./notes.md)',
      '[上级目录](../shared/notes.md)',
      '[文章根路径](/appendix.md)',
      '[外部来源](https://example.com/research)',
      '[本节](#section)',
      '[不安全协议](javascript:alert(1))',
    ].join('\n\n'))

    expect(html).toContain('href="https://github.com/TurboSnails/BusinessWeb/blob/main/docs/research/macro-masters/zweig/notes.md"')
    expect(html).toContain('href="https://github.com/TurboSnails/BusinessWeb/blob/main/docs/research/macro-masters/shared/notes.md"')
    expect(html).toContain('href="https://github.com/TurboSnails/BusinessWeb/blob/main/docs/research/macro-masters/zweig/appendix.md"')
    expect(html).toContain('href="https://example.com/research" target="_blank" rel="noopener noreferrer"')
    expect(html).toContain('href="#section"')
    expect(html).not.toContain('javascript:')
    expect(html).not.toContain('href="/BusinessWeb/')
  })
})


describe('indicatorCoverage', () => {
  // 2026-12-02 撤掉席勒 CAPE：达利欧、马克斯的估值改为本站近似，格兰瑟姆的 Fortune 转述改为本站暂无
  it('区分同口径、近似、暂无和方法说明，方法说明不计入可量化指标', () => {
    const expected = {
      druckenmiller: { exact: 7, proxy: 2, empty: 1, method: 0, measurable: 10 },
      dalio: { exact: 7, proxy: 2, empty: 1, method: 0, measurable: 10 },
      marks: { exact: 4, proxy: 4, empty: 1, method: 0, measurable: 9 },
      'tudor-jones': { exact: 6, proxy: 2, empty: 0, method: 0, measurable: 8 },
      zweig: { exact: 3, proxy: 4, empty: 1, method: 0, measurable: 8 },
      grantham: { exact: 0, proxy: 4, empty: 4, method: 1, measurable: 8 },
      soros: { exact: 1, proxy: 5, empty: 1, method: 0, measurable: 7 },
      templeton: { exact: 1, proxy: 3, empty: 2, method: 0, measurable: 6 },
      kostolany: { exact: 0, proxy: 7, empty: 0, method: 2, measurable: 7 },
    }

    for (const master of MASTERS) {
      expect(indicatorCoverage(master)).toEqual(expected[master.slug])
    }
  })
})
