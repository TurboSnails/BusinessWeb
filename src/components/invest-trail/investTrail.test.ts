import { describe, expect, it } from 'vitest'
import { INVEST_DESKS } from '../../data/siteMap'
import { KPL_TABS, KPL_TAB_GROUPS } from '../../features/market-mood/KplTabs.data'
import { THS_TABS, THS_TAB_GROUPS } from '../../features/ths-tabs/ThsTabs.data'
import { JIXING_TABS, JIXING_TAB_GROUPS } from '../../features/jixing-tabs/JixingTabs.data'
import type { SiteIndexEntry } from '../../features/site-search/types'
import { groupTabItems } from './groupTabs'
import { refineTrail, resolveInvestTrail } from './investTrail'

const labels = (path: string, search = ''): string[] | undefined => resolveInvestTrail(path, search)?.crumbs.map(c => c.label)

describe('resolveInvestTrail', () => {
  it('站点地图里的每个入口都落在自己的工作区与研究组，当前项是最后一级且不是链接', () => {
    for (const desk of INVEST_DESKS) for (const group of desk.groups) for (const link of group.links) {
      // /ai/ai-skills 在 /ai 之下：外框按原规则不处理（站点地图仍把它列在方法与档案）
      if (link.path.startsWith('/ai/')) continue
      const [path, query = ''] = link.path.split('?')
      const trail = resolveInvestTrail(path, query ? '?' + query : '')
      expect(trail, link.path).not.toBeNull()
      expect(trail!.desk.id, link.path).toBe(desk.id)
      expect(trail!.group.id, link.path).toBe(group.id)
      const [home, deskCrumb, groupCrumb] = trail!.crumbs
      expect([home.to, deskCrumb.to, groupCrumb.to]).toEqual(['/invest', `/invest?section=${desk.id}`, `/invest?section=${desk.id}#invest-${group.id}`])
      expect([deskCrumb.label, groupCrumb.label]).toEqual([desk.title, group.title])
      expect(trail!.crumbs.at(-1)!.to).toBeUndefined()
    }
  })

  it('不属于投资的页面、/invest 总览与自带面包屑的 /invest/start 没有外框', () => {
    for (const p of ['/', '/ai', '/ai/ai-skills', '/life', '/about', '/blog', '/nope', '/invest', '/invest/start']) expect(resolveInvestTrail(p), p).toBeNull()
  })

  it('公司笔记返回对应公司，公司再回对应市场的公司库', () => {
    const trail = resolveInvestTrail('/research-notes/company/hk/00700/notes')!
    expect(trail.crumbs.map(c => c.label)).toEqual(['投资', trail.desk.title, '公司库', '00700', '研究笔记'])
    expect(trail.crumbs.map(c => c.to).slice(2)).toEqual(['/research-notes?tab=companies&m=hk', '/research-notes/hk/00700', undefined])
    expect(trail.crumbs[3].hint).toBe('港股')
    expect(trail.atEntry).toBe(false)
  })

  it('公司详情是 公司库 › 代号（市场）', () => {
    expect(labels('/research-notes/us/AAPL')!.slice(2)).toEqual(['公司库', 'AAPL'])
    expect(resolveInvestTrail('/research-notes/us/AAPL')!.crumbs.at(-1)!.hint).toBe('标普500')
  })

  it('网格记录：网格交易 › 记录列表 › 记录详情，不显示内部编号', () => {
    expect(labels('/grid-trading/records')!.slice(3)).toEqual(['网格交易', '记录列表'])
    const t = resolveInvestTrail('/grid-trading/records/1234567890abcdef')!
    expect(t.crumbs.map(c => c.label).slice(3)).toEqual(['网格交易', '记录列表', '记录详情'])
    expect(t.crumbs[4].to).toBe('/grid-trading/records')
  })

  it('《正念投资》全书目录与章节：章节页（两种地址）有指向目录的上级链接', () => {
    expect(labels('/first-book')!.slice(3)).toEqual(['我的书'])
    const home = resolveInvestTrail('/first-book/slow-is-fast')!
    expect(home.crumbs.map(c => c.label).slice(3)).toEqual(['我的书', '正念投资'])
    expect(home.crumbs[3].to).toBe('/first-book')
    for (const p of ['/first-book/read/第1章-全球投资地图.md', '/first-book/%E7%AC%AC1%E7%AB%A0-%E5%85%A8%E7%90%83%E6%8A%95%E8%B5%84%E5%9C%B0%E5%9B%BE.md']) {
      const t = resolveInvestTrail(p)!
      expect(t.crumbs.map(c => c.label).slice(3), p).toEqual(['我的书', '正念投资', '全球投资地图'])
      expect(t.crumbs[4].to, p).toBe('/first-book/slow-is-fast')
      expect(t.crumbs.at(-1)!.hint, p).toBe('第1章')
    }
    expect(labels('/first-book/read/专题-家庭财务底座.md')!.at(-1)).toBe('家庭财务底座')
  })

  it('主题研究两类详情：内部编号不进面包屑，先用通用名', () => {
    const solid = resolveInvestTrail('/future-trends/solid-state/000408-sz')!
    expect(solid.crumbs.map(c => c.label).slice(3)).toEqual(['主题研究', '固态电池', '固态电池公司'])
    expect(solid.crumbs[4].to).toBe('/future-trends?tab=solid-state')
    const co = resolveInvestTrail('/future-trends/company/listed-000099')!
    expect(co.crumbs.map(c => c.label).slice(3)).toEqual(['主题研究', '主题公司'])
    expect(co.needsIndex).toBe(true)
    expect(co.crumbs.map(c => c.label + (c.hint ?? '')).join('|')).not.toContain('listed-000099')
  })

  it('博主、宏观大师、笔记详情识别具体当前项；未知项用通用名并等索引', () => {
    expect(labels('/invest/blogger-views/xinfa-sidao')!.slice(3)).toEqual(['博主观点整理', '心法思道'])
    expect(labels('/invest/macro-masters/dalio')!.slice(3)).toEqual(['宏观大师', '达利欧'])
    expect(resolveInvestTrail('/invest/macro-masters/dalio')!.needsIndex).toBe(false)
    expect(labels('/invest/macro-masters/future-master')!.at(-1)).toBe('宏观大师')
    expect(labels('/notes/159146-electric-power-etf-analysis')!.slice(3)).toEqual(['ETF 与行业研究笔记', '159146 笔记'])
    expect(labels('/notes/some-etf')!.at(-1)).toBe('研究笔记')
  })

  it('开盘啦 14 项、同花顺 8 项、今天几星 7 项的子页都认得具体页名并回到各自入口', () => {
    expect(KPL_TABS).toHaveLength(14)
    for (const t of KPL_TABS.filter(t => t.id !== '/market-mood')) {
      const trail = resolveInvestTrail(t.id)!
      expect(trail.crumbs.slice(-2).map(c => c.label), t.id).toEqual(['开盘啦', t.label])
      expect(trail.crumbs.at(-2)!.to).toBe('/market-mood')
      expect(trail.atEntry).toBe(false)
    }
    for (const t of THS_TABS.filter(t => t.id !== '/ths-mood')) expect(labels(t.id)!.slice(-2), t.id).toEqual(['同花顺', t.label])
    for (const t of JIXING_TABS.filter(t => t.id !== '/jixing')) expect(labels(t.id)!.slice(-2), t.id).toEqual(['今天几星', t.label])
    expect(resolveInvestTrail('/market-mood')!.atEntry).toBe(true)
  })

  it('每日分析旧版挂在每日分析下；/etf-review/legacy 可回 Train', () => {
    expect(labels('/daily-analysis/legacy')!.slice(3)).toEqual(['A股每日复盘', '每日分析 · 历史旧版'])
    const t = resolveInvestTrail('/etf-review/legacy')!
    expect(t.crumbs.slice(3).map(c => c.label)).toEqual(['Train 策略', 'ETF 复盘（旧版）'])
    expect(t.crumbs[3].to).toBe('/train/')
  })

  it('说明书挂在综合策略之下', () => {
    expect(labels('/invest/strategy/spec')!.slice(3)).toEqual(['综合策略', '策略说明书'])
    expect(resolveInvestTrail('/invest/strategy/spec')!.atEntry).toBe(true)
  })

  it('?tab= / ?view= 的外层定位：站点地图里的页签用页签名，其余小清单用静态名，未知值不多加一级', () => {
    expect(labels('/candidates', '?tab=research')!.at(-1)).toBe('研究筛出')
    expect(labels('/monitor', '?tab=market-cycle')!.at(-1)).toBe('市场周期')
    expect(labels('/invest/index-valuation', '?tab=bogle')!.at(-1)).toBe('伯格预期收益')
    expect(labels('/invest/my-plan', '?view=local')!.at(-1)).toBe('本机计划')
    expect(labels('/invest/macro-masters', '?view=top')!.slice(-2)).toEqual(['宏观大师', '六位精简版'])
    expect(labels('/invest/macro-masters', '?view=all')!.slice(-2)).toEqual(['宏观大师', '九位全览'])
    expect(labels('/invest/macro-masters')!.at(-1)).toBe('宏观大师')
    expect(labels('/future-trends', '?tab=solid-state')!.slice(-2)).toEqual(['主题研究', '固态电池'])
    expect(labels('/future-trends', '?tab=unknown')!.at(-1)).toBe('主题研究')
    expect(labels('/invest/fundamental-quant', '?tab=handbook')!.slice(-2)).toEqual(['基本面量化', '方法手册'])
    expect(labels('/invest/us-data', '?tab=whatever')!.at(-1)).toBe('美股数据中心')
    expect(labels('/research-notes', '?tab=companies&m=cn')!.at(-1)).toBe('公司研究')
  })

  it('用站点索引精修：主题公司、固态公司、笔记、章节、未知页签', () => {
    const index = {
      entries: ([
        { id: 'a', u: '/future-trends/company/listed-000099', t: '中信海直', k: 'trend-company', c: 'x' },
        { id: 'b', u: '/future-trends/solid-state/000408-sz', t: '藏格矿业', k: 'solid-company', c: 'x' },
        { id: 'c', u: '/notes/159146-electric-power-etf-analysis', t: '159146 电力ETF华宝：估值、持仓与趋势全面分析（完善版）', k: 'note', c: 'x' },
        { id: 'd', u: '/first-book/read/%E4%B8%93%E9%A2%98-%E5%AE%B6%E5%BA%AD%E8%B4%A2%E5%8A%A1%E5%BA%95%E5%BA%A7.md', t: '家庭财务底座：保障、负债、税收优惠账户与多个目标', k: 'chapter', c: 'x' },
        { id: 'e', u: '/invest/us-data?tab=breadth', t: '市场宽度', k: 'tab', c: 'x' },
      ] as SiteIndexEntry[]),
    }
    const refine = (path: string, search = '') => refineTrail(resolveInvestTrail(path, search)!, index, path, search).crumbs.map(c => c.label).slice(3)
    expect(refine('/future-trends/company/listed-000099')).toEqual(['主题研究', '中信海直'])
    expect(refine('/future-trends/solid-state/000408-sz')).toEqual(['主题研究', '固态电池', '藏格矿业'])
    expect(refine('/notes/159146-electric-power-etf-analysis')).toEqual(['ETF 与行业研究笔记', '159146 电力ETF华宝'])
    expect(refine('/first-book/read/专题-家庭财务底座.md')).toEqual(['我的书', '正念投资', '家庭财务底座'])
    const tab = refineTrail(resolveInvestTrail('/invest/us-data', '?tab=breadth')!, index, '/invest/us-data', '?tab=breadth')
    expect(tab.crumbs.slice(3).map(c => c.label)).toEqual(['美股数据中心', '市场宽度'])
    expect(tab.crumbs.at(-2)!.to).toBe('/invest/us-data')
    expect(tab.crumbs.at(-1)!.to).toBeUndefined()
    // 索引里没有就保持回退名
    expect(refineTrail(resolveInvestTrail('/future-trends/company/none')!, { entries: [] }, '/future-trends/company/none', '').crumbs.at(-1)!.label).toBe('主题公司')
  })

  it('已舍弃入口保留 archived 说明', () => {
    expect(resolveInvestTrail('/trading-philosophy')!.link.archived).toMatch(/已舍弃/)
  })
})

describe('groupTabItems', () => {
  it.each([
    ['开盘啦', KPL_TABS, KPL_TAB_GROUPS, ['盘面', '资金', '板块', '个股事件']],
    ['同花顺', THS_TABS, THS_TAB_GROUPS, ['盘面', '品种与资金', '选股']],
    ['今天几星', JIXING_TABS, JIXING_TAB_GROUPS, ['估值', '跟踪']],
  ])('%s：保留全部页签，按分组连续排列', (_name, tabs, groups, names) => {
    const items = groupTabItems(tabs, groups)
    expect(items.map(i => i.id).sort()).toEqual(tabs.map(t => t.id).sort())
    expect(items.every(i => i.group)).toBe(true)
    // 同组页签相邻，组名顺序与分组表一致
    const order = items.map(i => i.group).filter((g, i, a) => g !== a[i - 1])
    expect(order).toEqual(names)
  })

  it('没写进分组的页签排在最后，不丢', () => {
    const items = groupTabItems([{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], [{ group: 'G', ids: ['b'] }])
    expect(items).toEqual([{ id: 'b', label: 'B', group: 'G' }, { id: 'a', label: 'A' }])
  })
  it('AI Token：页签与 middle 下的子选项都有完整面包屑，查询参数顺序不影响', () => {
    const base = '/invest/ai-token-economics'
    expect(labels(base, '?tab=gpu')!.slice(3)).toEqual(['AI Token 与产业链', 'GPU 租价'])
    const seg = labels(base, '?tab=middle&seg=data')!.slice(3)
    expect(seg).toEqual(['AI Token 与产业链', '推理与数据平台', '数据平台'])
    expect(labels(base, '?seg=data&tab=middle')!.slice(3)).toEqual(seg)
    const trail = resolveInvestTrail(base, '?tab=middle&seg=data')!
    expect(trail.crumbs.map(c => c.to).slice(3)).toEqual([base, `${base}?tab=middle`, undefined])
    expect(trail.needsIndex).toBe(false)
  })

  it('叙事引擎与基本面量化的页签名来自共享清单', () => {
    expect(labels('/invest/narrative', '?tab=backtest')!.at(-1)).toBe('回测中心')
    expect(labels('/invest/fundamental-quant', '?tab=forward')!.at(-1)).toBe('前推跟踪')
  })
})
