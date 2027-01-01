import { INVEST_GROUPS } from '../data/siteMap'
import { isStaticToolPath } from '../data/notesLinks'
import { describe, expect, it } from 'vitest'
import { MACRO_MASTER_NAMES, resolveSeo } from './seo'
import type { BlogEntry } from '../features/blog/catalog'
import { MASTERS } from '../features/macro-masters/masters'
import { LAB_DIRECTIONS } from '../data/aiLab'

const post: BlogEntry = { slug: 'slow-investing', title: '慢投资笔记', summary: '关于长期投资的实践', category: '投资', tags: [], publishedAt: '2026-10-13', file: 'src/content/blog/posts/slow-investing.md', status: 'published' }

describe('宏观大师页 SEO', () => {
  it('总览与大师详情页有独立标题', () => {
    expect(resolveSeo('/invest/macro-masters')).toMatchObject({
      known: true,
      title: '宏观大师怎么看周期｜当前位置与九位的方法',
    })
    expect(resolveSeo('/invest/macro-masters/druckenmiller')).toMatchObject({
      known: true,
      title: '斯坦利·德鲁肯米勒怎么看周期｜宏观大师',
    })
  })

  it('SEO 中文名表与九位大师的 slug、名字逐一相同', () => {
    expect(Object.entries(MACRO_MASTER_NAMES).sort(([a], [b]) => a.localeCompare(b))).toEqual(
      MASTERS.map(master => [master.slug, master.name]).sort(([a], [b]) => a.localeCompare(b)),
    )
  })

  it('未知大师 slug 仍走页面不存在', () => {
    expect(resolveSeo('/invest/macro-masters/unknown')).toMatchObject({
      known: false,
      title: '页面不存在',
      noindex: true,
    })
  })
})

describe('blog route SEO', () => {
  it('个股页有独立 SEO 与有效路由', () => {
    expect(resolveSeo('/market-mood/stock')).toMatchObject({ known: true, title: '开盘啦 · 个股' })
  })
  it('recognizes the blog index', () => {
    expect(resolveSeo('/blog').known).toBe(true)
    expect(resolveSeo('/blog').noindex).toBeFalsy()
  })
  it('uses public article metadata', () => {
    expect(resolveSeo('/blog/slow-investing', [post])).toMatchObject({ known: true, title: '慢投资笔记｜博客', description: '关于长期投资的实践' })
  })
  it('does not index drafts or unknown article paths', () => {
    expect(resolveSeo('/blog/slow-investing', [{ ...post, status: 'draft' }])).toMatchObject({ known: false, noindex: true })
    expect(resolveSeo('/blog/unknown', [post])).toMatchObject({ known: false, noindex: true })
  })
  it('AI 实验室的页面标题与导航名称一致', () => {
    expect(resolveSeo('/ai')).toMatchObject({ known: true, title: 'AI实验室｜独立开发与 AI 学习路线' })
  })
  it('AI 实验方向详情页使用对应标题与理由，EXACT 覆盖页保留专属描述', () => {
    expect(resolveSeo('/ai/ai-skills')).toEqual({
      title: 'AI Skills 工具库｜AI实验室',
      description: '下载项目决策三件套，跟着示例梳理设计原则、项目目标并验证想法。另有提问、开发协作、投资分析、视频创作与写作技能。',
      known: true,
    })
    for (const d of LAB_DIRECTIONS.filter(d => d.slug !== 'ai-skills')) {
      expect(resolveSeo(`/ai/${d.slug}`), d.slug).toEqual({
        title: `${d.title}｜AI实验室`,
        description: d.reason,
        known: true,
      })
    }
  })
  it.each(['/lab/etf-watch-pool', '/lab/etf-macd-good', '/lab/etf-hs300-timing'])('%s 的浏览器标题标明存档', path => {
    expect(resolveSeo(path).title).toContain('存档')
  })
  it('ETF 清单页有独立标题而不是「页面不存在」', () => {
    expect(resolveSeo('/industry-etf')).toMatchObject({ known: true, title: 'ETF 与债券基金清单' })
  })
  it('今天几星新增页签有 SEO', () => {
    expect(resolveSeo('/jixing/table')).toMatchObject({ known: true, title: '今天几星 · 估值表' })
    expect(resolveSeo('/jixing/threshold')).toMatchObject({ known: true, title: '今天几星 · 便宜线' })
    expect(resolveSeo('/jixing/map')).toMatchObject({ known: true, title: '今天几星 · 指数地图' })
    expect(resolveSeo('/jixing/daily')).toMatchObject({ known: true, title: '今天几星 · 指数日报' })
  })
})


it('全部投资入口都有有效页面标题，静态工具使用各自的 HTML 标题', () => {
  const paths = [...INVEST_GROUPS.flatMap(g => g.links.map(l => l.path)), '/invest/start']
  for (const path of paths.filter(p => !isStaticToolPath(p))) {
    const meta = resolveSeo(path.split('?')[0])
    expect(meta.known, path).toBe(true)
    expect(meta.title, path).not.toContain('页面不存在')
  }
  expect(resolveSeo('/invest/mid-term/missing').known).toBe(false)
})
