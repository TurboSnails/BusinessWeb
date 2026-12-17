import { COMPANY_MARKET_LABEL, INVEST_DESKS, findInvestEntry, type HubGroup, type HubLink, type InvestDesk } from '../../data/siteMap'
import type { SiteIndex } from '../../features/site-search/types'
import { KPL_TABS } from '../../features/market-mood/KplTabs.data'
import { THS_TABS } from '../../features/ths-tabs/ThsTabs.data'
import { JIXING_TABS } from '../../features/jixing-tabs/JixingTabs.data'
import { MASTER_VIEWS } from '../../pages/MacroMasters.data'
import { ATE_TAB_META, MIDDLE_SEG_META } from '../../features/ai-token-economics/tabMeta'
import { NARRATIVE_TAB_META } from '../../features/narrative-engine/tabMeta'
import { FQ_TAB_META } from '../../features/fundamental-quant/tabMeta'
import { TABS as PLAN_TABS } from '../../pages/InvestmentPlan2026.data'

/**
 * 投资全层级定位：投资 / 工作区 / 研究组 / 上级实体 / 当前内容。
 * 工作区与研究组一律从 INVEST_DESKS 查出，不写标题；深页的实体名只用路由里的代号或下面几张轻量静态表，
 * 不加载公司、笔记、博主等全量数据。
 */
export interface TrailCrumb {
  key: string
  label: string
  /** 最后一项（当前内容）没有链接 */
  to?: string
  /** 紧跟名字的一小段说明，如公司代号后的市场、章节序号 */
  hint?: string
  /** 名字暂用通用回退，站点索引（loadSiteIndex）里按这个地址能查到真名 */
  lookup?: string
  /** 链头带这个标记：详情直接挂在工作区下，省掉研究组与入口两级（公司库 › 公司 › 笔记） */
  dropTrunk?: boolean
}

export interface InvestTrail {
  desk: InvestDesk
  group: HubGroup
  link: HubLink
  crumbs: TrailCrumb[]
  /** 当前就在这个入口自己的页面上（不是它下面的详情、记录、章节） */
  atEntry: boolean
  /** 有回退名或未识别的页签：值得再取站点索引精修（只有这些页面才异步取） */
  needsIndex: boolean
}

const trimSlash = (path: string): string => (path.length > 1 ? path.replace(/\/+$/, '') : path)
const safeDecode = (s: string): string => {
  try { return decodeURIComponent(s) } catch { return s }
}

/** 站点地图里的入口挂在另一入口的子路径下（/invest/strategy/spec 之于 /invest/strategy）时的上级入口 */
export function parentLink(link: HubLink, groups: readonly HubGroup[] = INVEST_DESKS.flatMap(d => d.groups)): HubLink | null {
  let best: HubLink | null = null
  for (const group of groups) {
    for (const l of group.links) {
      const base = trimSlash(l.path.split('?')[0])
      if (l.path === link.path || !link.path.startsWith(base + '/')) continue
      if (!best || l.path.length > best.path.length) best = l
    }
  }
  return best
}

// ---- 轻量静态标题 ----
const MASTER_NAMES: Record<string, string> = {
  druckenmiller: '德鲁肯米勒', dalio: '达利欧', marks: '马克斯', 'tudor-jones': '都铎·琼斯', zweig: '茨威格',
  grantham: '格兰瑟姆', soros: '索罗斯', templeton: '邓普顿', kostolany: '科斯托拉尼',
}
const BLOGGER_NAMES: Record<string, string> = { 'jinrongjie-xiaolongnv': '金融街小龙女', 'xinfa-sidao': '心法思道' }
const BOOK_HOME = '/first-book/slow-is-fast'
const BOOK_TITLE = '正念投资'

const labelOfTab = (tabs: readonly { id: string; label: string }[], pathname: string): string | undefined =>
  tabs.find(t => trimSlash(t.id) === trimSlash(pathname))?.label

/** ?tab= / ?view= 在入口页内切换的内容。只收体量很小的清单；没收的页签外层照样定位，只是不再多一级。 */
const QUERY_LABELS: Record<string, { param: string; labels: Record<string, string> }> = {
  '/invest/macro-masters': { param: 'view', labels: Object.fromEntries(MASTER_VIEWS.map(v => [v.id, v.label])) },
  '/investment-plan-2026': { param: 'tab', labels: Object.fromEntries(PLAN_TABS.map(t => [t.id, t.label])) },
  '/future-trends': { param: 'tab', labels: { core: '核心', 'solid-state': '固态电池' } },
  '/invest/fundamental-quant': { param: 'tab', labels: Object.fromEntries(FQ_TAB_META.map(t => [t.id, t.label])) },
  '/invest/narrative': { param: 'tab', labels: Object.fromEntries(NARRATIVE_TAB_META.map(t => [t.id, t.label])) },
  '/invest/ai-token-economics': { param: 'tab', labels: Object.fromEntries(ATE_TAB_META.map(t => [t.id, t.label])) },
}

const AI_TOKEN_PATH = '/invest/ai-token-economics'

type Chain = Omit<TrailCrumb, 'key'>[]

/** 入口之下的详情：返回入口后面的实体链，最后一项是当前内容 */
function detailChain(pathname: string): Chain | null {
  const path = trimSlash(pathname)
  let m: RegExpMatchArray | null

  // 公司笔记：公司库 › 公司 › 研究笔记
  if ((m = path.match(/^\/research-notes\/company\/([^/]+)\/([^/]+)\/notes$/))) {
    const market = safeDecode(m[1])
    const code = safeDecode(m[2])
    return [
      { label: '公司库', dropTrunk: true, to: `/research-notes?tab=companies&m=${encodeURIComponent(market)}` },
      { label: code, to: `/research-notes/${m[1]}/${m[2]}`, hint: COMPANY_MARKET_LABEL[market as keyof typeof COMPANY_MARKET_LABEL] },
      { label: '研究笔记' },
    ]
  }
  if ((m = path.match(/^\/research-notes\/([^/]+)\/([^/]+)$/))) {
    const market = safeDecode(m[1])
    return [
      { label: '公司库', dropTrunk: true, to: `/research-notes?tab=companies&m=${encodeURIComponent(market)}` },
      { label: safeDecode(m[2]), hint: COMPANY_MARKET_LABEL[market as keyof typeof COMPANY_MARKET_LABEL] },
    ]
  }

  if (path === '/grid-trading/records') return [{ label: '记录列表' }]
  if (/^\/grid-trading\/records\/[^/]+$/.test(path)) return [{ label: '记录列表', to: '/grid-trading/records' }, { label: '记录详情' }]

  // 我的书：《正念投资》全书目录；阅读页与章节页（两种地址）回到目录
  if (path === BOOK_HOME) return [{ label: BOOK_TITLE }]
  if ((m = path.match(/^\/first-book\/(?:read\/)?([^/]+)$/))) {
    const file = safeDecode(m[1])
    const stem = file.replace(/\.md$/i, '')
    const split = stem.match(/^(第\d+章|开篇|专题)[-\s]+(.+)$/)
    return [
      { label: BOOK_TITLE, to: BOOK_HOME },
      { label: split ? split[2] : stem, hint: split?.[1], lookup: `/first-book/read/${encodeURIComponent(file)}` },
    ]
  }

  // 主题研究：固态电池公司与其他主题公司（id 是内部编号，名字等索引；取不到时用通用名）
  if ((m = path.match(/^\/future-trends\/solid-state\/([^/]+)$/))) {
    return [{ label: '固态电池', to: '/future-trends?tab=solid-state' }, { label: '固态电池公司', lookup: path }]
  }
  if ((m = path.match(/^\/future-trends\/company\/([^/]+)$/))) return [{ label: '主题公司', lookup: path }]

  if ((m = path.match(/^\/invest\/blogger-views\/([^/]+)$/))) return [BLOGGER_NAMES[m[1]] ? { label: BLOGGER_NAMES[m[1]] } : { label: '博主观点', lookup: path }]
  if ((m = path.match(/^\/invest\/macro-masters\/([^/]+)$/))) return [MASTER_NAMES[m[1]] ? { label: MASTER_NAMES[m[1]] } : { label: '宏观大师', lookup: path }]
  if ((m = path.match(/^\/notes\/([^/]+)$/))) {
    const code = m[1].match(/^(\d{5,6})-/)?.[1]
    return [{ label: code ? `${code} 笔记` : '研究笔记', lookup: path }]
  }

  // 三个带自己页签的页面：开盘啦、同花顺、今天几星
  if (path.startsWith('/market-mood/')) { const label = labelOfTab(KPL_TABS, path); return label ? [{ label }] : null }
  if (path.startsWith('/ths-mood/')) { const label = labelOfTab(THS_TABS, path); return label ? [{ label }] : null }
  if (path.startsWith('/jixing/')) { const label = labelOfTab(JIXING_TABS, path); return label ? [{ label }] : null }
  return null
}

/** 站点地图没有登记、但属于投资的旧页面：挂在哪个入口下 */
const ORPHANS: { path: string; parent: string; label: string }[] = [
  { path: '/etf-review/legacy', parent: '/train/', label: 'ETF 复盘（旧版）' },
]

export function resolveInvestTrail(pathname: string, search = ''): InvestTrail | null {
  const params = new URLSearchParams(search)
  const here = trimSlash(pathname)
  if (here === '/invest' || here === '/invest/start') return null

  const local = here === '/invest/my-plan' && params.get('view') === 'local'
  let entry = findInvestEntry(local ? pathname + '?view=local' : pathname)
  let orphan: (typeof ORPHANS)[number] | undefined
  if (!entry) {
    orphan = ORPHANS.find(o => o.path === here)
    const parent = orphan && INVEST_DESKS.flatMap(d => d.groups).flatMap(g => g.links.map(link => ({ group: g, link }))).find(e => e.link.path === orphan!.parent)
    if (!parent) return null
    entry = parent
  }
  const { group, link } = entry
  const desk = INVEST_DESKS.find(d => d.groups.includes(group)) ?? INVEST_DESKS.find(d => d.groups.some(g => g.id === group.id))
  if (!desk) return null

  const crumbs: Chain = [
    { label: '投资', to: '/invest' },
    { label: desk.title, to: `/invest?section=${desk.id}` },
    { label: group.title, to: `/invest?section=${desk.id}#invest-${group.id}` },
  ]

  const inGroup = group.links.includes(link)
  const linkBase = trimSlash(link.path.split('?')[0])
  let atEntry = inGroup && here === linkBase
  let needsIndexForQuery = false
  const up = inGroup ? parentLink(link) : group.links.find(l => trimSlash(l.path) === trimSlash(link.path)) ?? null

  if (orphan) {
    crumbs.push({ label: link.label, to: link.path }, { label: orphan.label })
    atEntry = false
  } else if (!inGroup) {
    // 每日分析旧版这类由 findInvestEntry 合成的入口：上级是站点地图里的真入口
    const real = parentLink(link) ?? up
    if (real) crumbs.push({ label: real.label, to: real.path })
    crumbs.push({ label: link.label })
  } else {
    if (up) crumbs.push({ label: up.label, to: up.path })
    const chain = atEntry ? null : detailChain(pathname)
    // 带 ?tab= 的页签入口（候选池 ?tab=research）：当前内容用查询串对应的那一项
    const queryLink = atEntry ? group.links.find(l => {
      const [base, query] = l.path.split('?')
      return !!query && base === link.path && [...new URLSearchParams(query)].every(([k, v]) => params.get(k) === v)
    }) : undefined
    const queryNamed = atEntry && !queryLink ? QUERY_LABELS[link.path] : undefined
    const sub = queryNamed ? queryNamed.labels[params.get(queryNamed.param) ?? ''] : undefined
    // 站点地图和静态表都没认出来的 ?tab= / ?view=：等索引里的页签名
    if (atEntry && !queryLink && !sub && (params.get('tab') || params.get('view'))) needsIndexForQuery = true
    if (chain?.[0].dropTrunk) {
      crumbs.splice(2)
      crumbs.push(...chain)
    } else if (chain) {
      crumbs.push({ label: link.label, to: link.path }, ...chain)
    } else if (sub && sub !== link.label) {
      const segLabel = link.path === AI_TOKEN_PATH && params.get('tab') === 'middle' ? MIDDLE_SEG_META.find(s => s.id === params.get('seg'))?.label : undefined
      if (segLabel) crumbs.push({ label: link.label, to: link.path }, { label: sub, to: `${link.path}?tab=middle` }, { label: segLabel })
      else crumbs.push({ label: link.label, to: link.path }, { label: sub })
    } else {
      crumbs.push({ label: (queryLink ?? link).label })
    }
  }

  const last = crumbs.length - 1
  return {
    desk, group, link, atEntry,
    needsIndex: needsIndexForQuery || crumbs.some(c => c.lookup),
    crumbs: crumbs.map(({ dropTrunk: _drop, ...c }, i) => ({ ...c, key: `${i}:${c.label}`, to: i === last ? undefined : c.to })),
  }
}

// ---- 用站点索引精修名字（只有 needsIndex 的页面才会调用） ----
const sameUrl = (a: string, b: string): boolean => safeDecode(a) === safeDecode(b)

/** 长标题只留冒号前的主名（「家庭财务底座：保障、负债……」→「家庭财务底座」） */
function shortTitle(title: string): string {
  const head = title.split(/[：:]/)[0].trim()
  return title.length > 18 && head.length >= 2 ? head : title
}

export function refineTrail(trail: InvestTrail, index: Pick<SiteIndex, 'entries'>, pathname: string, search: string): InvestTrail {
  if (!trail.needsIndex) return trail
  const crumbs = trail.crumbs.map(c => {
    if (!c.lookup) return c
    const hit = index.entries.find(e => sameUrl(e.u, c.lookup!))
    return hit ? { ...c, label: shortTitle(hit.t), lookup: undefined } : c
  })
  // 入口页内的未知页签：按 ?tab= / ?view= 找索引里同地址的页签条目
  const params = new URLSearchParams(search)
  const key = params.get('tab') ? 'tab' : params.get('view') ? 'view' : ''
  if (trail.atEntry && key) {
    const target = `${trimSlash(pathname)}?${key}=${params.get(key)}`
    const hit = index.entries.find(e => ['tab', 'trend', 'industry', 'strategy'].includes(e.k) && sameUrl(e.u, target))
    const current = crumbs[crumbs.length - 1]
    if (hit && hit.t !== current.label) {
      const last = crumbs.length - 1
      crumbs.splice(last, 1, { ...current, to: trail.link.path }, { key: `${last + 1}:${hit.t}`, label: shortTitle(hit.t) })
      crumbs[crumbs.length - 1] = { ...crumbs[crumbs.length - 1], to: undefined }
    }
  }
  return { ...trail, crumbs, needsIndex: false }
}
