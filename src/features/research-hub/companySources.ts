/**
 * 个股研究中心 · 一手资料：从 futureTrends.catalog 按严格证券身份筛可展示链接。
 * 匹配不跨 cn / hk / us(ndx/adr)；复合码、未知交易所、借用母公司股票一律排除。
 */

export type SourceKind = 'report' | 'reference' | 'reviewed'

export type CatalogCompany = {
  name: string
  code: string
  role: string
  exposure: string
  evidence: string
  sourceKind: SourceKind
  sourceUrl: string
  sourceTitle: string
}

export type CatalogTrend = {
  id: string
  name: string
  chain: Array<{ link: string; cn: CatalogCompany[]; us: CatalogCompany[] }>
}

export type CatalogFile = {
  asOf?: string
  updatedAt?: string
  trends: CatalogTrend[]
}

/** 展示分类：监管原件 vs 发行人产品/业务页（二者不混标） */
export type SourceClass = 'filing' | 'issuer' | 'regulator'

export type CompanySourceItem = {
  url: string
  title: string
  kind: SourceKind
  sourceClass: SourceClass
  /** 来源定位：监管披露原件 / 发行人产品或业务页 */
  originLabel: string
  /** 目录内的证据边界摘要（截断前） */
  evidence: string
  companyName: string
  code: string
  trendId: string
  trendName: string
  link: string
}

export type CompanySourcesView = {
  asOf: string | null
  updatedAt: string | null
  items: CompanySourceItem[]
}

type Filing = { url: string; title: string; asOf: string }
type Unit = { source: string; sourceFiled: string; sourceForm: string }
type DisplayItem = Pick<CompanySourceItem, 'url' | 'title' | 'sourceClass' | 'originLabel' | 'trendName' | 'link'>

/** 来源限本证券估值引用和本证券交易单位披露。相同原文保留目录里带页码的版本。 */
export function withCompanyFilings(view: CompanySourcesView, filings: Filing[], unit?: Unit) {
  const items: DisplayItem[] = [...view.items]
  const seen = new Set(items.map(item => item.url.split('#')[0]))
  function add(doc: Filing, usage: string) {
    const key = doc.url.split('#')[0]
    if (seen.has(key) || classifySourceUrl(doc.url) !== 'filing') return
    seen.add(key)
    items.push({ url: doc.url, title: doc.title, sourceClass: 'filing', originLabel: '监管披露原件', trendName: usage, link: doc.asOf })
  }
  for (const doc of filings) add(doc, '估值依据')
  if (unit) add({ url: unit.source, title: unit.sourceForm + ' · 上市证券与交易单位', asOf: unit.sourceFiled }, '交易单位核验')
  return { ...view, items }
}

const KIND_OK = new Set<string>(['report', 'reference', 'reviewed'])

const FILING_HOSTS = new Set([
  'www.sec.gov',
  'static.cninfo.com.cn',
  'www1.hkexnews.hk',
  'www.hkexnews.hk',
])

/** 检索页、Notion、访谈聚合等：不得标成可展示原件/发行人页 */
const BLOCKED_HOST = /(?:^|\.)notion\.(?:so|site)$/i
const BLOCKED_PATH =
  /\/edgar\/browse|\/disclosure\/stock|equities-quote|\/new\/disclosure|companyinfo\/?\?|\/interview\//i

// 只给已核实的公司域名标发行人。新增域名时需要先核实主体。
const ISSUER_HOSTS = new Set([
  'developer.nvidia.com', 'www.cerebras.ai', 'www.micron.com', 'www.vertiv.com',
  'www.coherent.com', 'www.lumentum.com', 'www.robosense.ai', 'ir.aurora.tech',
  'www.nxp.com', 'www.onsemi.com', 'www.intuitive.com', 'www.symbotic.com',
  'www.teradyne.com', 'www.akesobio.com', 'legendbiotech.com', 'www.alnylam.com',
  'www.genscript.com', 'ir.spacex.com', 'ir.ehang.com', 'www.catl.com',
  'ir.solidpowerbattery.com', 'investors.centrusenergy.com', 'www.dupont.com',
  'www.ionq.com', 'www.cathaybiotech.com', 'investors.twistbioscience.com', 'ir.quantinuum.com',
])

const BORROW_CODE = /母公司|无独立|非独立|待核|勿沿用|私营|未上市|非上市/
const COMPOUND_SEP = /\s*\/\s*/

export function normalizeMarket(market: string): 'cn' | 'hk' | 'us' | null {
  const m = market.trim().toLowerCase()
  if (m === 'cn') return 'cn'
  if (m === 'hk') return 'hk'
  if (m === 'us' || m === 'ndx' || m === 'adr') return 'us'
  return null
}

/** 港股数字身份：700 / 0700 / 00700 / 0700.HK → 0700 */
export function normalizeHkDigits(raw: string): string | null {
  const t = raw.trim().toUpperCase()
  const m = t.match(/^0*(\d{1,5})(?:\.HK)?$/)
  if (!m) return null
  const core = m[1]
  if (core.length > 4) return null
  return core.padStart(4, '0')
}

export type Venue = 'cn' | 'hk' | 'us'

/**
 * 解析单一、无歧义的证券身份。复合码（含 /）、括号说明、未知交易所 → null。
 */
export function parseStrictIdentity(code: string): { venue: Venue; key: string } | null {
  const raw = code.trim()
  if (!raw || COMPOUND_SEP.test(raw) || BORROW_CODE.test(raw) || /[（(]/.test(raw)) return null

  if (/^\d{6}$/.test(raw)) return { venue: 'cn', key: raw }

  // 仅接受纯数字港股码或 NNNN.HK；拒绝 000660.KS 等
  if (/^\d{1,5}$/.test(raw) || /^\d{4}\.HK$/i.test(raw)) {
    const hk = normalizeHkDigits(raw)
    if (hk) return { venue: 'hk', key: hk }
  }

  // 美股等拉丁代码：拒绝带交易所后缀（.KS .TW .PA .CO .TO …）
  if (/^[A-Za-z][A-Za-z0-9.-]*$/.test(raw) && !/\.[A-Za-z]{1,3}$/.test(raw)) {
    return { venue: 'us', key: raw.toUpperCase() }
  }

  return null
}

export function identitiesMatch(
  requestMarket: string,
  requestCode: string,
  catalogCode: string,
): boolean {
  const market = normalizeMarket(requestMarket)
  if (!market) return false
  const want = parseStrictIdentity(requestCode)
  const have = parseStrictIdentity(catalogCode)
  if (!want || !have) return false
  if (want.venue !== market || have.venue !== market) return false
  return want.key === have.key
}

function safeHttpsUrl(raw: string): URL | null {
  try {
    const u = new URL(raw)
    if (u.protocol !== 'https:') return null
    if (u.username || u.password) return null
    return u
  } catch {
    return null
  }
}

export function classifySourceUrl(url: string): SourceClass | null {
  const u = safeHttpsUrl(url)
  if (!u) return null
  if (BLOCKED_HOST.test(u.hostname) || BLOCKED_PATH.test(`${u.pathname}${u.search}`)) return null

  if (FILING_HOSTS.has(u.hostname)) {
    if (u.hostname === 'www.sec.gov') {
      if (!/^\/Archives\/edgar\/data\//i.test(u.pathname)) return null
      return 'filing'
    }
    if (u.hostname === 'static.cninfo.com.cn') {
      if (!/^\/finalpage\//i.test(u.pathname)) return null
      return 'filing'
    }
    // hkexnews：只要是 https 上市文件路径；拒绝站内检索壳
    if (!/listedco\/listconews/i.test(u.pathname) && !/\.pdf$/i.test(u.pathname)) return null
    return 'filing'
  }

  if (['www.sse.com.cn', 'english.sse.com.cn', 'big5.sse.com.cn'].includes(u.hostname)
    && /\/(disclosure|news)\/.+\.(pdf|shtml)$/i.test(u.pathname)) return 'regulator'
  if (u.hostname === 'www.fda.gov' && u.pathname.startsWith('/news-events/press-announcements/')) return 'regulator'
  return ISSUER_HOSTS.has(u.hostname) ? 'issuer' : null
}

function originLabel(sourceClass: SourceClass, kind: SourceKind): string {
  if (sourceClass === 'regulator') return '监管机构或交易所公告'
  if (sourceClass === 'filing') {
    if (kind === 'report') return '监管披露原件'
    if (kind === 'reference') return '监管披露核对件'
    return '监管披露（已查阅）'
  }
  if (kind === 'report') return '发行人资料（目录标为报告，按产品/业务页展示）'
  if (kind === 'reference') return '发行人产品/业务核对页'
  return '发行人产品/业务页'
}

export function flattenCatalog(catalog: CatalogFile): Array<CatalogCompany & { trendId: string; trendName: string; link: string }> {
  const out: Array<CatalogCompany & { trendId: string; trendName: string; link: string }> = []
  for (const trend of catalog.trends ?? []) {
    for (const chain of trend.chain ?? []) {
      for (const c of [...(chain.cn ?? []), ...(chain.us ?? [])]) {
        out.push({ ...c, trendId: trend.id, trendName: trend.name, link: chain.link })
      }
    }
  }
  return out
}

/**
 * 按严格身份匹配并过滤可展示一手资料；按 URL 去重（保留首次出现的标题/定位）。
 */
export function collectCompanySources(
  catalog: CatalogFile,
  market: string,
  code: string,
): CompanySourcesView {
  const asOf = typeof catalog.asOf === 'string' ? catalog.asOf : null
  const updatedAt = typeof catalog.updatedAt === 'string' ? catalog.updatedAt : null
  const items: CompanySourceItem[] = []
  const seen = new Set<string>()

  for (const row of flattenCatalog(catalog)) {
    if (!KIND_OK.has(row.sourceKind)) continue
    if (!identitiesMatch(market, code, row.code)) continue
    const sourceClass = classifySourceUrl(row.sourceUrl)
    if (!sourceClass) continue
    // 发行人页只收 reference/reviewed，避免把「研究观点」式 report 误标产品页
    if (sourceClass === 'issuer' && row.sourceKind === 'report') continue
    const key = row.sourceUrl.split('#')[0]
    if (seen.has(key)) continue
    seen.add(key)
    items.push({
      url: row.sourceUrl,
      title: row.sourceTitle || row.name,
      kind: row.sourceKind,
      sourceClass,
      originLabel: originLabel(sourceClass, row.sourceKind),
      evidence: row.evidence,
      companyName: row.name,
      code: row.code,
      trendId: row.trendId,
      trendName: row.trendName,
      link: row.link,
    })
  }

  return { asOf, updatedAt, items }
}

/** 覆盖统计：可被严格身份命中且至少有一条可展示链接的代码集合 */
export function coverageStats(catalog: CatalogFile): {
  entries: number
  strictIdentities: number
  withSources: number
  byVenue: Record<Venue, { identities: number; withSources: number }>
  samples: Record<string, number>
} {
  const rows = flattenCatalog(catalog)
  const byVenue: Record<Venue, { identities: Set<string>; withSources: Set<string> }> = {
    cn: { identities: new Set(), withSources: new Set() },
    hk: { identities: new Set(), withSources: new Set() },
    us: { identities: new Set(), withSources: new Set() },
  }
  const samples: Record<string, number> = {
    'us:NVDA': 0,
    'us:AMD': 0,
    'cn:000988': 0,
    'cn:300666': 0,
    'hk:0700': 0,
    'hk:9988': 0,
    'adr:BABA': 0,
  }

  for (const row of rows) {
    const id = parseStrictIdentity(row.code)
    if (!id) continue
    byVenue[id.venue].identities.add(id.key)
    const view = collectCompanySources(catalog, id.venue, id.venue === 'hk' ? `${id.key}.HK` : id.key)
    if (view.items.length > 0) byVenue[id.venue].withSources.add(id.key)
  }

  for (const key of Object.keys(samples)) {
    const [m, c] = key.split(':')
    samples[key] = collectCompanySources(catalog, m, c).items.length
  }

  const identities = new Set([
    ...[...byVenue.cn.identities].map(k => `cn:${k}`),
    ...[...byVenue.hk.identities].map(k => `hk:${k}`),
    ...[...byVenue.us.identities].map(k => `us:${k}`),
  ])
  const withSources = new Set([
    ...[...byVenue.cn.withSources].map(k => `cn:${k}`),
    ...[...byVenue.hk.withSources].map(k => `hk:${k}`),
    ...[...byVenue.us.withSources].map(k => `us:${k}`),
  ])

  return {
    entries: rows.length,
    strictIdentities: identities.size,
    withSources: withSources.size,
    byVenue: {
      cn: { identities: byVenue.cn.identities.size, withSources: byVenue.cn.withSources.size },
      hk: { identities: byVenue.hk.identities.size, withSources: byVenue.hk.withSources.size },
      us: { identities: byVenue.us.identities.size, withSources: byVenue.us.withSources.size },
    },
    samples,
  }
}

/** 动态加载 catalog，避免打进首包 */
export function loadFutureTrendsCatalog(): Promise<CatalogFile> {
  return import('../../data/futureTrends.catalog.json').then(m => (m as { default: CatalogFile }).default ?? (m as CatalogFile))
}
