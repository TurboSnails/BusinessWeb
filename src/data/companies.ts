import { useCallback, useEffect, useState } from 'react'
import { loadCompanyValuations, type CompanyValuation } from '../features/company-valuation/model'
import { researchKeysOf } from '../features/candidates/identity'
import { loadCompanyShard } from './companyShard'
import { listPayloadDatasetMeta, parseCompanyListPayload, type ListCompany } from './companyList'
import { DataJsonError, loadDataJson } from '../utils/dataJson'
import { unwrapDataset, type DatasetMeta } from '../utils/datasetEnvelope'
import { attachValuation } from './attachValuation'
import { normalizeScenarioList, type ScenarioPrice } from './scenarioPrice'
export type { ListCompany } from './companyList'
// 数据来源：Notion「投资计划 / 标普500分类」及「沪深产业分类」下的公司研究页，汇总于 2026-09-29。
// 仅为个人研究笔记，情景价值与价位均为研究假设，不构成目标价或投资建议。

export type Market = 'us' | 'cn' | 'hk' | 'adr' | 'ndx'

export interface CompanyScenario { name: string; prob?: string; assumption: string; multiple?: string; price: ScenarioPrice; change: string; trigger: string }

export interface Company {
  valuation?: CompanyValuation
  marketRefresh?: {
    adapterVersion?: number
    checkedAt: string
    evidenceCheckedAt?: string
    priceDate: string
    price: number
    currency?: string
    source: string
    originalAsOf: string
    programmatic?: boolean
    tradability?: 'unverified' | 'no-known-restriction'
    quoteDateKind?: 'provider-label' | 'provider-market-time'
    /** 指向 companyMarketSnapshot 的键与收盘日；本轮仍保留 metrics「价格锚点」字符串 */
    priceRef?: { key: string; closeDate: string }
    /** 供应商倍数；缺失为 null（非百分数） */
    trailingPE?: number | null
    forwardPE?: number | null
    low52?: number | null
    high52?: number | null
  }
  code: string
  name: string
  market: Market
  sector: string // 板块分组：us/adr/ndx 为 GICS 一级，cn 为中证一级，hk 为恒生行业（见 sectorTaxonomy.ts）
  batch: string // 研究批次
  theme?: string // cn 主题/来源标签（新能源汽车、AI 算力、高盛增持等），与中证一级 sector 分开
  region?: string // adr 地域/题材分组（海外龙头、中概、新兴市场平台、新上市/热门、美股本土成长）
  rating: string // 条件化评级（专题笔记覆盖的公司为笔记评级，见 noteOverrides.applyNoteRating）
  libraryRating?: string // 被专题笔记评级覆盖前的公司库评级（仅两者不同时存在，公司页小字披露）
  headline: string // 一句话结论
  plainLeadAt?: string // 大白话结论是电脑按最新财报粗算的：用到哪一期财报（YYYY-MM-DD）
  plainLead?: string // 还没按最新财报重看过的公司：用已有数字拼的大白话结论（见 plainLead.ts），原结论仍在 headline
  metrics: [string, string][] // 关键指标
  thesis: string[] // 核心逻辑
  thesisSource?: { title: string; url: `https://${string}` } // 经营假设所依据的公司披露，与行情和估值时点独立
  risk: string[] // 风险 / 证伪
  next: string[] // 后续验证 / 操作参考
  asOf: string // 数据时点与口径
  url?: string // Notion 原页
  // ── 以下为“最终返回标准”的扩展字段，逐步补全（缺则详情页显示“待补充”） ──
  certainty?: string // 确定性：高/中/低 + 依据
  duration?: string // 增长可持续期限
  moat?: string[] // 护城河
  growth?: string[] // 增长来源拆解
  scenarios?: CompanyScenario[] // 情景价是结构化数值（见 scenarioPrice.ts），展示文本用 scenarioPriceText
  ratioNote?: string // 盈亏比推导与概率说明
  discipline?: { zone?: string; add?: string; trim?: string; invalid?: string; position?: string }
  bullBear?: { bull: string; bear: string; verdict: string } // 整理自研究页，非独立对抗检验
  pitfalls?: string[] // 口径与陷阱、[MISSING] 清单
  calendar?: string[] // 后续验证日历
  aiNote?: string // AI 是否为可量化变量
  profile?: string // 公司简介
  segments?: { name: string; share?: string; note?: string }[] // 业务分布
  pros?: string[] // 优势
  cons?: string[] // 缺点
  industry?: string[] // 行业趋势
  auto?: boolean // 程序化研究页：数值部分由脚本按统一规则计算，定性部分为简述
  reviewed?: boolean // 程序化页经人工用最新公告复核过（见指标表「人工复核」行）
  researchReport?: string // 当前复核报告，相对站点根路径
  previousReport?: string // 上一轮复核报告（被新研究接管时保留），相对站点根路径
  evidenceReview?: {
    question: string
    finding: string
    reconciliation: string
    stress: string
    up: string
    down: string
  }
}


/** 读入边界：旧版数据（情景价为字符串）当场转成结构化；已是结构化的原样返回 */
export function withScenarioPrices<T extends { scenarios?: { price: unknown }[] }>(c: T, market?: Market): T {
  if (!c.scenarios?.some(s => typeof s.price === 'string')) return c
  return { ...c, scenarios: normalizeScenarioList(c.scenarios, market) }
}

export const sectorsOf = (list: readonly Pick<Company, 'sector'>[]): string[] => Array.from(new Set(list.map(c => c.sector)))

// ───────── 公司数据全部按市场懒加载：手工研究页在 companyCore（独立 chunk），
// 程序化补全公司（标普500 / 沪深500 成分股等）在 public/data/{market}.json ─────────
const baseCache: Partial<Record<Market, Promise<Company[]>>> = {}
// 只存完整结果（补全 JSON 有效）；部分结果不进此缓存
const genCache: Partial<Record<Market, Promise<Company[]>>> = {}
const resolved: Partial<Record<Market, Company[]>> = {}
const coreOf = (market: Market, codes?: readonly string[]) =>
  import('./companyCore').then(m => m.resolveMarket(market, codes ? { codes } : undefined))

// 估值表按市场只解析一次；详情/列表共享，避免重复 JSON.parse
const valuationCache: Partial<Record<Market, Promise<Map<string, CompanyValuation>>>> = {}
const valuationsOf = (market: Market): Promise<Map<string, CompanyValuation>> => {
  const cached = valuationCache[market]
  if (cached) return cached
  const p = loadCompanyValuations(market)
  valuationCache[market] = p
  const evict = () => { if (valuationCache[market] === p) delete valuationCache[market] }
  // 估值加载器在请求或校验失败时返回空表，后续访问仍可以重试。
  p.then(map => { if (!map.size) evict() }, evict)
  return p
}

// 加载失败（如分包下载中断）时清掉缓存，下次调用可以重试，而不是永远拿到同一个失败结果
function remember(cache: Partial<Record<Market, Promise<Company[]>>>, market: Market, p: Promise<Company[]>): Promise<Company[]> {
  cache[market] = p
  p.catch(() => { if (cache[market] === p) delete cache[market] })
  return p
}

// 只含手工研究页（不拉取程序化补全 JSON）；全量分册，供列表与其它入口
export const loadBaseCompanies = (market: Market): Promise<Company[]> =>
  baseCache[market] ?? remember(baseCache, market, coreOf(market).then(r => r.base))

/** 程序化补全层的加载状态：complete = 补全 JSON 有效（可能为空数组）；partial = 补全 JSON 失败，只含手工研究页 */
export interface CompaniesResult {
  list: Company[]
  partial: boolean
  /** partial 时的失败原因（HTTP 状态、非 JSON 等），供提示与排错 */
  error?: string
}

/** 纳指100 新增公司全部为手工研究页，没有 public/data/ndx.json，不请求（否则开发服务器返回应用壳 HTML） */
const HAS_GENERATED: Record<Market, boolean> = { us: true, cn: true, hk: true, adr: true, ndx: false }

export class CompanyDataError extends Error {}

/** 非 2xx、网络失败、HTML/无效 JSON、非数组都视为失败，不能当成「有效的空数组」 */
// 走共享读取器（并发去重、会话缓存、失败不缓存）；结果是共享对象，下游 merge 只读不改。
// cn.json 约 8 MB，慢网下放宽底层超时。
// 上次读到但形状校验不过的文件：下次跳过会话缓存重新请求（部分结果的「恢复后重试」语义）
const invalidFiles = new Set<string>()
const readCompanyFile = async (name: string): Promise<unknown> => {
  try {
    return await loadDataJson<unknown>(name, { timeoutMs: 180_000, fresh: invalidFiles.has(name) })
  } catch (e) {
    if (e instanceof DataJsonError) throw new CompanyDataError(`HTTP ${e.status ?? '未知'}`)
    if (e instanceof SyntaxError) throw new CompanyDataError('返回内容不是有效 JSON')
    throw new CompanyDataError(`网络失败：${e instanceof Error ? e.message : String(e)}`)
  }
}

// 补全 JSON 的统一外壳（数据日、允许滞后）；页面据此显示数据日期与是否过期。旧文件（没有外壳）为 null。
const generatedMeta: Partial<Record<Market, DatasetMeta | null>> = {}
/** 最近一次成功读到的公司库补全 JSON 外壳（cn.json 等）；未读或旧文件为 null */
export const companyDatasetMeta = (market: Market): DatasetMeta | null => generatedMeta[market] ?? null

const fetchGenerated = async (market: Market): Promise<Company[]> => {
  if (!HAS_GENERATED[market]) return []
  const name = `${market}.json`
  let unwrapped: { meta: DatasetMeta | null; data: unknown }
  try {
    unwrapped = unwrapDataset(await readCompanyFile(name))
  } catch (e) {
    if (e instanceof CompanyDataError) throw e
    invalidFiles.add(name)
    throw new CompanyDataError(e instanceof Error ? e.message : String(e))
  }
  const { meta, data } = unwrapped
  if (!Array.isArray(data)) { invalidFiles.add(name); throw new CompanyDataError('返回内容不是公司数组') }
  invalidFiles.delete(name)
  generatedMeta[market] = meta
  return (data as Company[]).map(c => withScenarioPrices(c, market))
}

// 同一 SPA 中切换沪深详情和公司库时复用下载与解析，失败后允许重试。
let cnGenerated: Promise<Company[]> | undefined
const generatedOf = (market: Market): Promise<Company[]> => {
  if (market !== 'cn') return fetchGenerated(market)
  if (!cnGenerated) {
    const pending = fetchGenerated(market)
    cnGenerated = pending
    pending.catch(() => { if (cnGenerated === pending) cnGenerated = undefined })
  }
  return cnGenerated
}

const generatedResult = (market: Market) => generatedOf(market).then(
  list => ({ ok: true as const, list }),
  (e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }),
)

// 进行中或已完整的结果；部分结果结算后立即移出，下次调用会重新请求补全 JSON
const resultCache: Partial<Record<Market, Promise<CompaniesResult>>> = {}
// 最近一次部分结果：仅用于重新挂载时先显示手工公司，不当作完整数据
const partialResolved: Partial<Record<Market, Company[]>> = {}

export const loadCompaniesResult = (market: Market): Promise<CompaniesResult> => {
  const cached = resultCache[market]
  if (cached) return cached
  const p: Promise<CompaniesResult> = Promise.all([coreOf(market), generatedResult(market), valuationsOf(market)]).then(([core, g, valuations]) => {
    const list = core.merge(g.ok ? g.list : []).map(c => attachValuation(c, valuations.get(c.code)))
    if (g.ok) {
      resolved[market] = list
      delete partialResolved[market]
      genCache[market] = Promise.resolve(list)
      return { list, partial: false }
    }
    partialResolved[market] = list
    return { list, partial: true, error: g.error }
  })
  resultCache[market] = p
  p.then(
    r => { if (r.partial && resultCache[market] === p) delete resultCache[market] },
    () => { if (resultCache[market] === p) delete resultCache[market] },
  )
  return p
}

/** 数组契约保持不变：补全 JSON 失败时返回手工公司（部分列表），但不缓存为完整结果 */
export const loadCompanies = (market: Market): Promise<Company[]> => genCache[market] ?? loadCompaniesResult(market).then(r => r.list)

/** 完整估值表（含方法、来源与推导）；公司库列表只在导出 JSON 时按需加载 */
export const loadMarketValuations = (market: Market): Promise<Map<string, CompanyValuation>> => valuationsOf(market)

// ───────── 公司库列表：精简载荷 data/list/{market}.json（构建期生成，见 vite-plugins/companyList.mjs）─────────
// 精简载荷不可用（缺文件 / SPA HTML 回退 / 校验不过）时回退到上面的全量路径，partial / 重试语义沿用全量路径。
// 列表结果单独缓存，不写入 resolved：详情页和其它入口仍拿完整公司数据。
export interface CompanyListResult {
  list: ListCompany[]
  partial: boolean
  error?: string
}

const fetchCompanyList = async (market: Market): Promise<ListCompany[]> => {
  const name = `list/${market}.json`
  const data = await readCompanyFile(name)
  const list = parseCompanyListPayload(data, market)
  if (!list) { invalidFiles.add(name); throw new CompanyDataError('返回内容不是公司库列表载荷') }
  invalidFiles.delete(name)
  // 列表载荷带着补全 JSON 的外壳：只读列表的页面（候选池、大师持仓）也能显示公司库行情的数据日期
  const meta = listPayloadDatasetMeta(data)
  if (meta) generatedMeta[market] = meta
  return list
}

const listResultCache: Partial<Record<Market, Promise<CompanyListResult>>> = {}
const listResolved: Partial<Record<Market, ListCompany[]>> = {}
const listPartialResolved: Partial<Record<Market, ListCompany[]>> = {}

export const loadCompanyListResult = (market: Market): Promise<CompanyListResult> => {
  const cached = listResultCache[market]
  if (cached) return cached
  const p: Promise<CompanyListResult> = fetchCompanyList(market).then(
    list => ({ list, partial: false }),
    () => loadCompaniesResult(market),
  ).then(result => {
    if (result.partial) listPartialResolved[market] = result.list
    else {
      listResolved[market] = result.list
      delete listPartialResolved[market]
    }
    return result
  })
  listResultCache[market] = p
  p.then(
    r => { if (r.partial && listResultCache[market] === p) delete listResultCache[market] },
    () => { if (listResultCache[market] === p) delete listResultCache[market] },
  )
  return p
}

export interface UseCompanyListState extends Omit<UseCompaniesState, 'list'> {
  list: ListCompany[]
}

/** 公司库列表（/research-notes 公司库）用：字段只够列表展示、筛选、计数与估值格子；详情请用 useCompanyDetailCompanies */
export function useCompanyList(market: Market, enabled = true): UseCompanyListState {
  const [list, setList] = useState<ListCompany[]>(() => listResolved[market] ?? listPartialResolved[market] ?? [])
  const [loading, setLoading] = useState(enabled && !listResolved[market])
  const [failed, setFailed] = useState(false)
  const [partial, setPartial] = useState(() => !listResolved[market] && !!listPartialResolved[market])
  const [attempt, setAttempt] = useState(0)
  const [activeKey, setActiveKey] = useState<string | undefined>(enabled ? market : undefined)
  useEffect(() => {
    if (!enabled) { setActiveKey(undefined); return }
    let alive = true
    setActiveKey(market)
    if (listResolved[market]) { setList(listResolved[market]!); setLoading(false); setFailed(false); setPartial(false); return }
    setLoading(true)
    setFailed(false)
    loadCompanyListResult(market).then(result => {
      if (!alive) return
      setList(result.list)
      setLoading(false)
      setPartial(result.partial)
    }, () => { if (alive) { setLoading(false); setFailed(true) } })
    return () => { alive = false }
  }, [market, enabled, attempt])
  const retry = useCallback(() => setAttempt(a => a + 1), [])
  if (enabled && market !== activeKey) return { list: [], loading: enabled, failed: false, partial: false, retry }
  return { list, loading, failed, partial, retry }
}

export interface UseCompaniesState {
  list: Company[]
  loading: boolean
  /** 手工研究页分包也加载失败，列表为空 */
  failed: boolean
  /** 程序化补全数据暂不可用，list 只含手工研究页 */
  partial: boolean
  /** 同页重试（不刷新页面） */
  retry: () => void
}

export const useCompanies = (market: Market, enabled = true): UseCompaniesState =>
  useMarketCompanies(market, enabled)

export const useCompanyDetailCompanies = (market: Market, enabled: boolean, code?: string): UseCompaniesState =>
  useMarketCompanies(market, enabled, code)

function useMarketCompanies(market: Market, enabled: boolean, focusCode?: string): UseCompaniesState {
  const [list, setList] = useState<Company[]>(() => resolved[market] ?? (focusCode ? [] : partialResolved[market] ?? []))
  const [loading, setLoading] = useState(enabled && !resolved[market])
  const [failed, setFailed] = useState(false)
  const [partial, setPartial] = useState(() => !focusCode && !resolved[market] && !!partialResolved[market])
  const [attempt, setAttempt] = useState(0)
  const requestKey = focusCode ? `${market}:${focusCode}` : market
  const [activeKey, setActiveKey] = useState<string | undefined>(enabled ? requestKey : undefined)
  useEffect(() => {
    if (!enabled) { setActiveKey(undefined); return }
    let alive = true
    setActiveKey(requestKey)
    if (resolved[market]) { setList(resolved[market]!); setLoading(false); setFailed(false); setPartial(false); return }
    setLoading(true)
    setFailed(false)

    const commit = (result: CompaniesResult) => {
      if (!alive) return
      setList(result.list)
      setLoading(false)
      setPartial(result.partial)
    }
    const fail = () => { if (alive) { setLoading(false); setFailed(true) } }
    const loadFocusFallback = (code: string) => {
      // 先渲染正文，再补估值。窄分册的结果留在详情页，避免写入全市场缓存。
      Promise.all([coreOf(market, [code]), generatedResult(market)]).then(([core, g]) => {
        if (!alive) return
        const generated = g.ok ? g.list.find(company => company.code === code) : undefined
        const list = core.merge(generated ? [generated] : [])
        commit({ list, partial: !g.ok })
        if (!list.length) return
        valuationsOf(market).then(valuations => {
          commit({ list: list.map(company => attachValuation(company, valuations.get(company.code))), partial: !g.ok })
        }, fail)
      }).catch(fail)
    }
    if (focusCode) {
      setList([])
      setPartial(false)
      // 优先公司分片；不存在 / SPA HTML 回退 / 字段残缺时走全量
      loadCompanyShard(market, focusCode).then(shard => {
        if (!alive) return
        if (!shard) {
          loadFocusFallback(focusCode)
          return
        }
        // 构建期已合并好的分片：直接用，不下载 companyCore 与分册（见 vite-plugins/companyShards.mjs）
        const ready = shard.resolved
        const merged = ready ? Promise.resolve({ merge: () => [ready] }) : coreOf(market, [focusCode])
        merged.then(core => {
          if (!alive) return
          const list = core.merge(shard.company ? [shard.company] : [])
          commit({ list, partial: false })
          if (!list.length || !shard.valuation) return
          // 分片已含估值：下一微任务再挂上，保留「正文先出」的提交节奏
          Promise.resolve().then(() => {
            if (!alive) return
            commit({
              list: list.map(company => (
                company.code === focusCode ? attachValuation(company, shard.valuation) : company
              )),
              partial: false,
            })
          })
        }, fail)
      }, () => loadFocusFallback(focusCode))
    } else {
      loadCompaniesResult(market).then(commit, fail)
    }
    return () => { alive = false }
  }, [market, enabled, attempt, focusCode, requestKey])
  const retry = useCallback(() => setAttempt(a => a + 1), [])
  if (enabled && requestKey !== activeKey) return { list: [], loading: enabled, failed: false, partial: false, retry }
  return { list, loading, failed, partial, retry }
}

// ───────── 林奇分类 + 护城河证据（脚本按统一规则生成，public/data/lynch.json，键为 market:code）─────────
export interface LynchInfo {
  t: string // 林奇类型
  r: string // 同类内关注度：高/中/低/待定（待定 = PE 等估值输入缺失）
  pe?: number | null; g?: number | null; c?: number | null; rg?: number | null; peg?: number | null
  /** PE 供应商行情日（YYYY-MM-DD）；可与公司页价格锚点日不同，禁止用价格日冒充 */
  peAsOf?: string | null
  ph?: string | null; dy?: number | null; pb?: number | null
  v?: string; w: string[]; f: string[]
  classificationNote?: string | null // 规则重算时的变更说明
  m: { s: number; n: number; l: string; i: [string, boolean | null, string][] } | null
}
/**
 * 林奇数据键：lynch.json 仍按研究池旧键 market:code。
 * 不再各自猜 us/ndx/adr：与候选身份同一套 researchKeysOf（security-id 主键规则）——
 * 美股三个分组互通，港股补 5 位写法。
 */
export const lynchKeysOf = (c: { market: Market; code: string }): string[] => researchKeysOf(c)
export const lynchFor = (lynch: Record<string, LynchInfo>, c: { market: Market; code: string }): LynchInfo | undefined => {
  for (const key of lynchKeysOf(c)) if (lynch[key]) return lynch[key]
  return undefined
}
export type LynchLoadResult = { data: Record<string, LynchInfo>; ok: boolean }
let lynchCache: Promise<LynchLoadResult> | null = null
export const loadLynch = (): Promise<LynchLoadResult> => {
  if (!lynchCache) {
    // 与机会雷达共享 lynch.json 的请求与会话缓存
    lynchCache = loadDataJson<unknown>('lynch.json')
      .then(raw => ({ data: unwrapDataset(raw).data as Record<string, LynchInfo>, ok: true }))
      .catch(() => ({ data: {} as Record<string, LynchInfo>, ok: false }))
  }
  return lynchCache
}
export type LynchState = { data: Record<string, LynchInfo>; loading: boolean; failed: boolean }
export const useLynch = (enabled = true): LynchState => {
  const [data, setData] = useState<Record<string, LynchInfo>>({})
  const [loading, setLoading] = useState(enabled)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!enabled) { setLoading(false); return }
    let alive = true
    setLoading(true)
    setFailed(false)
    loadLynch().then(result => {
      if (!alive) return
      setData(result.data)
      setFailed(!result.ok)
      setLoading(false)
    })
    return () => { alive = false }
  }, [enabled])
  return { data, loading, failed }
}

/** 详情页林奇：分片命中只用该公司；分片失败回退全量 lynch.json */
export const useCompanyDetailLynch = (market: Market, enabled: boolean, code?: string): LynchState => {
  const [data, setData] = useState<Record<string, LynchInfo>>({})
  const [loading, setLoading] = useState(enabled)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!enabled || !code) { setLoading(false); setData({}); setFailed(false); return }
    let alive = true
    setLoading(true)
    setFailed(false)
    const applyFull = () => loadLynch().then(result => {
      if (!alive) return
      setData(result.data)
      setFailed(!result.ok)
      setLoading(false)
    })
    loadCompanyShard(market, code).then(shard => {
      if (!alive) return
      if (!shard) return applyFull()
      // ndx 手工页林奇键常在 us:/adr:；分片无条目时回退全量
      if (!shard.lynch && market === 'ndx') return applyFull()
      const next: Record<string, LynchInfo> = {}
      if (shard.lynch) next[shard.lynchKey] = shard.lynch
      setData(next)
      setFailed(false)
      setLoading(false)
    }, () => applyFull())
    return () => { alive = false }
  }, [market, enabled, code])
  return { data, loading, failed }
}
