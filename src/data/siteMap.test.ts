import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isStaticToolPath } from './notesLinks'
import { INVEST_GROUPS, NAV_ITEMS, SEARCHABLE_PAGES, WORKBENCH_TOOLS, entryLabel, findInvestEntry, findSearchablePage, isNavActive, searchPages, tabFamily, tabLabel, topLevelLinks, type HubGroup, type HubLink } from './siteMap'

const appSource = readFileSync(resolve(__dirname, '../App.tsx'), 'utf8')

describe('NAV_ITEMS', () => {
  it('包含博客与知识图谱，顺序固定', () => {
    expect(NAV_ITEMS.map(i => i.label)).toEqual([
      '首页', '投资', 'AI实验室', '博客', '知识图谱', '自由之路', '关于',
    ])
    expect(NAV_ITEMS.map(i => i.path)).toEqual(['/', '/invest', '/ai', '/blog', '/knowledge', '/life', '/about'])
  })
})

describe('AI实验室路由', () => {
  it('App.tsx 有 /ai/:slug 深链路由', () => {
    expect(appSource).toContain('path="/ai/:slug"')
  })

  it('合并后的 Skills 页面只高亮 AI实验室，且搜索入口不重复', () => {
    expect(isNavActive('/ai', '/ai/ai-skills')).toBe(true)
    expect(isNavActive('/invest', '/ai/ai-skills')).toBe(false)
    expect(SEARCHABLE_PAGES.filter(p => p.path === '/ai/ai-skills')).toHaveLength(1)
  })

  it('访问方向详情页时导航「AI实验室」高亮', () => {
    expect(isNavActive('/ai', '/ai/blog')).toBe(true)
    expect(isNavActive('/ai', '/aix')).toBe(false)
  })
})

describe('INVEST_GROUPS', () => {
  const allLinks = INVEST_GROUPS.flatMap(g => g.links)
  const paths = (id: string): string[] => INVEST_GROUPS.find(g => g.id === id)!.links.map(l => l.path)
  const groupOf = (id: string): HubGroup => INVEST_GROUPS.find(g => g.id === id)!
  const top = (id: string): string[] => topLevelLinks(groupOf(id)).map(l => l.path)
  const tabsOf = (path: string): string[] => {
    const g = INVEST_GROUPS.find(x => x.links.some(l => l.path === path))!
    return (tabFamily(g, g.links.find(l => l.path === path)!) ?? []).map(l => l.path)
  }

  it('收纳全部入口（顶级投资人并入宏观大师，研究筛出作候选池页签），且无重复', () => {
    const all = allLinks.map(l => l.path).sort()
    expect(all).toEqual([
      '/invest/comprehensive-valuation', '/invest/ai-token-economics', '/invest/fundamental-quant', '/invest/factor-lab', '/candidates', '/candidates?tab=research', '/radar', '/watch', '/dcf', '/first-book', '/future-trends', '/grid-trading', '/train/', '/invest/train-backtests', '/ai/ai-skills', '/invest/etf', '/industry-etf', '/invest/tech-etf-compare', '/notes', '/invest/bond-fund-report', '/invest/national-team', '/industry-landscape', '/invest/my-plan', '/invest/my-rules', '/invest/review', '/investment-plan-2026',
      '/investment-strategy', '/investment-targets', '/limit-up-analysis', '/daily-analysis',
      '/mainland-investment-targets',
      '/money-freedom', '/monitor', '/invest/macro-posture', '/invest/market-radar', '/invest/polymarket', '/invest/narrative', '/invest/strategy', '/invest/macro-masters', '/pulse', '/research-notes', '/earnings',
      '/sector-rotation', '/trading-philosophy', '/valuation', '/invest/index-valuation', '/invest/index-valuation?tab=bogle', '/market-mood', '/ths-mood', '/jixing',
      '/index-panorama/', '/invest/blogger-views',
      '/lab/etf-flow', '/lab/etf-uptrend', '/lab/etf-watch-pool', '/lab/portfolio-rebalance', '/lab/etf-macd-good', '/lab/etf-hs300-timing', '/lab/etf-signal-plans', '/lab/etf-timing',
      '/invest/strategy/spec', '/invest/strategy-lab', '/invest/verified', '/invest/us-data', '/invest/bear-market-options', '/invest/cbond-double-low-guide',
      '/invest/mid-term/ai', '/invest/mid-term/oncology', '/invest/mid-term/adas', '/invest/mid-term/robotics', '/invest/mid-term/cn-semis', '/invest/mid-term/biotech-global',
    ].sort())
    expect(new Set(all).size).toBe(all.length)
  })

  it('每个入口路径都在 App.tsx 路由表里（查询串不算路径）', () => {
    for (const l of allLinks) {
      // /index-panorama/ 等静态工具页由 public/ 直接提供，不走 React 路由
      if (isStaticToolPath(l.path)) continue
      const pathname = l.path.split('?')[0]
      expect(appSource, l.path).toContain(pathname.startsWith('/ai/') ? 'path="/ai/:slug"' : `path="${pathname}"`)
    }
  })

  it('中线题材紧跟在书后面、不编号，六个题材按顺序排列，每张卡都有 14 字以内的短说明', () => {
    const g = INVEST_GROUPS.find(x => x.id === 'midterm')!
    expect(g.step).toBeUndefined()
    expect(g.links.map(l => l.label)).toEqual(['AI 主题', '定制抗癌', '智能驾驶', '智能机器人', '中国半导体突破', '创新药出海'])
    for (const l of g.links) {
      expect(l.path, l.label).toMatch(/^\/invest\/mid-term\/[a-z-]+$/)
      expect(l.short, l.path).toBeTruthy()
      expect(l.short!.length, `${l.path}: ${l.short}`).toBeLessThanOrEqual(14)
      expect(l.desc.length, l.path).toBeGreaterThan(20)
    }
  })

  it('五件主任务按顺序编号 1–5，书在最前面，之后是不编号的研究与检验、实验观察、三方平台、相关，已舍弃垫底', () => {
    expect(INVEST_GROUPS.map(g => g.id)).toEqual(['rules', 'midterm', 'portfolio', 'today', 'research', 'candidates', 'tools', 'verify', 'lab-observe', 'third-party', 'related', 'archived'])
    const numbered = INVEST_GROUPS.filter(g => g.step)
    expect(numbered.map(g => [g.step, g.title])).toEqual([['1', '我的组合'], ['2', '今天做什么'], ['3', '研究一家公司'], ['4', '候选与决策'], ['5', '估值与工具']])
    expect(paths('rules')).toEqual(['/first-book'])
    expect(paths('verify')).toEqual(['/invest/strategy/spec', '/invest/strategy-lab', '/invest/verified', '/invest/factor-lab', '/invest/fundamental-quant', '/invest/bear-market-options', '/invest/cbond-double-low-guide'])
  })

  it('我的组合：我的计划是主入口，复盘清单、作者示例与财富自由计算器是次要入口', () => {
    expect(paths('portfolio')).toEqual(['/invest/my-plan', '/invest/my-rules', '/invest/review', '/investment-plan-2026', '/money-freedom'])
    const g = groupOf('portfolio')
    expect(g.links.find(l => l.path === '/invest/my-plan')?.label).toBe('我的计划与持仓')
    expect(g.links.find(l => l.path === '/investment-plan-2026')?.label).toMatch(/2026 投资计划.*作者示例/)
    expect(g.links.filter(l => l.minor).map(l => l.path)).toEqual(['/invest/review', '/investment-plan-2026', '/money-freedom'])
  })

  it('今天做什么：综合策略打头，观察盘、宏观攻守、市场雷达、宏观温度、预测市场、全球行情、宏观大师都是它的页签（「该攻还是该守」只在这一组页签里回答）', () => {
    expect(tabsOf('/invest/strategy')).toEqual(['/invest/strategy', '/watch', '/invest/macro-posture', '/invest/market-radar', '/monitor', '/invest/polymarket', '/pulse', '/invest/macro-masters'])
    expect(tabsOf('/invest/train-backtests')).toEqual(['/train/', '/invest/train-backtests'])
    expect(top('today')).toEqual(['/invest/strategy', '/train/', '/daily-analysis', '/sector-rotation', '/limit-up-analysis'])
    expect(groupOf('today').links.filter(l => l.minor).map(l => l.path)).toEqual(['/daily-analysis', '/sector-rotation', '/limit-up-analysis'])
    // 回答攻守的页面不再散在别组
    for (const p of ['/invest/macro-posture', '/invest/market-radar', '/invest/macro-masters', '/watch']) expect(findInvestEntry(p)?.group.id, p).toBe('today')
  })

  it('研究一家公司从公司库查起，不放带具体买卖建议的观察池', () => {
    expect(paths('research')).toEqual(['/research-notes', '/industry-landscape', '/future-trends', '/invest/narrative', '/invest/ai-token-economics', '/invest/us-data', '/invest/national-team'])
    expect(groupOf('research').links.filter(l => l.minor)).toHaveLength(0)
    expect(groupOf('research').links.find(l => l.path === '/future-trends')!.label).toBe('主题研究')
  })

  it('候选与决策：候选池一个入口，研究筛出、机会雷达、财报日历作页签', () => {
    expect(paths('candidates')).toEqual(['/candidates', '/candidates?tab=research', '/radar', '/earnings'])
    expect(top('candidates')).toEqual(['/candidates'])
    expect(tabsOf('/radar').map(p => p)).toEqual(['/candidates', '/candidates?tab=research', '/radar', '/earnings'])
    expect(tabLabel(groupOf('candidates').links.find(l => l.path === '/earnings')!)).toBe('财报日历')
  })

  it('估值与工具：DCF / 估值工作台 / 综合估值是模式页签，指数全景是指数估值的页签，ETF 五页合成一个选品页', () => {
    expect(top('tools')).toEqual(['/dcf', '/invest/index-valuation', '/invest/etf', '/grid-trading', '/invest/blogger-views'])
    expect(tabsOf('/valuation')).toEqual(['/dcf', '/valuation', '/invest/comprehensive-valuation'])
    expect(tabsOf('/index-panorama/')).toEqual(['/invest/index-valuation', '/invest/index-valuation?tab=bogle', '/index-panorama/'])
    expect(tabsOf('/notes')).toEqual(['/invest/etf', '/industry-etf', '/invest/tech-etf-compare', '/notes', '/invest/bond-fund-report'])
    expect(topLevelLinks(groupOf('tools')).map(entryLabel)).toEqual(['公司估值', '指数估值', 'ETF 选品', '网格交易', '博主观点整理'])
    expect(INVEST_GROUPS.find(g => g.id === 'third-party')!.links.map(l => [l.path, l.label])).toEqual([['/market-mood', '开盘啦'], ['/ths-mood', '同花顺'], ['/jixing', '今天几星']])
    const related = INVEST_GROUPS.find(g => g.id === 'related')!
    expect(related.links.map(l => [l.path, l.label])).toEqual([['/ai/ai-skills', 'AI 投研 Skills']])
  })

  it('页签只挂在同组的组长下，组长自己不是页签；五件主任务的主卡片不超过 15 张', () => {
    for (const g of INVEST_GROUPS) {
      for (const l of g.links.filter(x => x.tabOf)) {
        const head = g.links.find(x => x.path === l.tabOf)
        expect(head, `${l.path} → ${l.tabOf}`).toBeTruthy()
        expect(head!.tabOf, l.tabOf).toBeUndefined()
      }
    }
    const mainCards = INVEST_GROUPS.filter(g => g.step).flatMap(g => topLevelLinks(g).filter(l => !l.minor))
    expect(mainCards.length).toBeLessThanOrEqual(15)
  })

  it('栏目页上的每个入口都有 14 字以内的短说明，组长的组短说明也一样', () => {
    for (const g of INVEST_GROUPS.filter(g => ['rules', 'portfolio', 'today', 'research', 'candidates', 'verify', 'tools'].includes(g.id))) {
      for (const l of g.links) {
        expect(l.short, l.path).toBeTruthy()
        expect(l.short!.length, `${l.path}: ${l.short}`).toBeLessThanOrEqual(14)
        if (l.family) expect(l.family.short.length, `${l.path}: ${l.family.short}`).toBeLessThanOrEqual(14)
      }
    }
  })

  it('道与术、综合投资策略框架标为舍弃：折叠在最后，每页都带舍弃说明', () => {
    const archived = INVEST_GROUPS[INVEST_GROUPS.length - 1]
    expect(archived.id).toBe('archived')
    expect(archived.collapsed).toBe(true)
    expect(archived.links.map(l => l.path)).toEqual(['/trading-philosophy', '/investment-strategy', '/mainland-investment-targets', '/investment-targets'])
    for (const l of archived.links) expect(l.archived, l.path).toMatch(/^已舍弃/)
    const elsewhere = INVEST_GROUPS.filter(g => g.id !== 'archived').flatMap(g => g.links)
    expect(elsewhere.some(l => l.archived)).toBe(false)
  })
})

describe('并入别页的旧地址', () => {
  it('/invest/top-masters 跳到宏观大师「六位精简版」页签，⌘K 仍能搜到「顶级投资人」', () => {
    expect(appSource).toContain('<Route path="/invest/top-masters" element={<LegacyRedirect to="/invest/macro-masters?view=top" />} />')
    const hit = searchPages('顶级投资人')
    expect(hit[0]?.path).toBe('/invest/macro-masters?view=top')
    expect(searchPages('djtzr').some(p => p.path === '/invest/macro-masters?view=top')).toBe(true)
  })

  it('vercel.json 对旧地址做永久跳转', () => {
    const vercel = JSON.parse(readFileSync(resolve(__dirname, '../../vercel.json'), 'utf8')) as { redirects: Array<{ source: string; destination: string; permanent: boolean }> }
    expect(vercel.redirects).toContainEqual({ source: '/invest/top-masters', destination: '/invest/macro-masters?view=top', permanent: true })
  })

  it('每个投资页面（含页签）都能在 ⌘K 里搜到', () => {
    const searchable = new Set(SEARCHABLE_PAGES.map(p => p.path))
    for (const l of allInvestLinks()) expect(searchable.has(l.path), l.path).toBe(true)
  })
})

function allInvestLinks(): HubLink[] {
  return INVEST_GROUPS.flatMap(g => g.links).filter(l => !l.path.startsWith('/ai/'))
}

describe('findInvestEntry', () => {
  it('精确匹配', () => {
    expect(findInvestEntry('/valuation')?.group.id).toBe('tools')
    expect(findInvestEntry('/radar')?.group.id).toBe('candidates')
    expect(findInvestEntry('/candidates')?.group.id).toBe('candidates')
  })

  it('深层路径落在父入口所在分组，最长前缀优先', () => {
    expect(findInvestEntry('/grid-trading/records/xyz')?.link.path).toBe('/grid-trading')
    expect(findInvestEntry('/research-notes/us/AAPL')?.link.path).toBe('/research-notes')
  })

  it('含编码字符的章节路径落在「规则」', () => {
    const e = findInvestEntry('/first-book/%E7%AC%AC1%E7%AB%A0.md')
    expect(e?.group.id).toBe('rules')
    expect(e?.link.path).toBe('/first-book')
  })

  it('不按字符串前缀误判', () => {
    expect(findInvestEntry('/pulses')).toBeNull()
    expect(findInvestEntry('/nope')).toBeNull()
  })
})

describe('isNavActive', () => {
  it('首页只在根路径高亮', () => {
    expect(isNavActive('/', '/')).toBe(true)
    expect(isNavActive('/', '/invest')).toBe(false)
  })

  it('任何收纳页面都点亮「投资」', () => {
    expect(isNavActive('/invest', '/invest')).toBe(true)
    expect(isNavActive('/invest', '/sector-rotation')).toBe(true)
    expect(isNavActive('/invest', '/grid-trading/records/1')).toBe(true)
    expect(isNavActive('/invest', '/first-book/x.md')).toBe(true)
  })

  it('未知路径无任何高亮', () => {
    for (const item of NAV_ITEMS) {
      expect(isNavActive(item.path, '/nope')).toBe(false)
    }
  })

  it('/ai /life /about 精确或子路径高亮', () => {
    expect(isNavActive('/ai', '/ai')).toBe(true)
    expect(isNavActive('/about', '/about')).toBe(true)
    expect(isNavActive('/life', '/invest')).toBe(false)
  })
})

describe('SEARCHABLE_PAGES', () => {
  it('路径不重复，且都能在 App.tsx 的路由里找到', () => {
    const paths = SEARCHABLE_PAGES.map(p => p.path)
    expect(new Set(paths).size).toBe(paths.length)
    for (const p of SEARCHABLE_PAGES) {
      if (isStaticToolPath(p.path)) continue // 静态工具页由 public/ 直接提供
      const pathname = p.path.split('?')[0]
      const routePath = pathname.startsWith('/ai/') && pathname !== '/ai/fullstack-roadmap' ? '/ai/:slug' : pathname
      expect(appSource, p.path).toContain(`path="${routePath}"`)
    }
  })
  it('包含一级栏目、投资分组全部链接、AI 方向页与补充页', () => {
    const paths = SEARCHABLE_PAGES.map(p => p.path)
    for (const p of ['/', '/invest', '/knowledge', '/dcf', '/candidates', '/grid-trading/records', '/ai/blog', '/ai/fullstack-roadmap', '/first-book/slow-is-fast']) expect(paths).toContain(p)
  })
  it('已舍弃页面带 archived 标记', () => {
    expect(SEARCHABLE_PAGES.find(p => p.path === '/trading-philosophy')?.archived).toBe(true)
  })
})

describe('WORKBENCH_TOOLS', () => {
  it('10 个常用工具，综合策略打头，顺序固定，都在注册表里且有短说明', () => {
    expect(WORKBENCH_TOOLS.map(t => t.path)).toEqual([
      '/invest/strategy', '/candidates', '/research-notes', '/valuation', '/dcf', '/grid-trading', '/watch', '/knowledge', '/explore', '/first-book',
    ])
    for (const t of WORKBENCH_TOOLS) {
      expect(findSearchablePage(t.path), t.path).toBeTruthy()
      expect(t.desc.length, t.path).toBeGreaterThan(0)
      expect(t.desc.length, `${t.path}: ${t.desc}`).toBeLessThanOrEqual(18)
    }
  })
})

describe('searchPages', () => {
  const pages = [
    { path: '/a', label: '网格交易', group: '投资' },
    { path: '/b', label: '网格记录', group: '投资' },
    { path: '/c', label: '公司估值', group: '投资', desc: '含网格说明' },
    { path: '/d', label: '旧网格', group: '已舍弃', archived: true },
    { path: '/dcf', label: 'DCF', group: '投资' },
  ]
  it('空查询返回全部，已舍弃排最后', () => {
    expect(searchPages('', pages).map(p => p.path)).toEqual(['/a', '/b', '/c', '/dcf', '/d'])
  })
  it('label 开头 > label 包含 > 其他字段，已舍弃最后', () => {
    expect(searchPages('网格', pages).map(p => p.path)).toEqual(['/a', '/b', '/c', '/d'])
  })
  it('多词全部命中才算，不区分大小写', () => {
    expect(searchPages('dcf 投资', pages).map(p => p.path)).toEqual(['/dcf'])
    expect(searchPages('网格 记录', pages).map(p => p.path)).toEqual(['/b'])
  })
  it('无匹配返回空数组', () => {
    expect(searchPages('不存在的词', pages)).toEqual([])
  })
  it('页面名支持拼音首字母（如 zhcl → 综合策略）', () => {
    const hit = searchPages('zhcl')
    expect(hit.some(p => p.path === '/invest/strategy' && p.p === 'zhcl')).toBe(true)
    expect(searchPages('gsyj').some(p => p.path === '/research-notes')).toBe(true)
  })
})
