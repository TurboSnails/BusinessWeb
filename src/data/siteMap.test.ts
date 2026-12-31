import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isStaticToolPath } from './notesLinks'
import { INVEST_DESKS, INVEST_GROUPS, NAV_ITEMS, SEARCHABLE_PAGES, WORKBENCH_TOOLS, deskOfGroup, entryLabel, findInvestEntry, findSearchablePage, investSearchExtras, isNavActive, resolveInvestTarget, searchPages, tabFamily, topLevelLinks, type HubGroup, type HubLink } from './siteMap'

const appSource = readFileSync(resolve(__dirname, '../App.tsx'), 'utf8')

describe('NAV_ITEMS', () => {
  it('包含四个内容栏目与目录，顺序固定', () => {
    expect(NAV_ITEMS.map(i => i.label)).toEqual([
      '首页', '投资', 'AI实验室', '自由之路', '博客', '全站目录', '关于',
    ])
    expect(NAV_ITEMS.map(i => i.path)).toEqual(['/', '/invest', '/ai', '/life', '/blog', '/directory', '/about'])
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
      '/invest/start', '/invest/playbook', '/invest/comprehensive-valuation', '/invest/ai-token-economics', '/invest/fundamental-quant', '/invest/factor-lab', '/candidates', '/candidates?tab=research', '/radar', '/watch', '/invest/news', '/invest/macro-calendar', '/dcf', '/first-book', '/future-trends', '/grid-trading', '/train/', '/invest/train-backtests', '/ai/ai-skills', '/invest/etf', '/industry-etf', '/invest/tech-etf-compare', '/notes', '/invest/bond-fund-report', '/invest/national-team', '/industry-landscape', '/invest/my-plan', '/invest/my-rules', '/invest/review', '/investment-plan-2026',
      '/invest/my-plan?view=local', '/invest/returns', '/invest/portfolio-risk', '/invest/decision-quality', '/monitor?tab=market-cycle', '/investment-strategy', '/limit-up-analysis', '/daily-analysis',
      '/mainland-investment-targets', '/invest/dashboard', '/invest/daily',
      '/money-freedom', '/monitor', '/invest/macro-posture', '/invest/market-radar', '/invest/polymarket', '/invest/narrative', '/invest/strategy', '/invest/macro-masters', '/pulse', '/research-notes', '/earnings',
      '/sector-rotation', '/trading-philosophy', '/valuation', '/invest/index-valuation', '/invest/index-valuation?tab=bogle', '/invest/index-valuation?tab=lookthrough', '/market-mood', '/ths-mood', '/jixing',
      '/index-panorama/', '/invest/blogger-views',
      '/lab/etf-flow', '/lab/etf-uptrend', '/lab/etf-watch-pool', '/lab/portfolio-rebalance', '/lab/etf-macd-good', '/lab/etf-hs300-timing', '/lab/etf-signal-plans', '/lab/etf-timing',
      '/invest/strategy/spec', '/invest/strategies', '/invest/strategy-lab', '/invest/strategy-health', '/invest/verified', '/invest/us-data', '/invest/screener', '/invest/bear-market-options', '/invest/cbond-double-low-guide',
      '/invest/mid-term/ai', '/invest/mid-term/oncology', '/invest/mid-term/adas', '/invest/mid-term/robotics', '/invest/mid-term/cn-semis', '/invest/mid-term/biotech-global', '/invest/short-term-theme',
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

  it('题材跟踪包含中线题材，六个题材按顺序排列，每张卡都有 14 字以内的短说明', () => {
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

  it('任务、组和入口各有唯一归属，个人信息和公开持仓分开', () => {
    expect(INVEST_DESKS.map(d => d.id)).toEqual(['plan', 'account', 'lab', 'market', 'shortterm', 'company', 'midterm', 'funds', 'backtest', 'library'])
    expect(new Set(INVEST_GROUPS.map(g => g.id)).size).toBe(INVEST_GROUPS.length)
    expect(paths('personal')).toEqual(['/invest/returns', '/invest/portfolio-risk', '/invest/my-plan?view=local', '/money-freedom'])
    expect(paths('decisions')).toEqual(['/invest/decision-quality', '/invest/review'])
    expect(paths('portfolio')).toEqual(['/invest/my-plan', '/investment-plan-2026'])
    expect(paths('rules')).toEqual(['/invest/start', '/invest/playbook', '/first-book', '/ai/ai-skills'])
    expect(Object.fromEntries(INVEST_DESKS.map(d => [d.id, d.groups.map(g => g.id)]))).toEqual({
      plan: ['mandate'], account: ['personal', 'decisions', 'portfolio'], lab: ['verify', 'bond-option', 'related'],
      market: ['today', 'news', 'events', 'macro'], shortterm: ['shortterm', 'third-party'],
      company: ['candidates', 'research', 'tools'], midterm: ['midterm', 'industry'],
      funds: ['index', 'funds', 'signals'], backtest: ['evidence', 'lab-observe', 'execution', 'quant-tools'],
      library: ['rules', 'fixed-income', 'archived'],
    })
  })

  it('策略和分析流程从作者示例移到各自的使用场景', () => {
    for (const [path, desk, group] of [
      ['/invest/my-rules', '选择策略', '长短线策略与信号'],
      ['/invest/playbook', '方法与档案', '入门与投资流程'],
    ]) {
      const entry = findInvestEntry(path)!
      expect(entry.group.title).toBe(group)
      expect(deskOfGroup(entry.group.id)?.title).toBe(desk)
    }
  })

  it('个人工具在作者示例之前直接展开，模拟与债券、期权分组', () => {
    const account = INVEST_DESKS.find(d => d.id === 'account')!
    expect(account.groups[0].id).toBe('personal')
    expect(account.groups[0].collapsed).toBeFalsy()
    expect(paths('execution')).toEqual(['/grid-trading', '/train/', '/invest/train-backtests'])
    expect(paths('bond-option')).toEqual(['/invest/cbond-double-low-guide', '/invest/bear-market-options'])
  })

  it('每一个分组的锚点都能从旧工作区跳转到新位置', () => {
    for (const desk of INVEST_DESKS) for (const group of desk.groups) {
      expect(resolveInvestTarget('plan', group.id)).toEqual({ desk, groupId: group.id })
    }
    expect(resolveInvestTarget('news', '')).toMatchObject({ desk: { id: 'market' }, groupId: 'news' })
    expect(resolveInvestTarget('industry', '')).toMatchObject({ desk: { id: 'midterm' }, groupId: 'industry' })
    expect(paths('today')[0]).toBe('/watch')
    expect(paths('macro')).toContain('/invest/macro-masters')
  })

  it('现行规则、市场观察与回测验证分开', () => {
    expect(tabsOf('/invest/strategy')).toEqual(['/invest/strategy', '/invest/strategy/spec', '/invest/macro-posture', '/invest/market-radar'])
    expect(paths('verify')).toEqual(['/invest/strategies', '/invest/my-rules', '/invest/strategy-health'])
    expect(paths('evidence')).toEqual(['/invest/strategy-lab', '/invest/verified'])
    expect(paths('quant-tools')).toEqual(['/invest/factor-lab', '/invest/fundamental-quant', '/lab/portfolio-rebalance'])
    expect(paths('today')).toContain('/watch')
    expect(paths('third-party')).toContain('/daily-analysis')
    expect(tabsOf('/invest/train-backtests')).toEqual(['/train/', '/invest/train-backtests'])
  })

  it('估值、交易、选品、外部观点各自归类', () => {
    expect(topLevelLinks(groupOf('tools')).map(entryLabel)).toEqual(['公司估值'])
    expect(tabsOf('/valuation')).toEqual(['/dcf', '/invest/comprehensive-valuation', '/valuation'])
    expect(tabsOf('/notes')).toEqual(['/invest/etf', '/industry-etf', '/invest/tech-etf-compare', '/notes'])
    expect(paths('execution')).toContain('/grid-trading')
    expect(paths('index')).toContain('/jixing')
    expect(paths('related')).toContain('/invest/blogger-views')
  })

  it('候选与决策：候选池一个入口，研究筛出、机会雷达作页签', () => {
    expect(paths('candidates')).toEqual(['/candidates', '/candidates?tab=research', '/radar'])
    expect(top('candidates')).toEqual(['/candidates'])
    expect(tabsOf('/radar').map(p => p)).toEqual(['/candidates', '/candidates?tab=research', '/radar'])
  })

  it('新闻与事件：财经热点讲已发生的，宏观数据日历与财报日历讲将发生的，各自独立成页', () => {
    expect(paths('news')).toEqual(['/invest/news', '/invest/polymarket'])
    expect(paths('events')).toEqual(['/earnings', '/invest/macro-calendar'])
    for (const q of ['宏观数据日历', '经济日历', '非农']) expect(searchPages(q).map(p => p.path), q).toContain('/invest/macro-calendar')
    expect(findInvestEntry('/earnings')?.group.id).toBe('events')
    expect(deskOfGroup('events')?.title).toBe('市场动态')
    for (const q of ['财报日历', '财报前瞻', '新闻', '热点']) expect(searchPages(q).length, q).toBeGreaterThan(0)
  })

  it('页签只挂在同组的组长下，组长自己不是页签；每组最多六个入口', () => {
    for (const g of INVEST_GROUPS) {
      for (const l of g.links.filter(x => x.tabOf)) {
        const head = g.links.find(x => x.path === l.tabOf)
        expect(head, `${l.path} → ${l.tabOf}`).toBeTruthy()
        expect(head!.tabOf, l.tabOf).toBeUndefined()
      }
    }
    for (const g of INVEST_GROUPS) expect(g.links.length, g.id).toBeLessThanOrEqual(6)
  })

  it('栏目页上的每个入口都有 14 字以内的短说明，组长的组短说明也一样', () => {
    for (const g of INVEST_GROUPS) {
      for (const l of g.links) {
        expect(l.short, l.path).toBeTruthy()
        expect(l.short!.length, `${l.path}: ${l.short}`).toBeLessThanOrEqual(14)
        if (l.family) expect(l.family.short.length, `${l.path}: ${l.family.short}`).toBeLessThanOrEqual(14)
      }
    }
  })

  it('旧方法和停更名单在最后一组折叠，搜索可找回原地址', () => {
    const archived = INVEST_GROUPS[INVEST_GROUPS.length - 1]
    expect(archived.id).toBe('archived')
    expect(archived.collapsed).toBe(true)
    expect(archived.links.map(l => l.path)).toEqual(['/trading-philosophy', '/investment-strategy', '/mainland-investment-targets', '/lab/etf-macd-good', '/lab/etf-hs300-timing', '/lab/etf-watch-pool'])
    for (const l of archived.links) {
      expect(l.archived, l.path).toContain('存档')
      expect(searchPages(l.label)).toContainEqual(expect.objectContaining({ path: l.path, archived: true }))
    }
    expect(searchPages('沪深300择时名单')[0].path).toBe('/lab/etf-hs300-timing')
    expect(appSource).toContain('<Route path="/lab/etf-timing-portfolio" element={<Navigate to="/lab/etf-watch-pool" replace />} />')
    expect(paths('signals')).toContain('/lab/etf-uptrend')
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
    for (const query of ['作者的模拟持仓', '模拟持仓', 'wdcc', 'zzdmncc']) {
      expect(searchPages(query)).toContainEqual(expect.objectContaining({ path: '/invest/my-plan', label: '作者的模拟持仓' }))
    }
    for (const q of ['wdcc', '我的持仓']) expect(searchPages(q)[0]?.path).toBe('/invest/returns')
    for (const q of ['wdcl', '我的策略']) expect(searchPages(q)[0]?.path).toBe('/invest/my-rules')
    const hit = searchPages('zhcl')
    expect(hit.some(p => p.path === '/invest/strategy' && p.p === 'zhcl')).toBe(true)
    expect(searchPages('gsyj').some(p => p.path === '/research-notes')).toBe(true)
  })
})


describe('投资总览定位与旧名搜索', () => {
  it('#invest-<组> 锚点优先，其次是 ?section=，默认是今日决策', () => {
    expect(resolveInvestTarget(null, '').desk.id).toBe('plan')
    expect(resolveInvestTarget('lab', '').desk.id).toBe('lab')
    expect(resolveInvestTarget('market', 'verify')).toMatchObject({ groupId: 'verify' })
    expect(resolveInvestTarget('market', 'verify').desk.id).toBe('lab')
    expect(resolveInvestTarget(null, 'not-a-group').desk.id).toBe('plan')
  })

  it('旧 ?section=tools / follow 定位到公司研究里对应的组', () => {
    expect(resolveInvestTarget('tools', '')).toMatchObject({ groupId: 'tools' })
    expect(resolveInvestTarget('tools', '').desk.id).toBe('company')
    expect(resolveInvestTarget('follow', '')).toMatchObject({ groupId: 'candidates' })
    expect(resolveInvestTarget('follow', '').desk.id).toBe('company')
    expect(deskOfGroup('index')?.id).toBe('funds')
  })

  it('旧页名、用途词和旧任务名可以找回入口，且不改全站登记表', () => {
    const rows = INVEST_GROUPS.flatMap(g => g.links.map(l => ({ path: l.path, label: l.label, group: g.title, desc: `${l.desc} ${investSearchExtras(l.path, g.id)}` })))
    const find = (q: string) => searchPages(q, rows).map(p => p.path)
    expect(find('顶级投资人')).toContain('/invest/macro-masters')
    expect(find('估值分析')).toEqual(expect.arrayContaining(['/dcf', '/invest/index-valuation']))
    expect(find('候选与跟踪')).toContain('/earnings')
    expect(find('暗池')).toContain('/invest/us-data')
    expect(find('龙虎榜')).not.toContain('/invest/us-data')
    expect(investSearchExtras('/watch', 'today')).toContain('市场环境')
  })
})

describe('全站搜索别名', () => {
  it('搜「复盘」时个人决策质量排在前列，「本周复盘」直达自由之路', () => {
    const paths = searchPages('复盘').slice(0, 4).map(p => p.path)
    expect(paths).toContain('/invest/decision-quality')
    expect(searchPages('本周复盘')[0].path).toBe('/life')
  })
})
