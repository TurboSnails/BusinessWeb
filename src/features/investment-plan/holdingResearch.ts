// 「仓位控制建议」要用的公司研究数据：研究页三情景里的悲观 / 基准情景价、现价（marketRefresh），以及林奇分类。
// 作者持仓都是美股：情景先从美股公司库（标普500 等，market=us）和纳指100 手工页（ndx）里找，
// 两边都没有这家公司才用 adr 名单（台积电、Cerebras 在那里）；
// 林奇分类经 lynchFor → researchKeysOf 查（RKLB 在 ndx:，SOFI 在 adr:），与公司详情页同一规则。
// 读公司库精简列表 data/list/{market}.json（情景名称与价格、行情锚点都在里面，约为全量的几分之一；列表不可用时自动回退全量），
// 会话缓存、失败不缓存；读失败时该项为空，页面显示「没有可用情景」。
import { loadCompanyListResult, loadLynch, lynchFor, type Market } from '../../data/companies'
import type { ListCompany as Company } from '../../data/companyList'
import { scenarioPriceForCalc } from '../../data/scenarioPrice'

export type HoldingScenario = {
  market: Market
  /** 现价与日期（研究页行情刷新） */
  price: number | null
  priceDate: string | null
  bear: number | null
  base: number | null
  /** 情景标着「估值初稿」：还没认证 */
  draft?: boolean
}

export type HoldingLynch = {
  /** 林奇类型 */
  t: string
  /** 盈利增速（%） */
  g: number | null
  /** 收入增速（%） */
  rg: number | null
  pe: number | null
}

export type HoldingResearch = { scenario: HoldingScenario | null; lynch: HoldingLynch | null }

/** 情景价取单值；区间（high）不编中点，记为没有 */
const pointOf = (c: Company, re: RegExp): number | null => {
  const s = c.scenarios?.find(x => re.test(x.name))
  if (!s) return null
  const price = scenarioPriceForCalc(s)
  if (price.status !== 'ok' || price.value == null || price.high != null) return null
  return price.value
}

export function scenarioOf(c: Company): HoldingScenario | null {
  if (!c.scenarios?.length) return null
  return {
    market: c.market,
    price: c.marketRefresh?.price ?? null,
    priceDate: c.marketRefresh?.priceDate ?? null,
    bear: pointOf(c, /悲观|Bear/i),
    base: pointOf(c, /基准|Base/i),
    draft: c.scenarios.some(s => s.price.note?.includes('估值初稿')),
  }
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

export async function loadHoldingResearch(codes: readonly string[]): Promise<Record<string, HoldingResearch>> {
  const [us, ndx, adr, lynch] = await Promise.all([
    loadCompanyListResult('us').then(r => r.list, () => null),
    loadCompanyListResult('ndx').then(r => r.list, () => null),
    loadCompanyListResult('adr').then(r => r.list, () => [] as Company[]),
    loadLynch(),
  ])
  const out: Record<string, HoldingResearch> = {}
  for (const code of codes) {
    const own = [...us ?? [], ...ndx ?? []].filter(x => x.code === code)
    // us、ndx 有一份没读到时，不能断定那边没有这家公司，不拿 adr 顶替
    const pool = own.length || !us || !ndx ? own : adr.filter(x => x.code === code)
    const c = pool.find(x => x.scenarios?.length)
    const l = lynchFor(lynch.data, { market: 'ndx', code })
    out[code] = {
      scenario: c ? scenarioOf(c) : null,
      lynch: l && l.t && l.t !== '数据不足' ? { t: l.t, g: num(l.g), rg: num(l.rg), pe: num(l.pe) } : null,
    }
  }
  return out
}
