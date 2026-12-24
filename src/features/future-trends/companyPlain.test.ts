import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { RESEARCH_INDEX, type CompanyResearch, type ResearchSummary } from '../../data/futureTrendsResearch'
import { companyVerdict, firstSentence, plainResearchText, splitMetrics } from './companyPlain'

const DIR = 'public/research/future-trends-2026-10-09/companies/'
const base = RESEARCH_INDEX.find(r => r.code === '300408')!
const r = (patch: Partial<ResearchSummary>): ResearchSummary => ({ ...base, rating: '观察／等待估值证据', price: 100, priceDate: '2026-12-23T16:14:45+08:00', currency: 'CNY', threshold: 80, up: 0.2, down: 0.3, ratio: 0.67, ...patch })

describe('主题研究公司页的结论卡', () => {
  it('没估价、偏贵、空间不够、旧估价便宜，各说各的，都不说能买', () => {
    expect(companyVerdict(r({ threshold: null, up: null, ratio: null })).title).toBe('还没估过价，不知道贵不贵')
    expect(companyVerdict(r({ up: -0.05, ratio: null })).title).toBe('按旧估价，已经偏贵')
    expect(companyVerdict(r({})).title).toBe('按旧估价，往上的空间不够大')
    expect(companyVerdict(r({ ratio: 3 })).action).toBe('先别买，等按最新财报重新算过。')
    const unlisted = companyVerdict(r({ rating: '不纳入上市候选池' }))
    expect([unlisted.title, unlisted.rows[0].word]).toEqual(['没确认上市，买不了', '没有可靠报价'])
  })

  it('有新结论就以新结论为准，不再显示旧估价', () => {
    const newer = { key: 'cn:300308', market: 'cn', code: '300308', name: '中际旭创', rating: '条件关注', date: '2026-12-24', gate: 353.6, price: 375.83, currency: 'CNY', gap: 0.06 }
    const v = companyVerdict(r({ ratio: 10 }), newer)
    expect([v.title, v.action]).toEqual(['先不买，还不够便宜', '等到 353.6 元左右再看。'])
    expect(v.rows[1].word).toBe('353.6 元')
    expect(companyVerdict(r({}), { ...newer, gap: -0.01 }).title).toBe('跌到便宜价了')
    expect(companyVerdict(r({}), { ...newer, rating: '回避' }).title).toBe('先不碰')
  })
})

describe('旧研究文字换成大白话', () => {
  it('固定前缀换掉，原来的数字留着', () => {
    expect(plainResearchText('既有材料（未复核）：毛利率 46.2%')).toBe('旧资料：毛利率 46.2%')
    expect(plainResearchText('既有分部资料（原始口径，待复核）：name：光组件；share：[MISSING]；note：分部占比本次未取到')).toBe('光组件：占多少收入没查到')
    expect(firstSentence('[既有简介，未重新认证] 高端光通信收发模块的研发、生产及销售。 产业链定位')).toBe('高端光通信收发模块的研发、生产及销售')
  })

  it('六百多家都能用：每个数字都没丢，页面上不出现 [MISSING]', () => {
    const files = readdirSync(DIR).filter(f => f.endsWith('.json'))
    expect(files.length).toBeGreaterThan(600)
    for (const f of files) {
      const d: CompanyResearch = JSON.parse(readFileSync(DIR + f, 'utf8'))
      const m = splitMetrics(d.metrics)
      const inCard = d.metrics.filter(([k]) => ['本次价格', '价格时间', '行情核验时间'].includes(k)).length
      expect(m.known.length + m.old.length + m.missing.length + inCard, f).toBe(d.metrics.length)
      const shown = [d.profile, d.mechanism, d.concern, d.modelNote, d.secondMethod, d.valuationStatus, ...d.segments, ...d.pros, ...d.cons, ...d.missing, ...d.discipline].map(plainResearchText).join('\n') + JSON.stringify(m)
      expect(shown, f).not.toMatch(/\[MISSING\]|\[STALE\]|\[既有/)
      expect(firstSentence(d.profile), f).not.toBe('')
      expect(firstSentence(d.concern), f).not.toBe('')
    }
  })
})
