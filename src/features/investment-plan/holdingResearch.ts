// 「仓位控制建议」要用的公司研究数据：研究页三情景里的悲观 / 基准情景价、现价（marketRefresh），以及林奇分类。
// 作者持仓都是美股：情景从美股公司库（标普500 等，market=us）和纳指100 手工页（ndx）里找；
// 林奇分类按 ndx → us → adr 的键回退查（RKLB 在 ndx:，SOFI 在 adr:），与公司详情页同一规则（lynchFor）。
// 走公司库的共享读取器（会话缓存、失败不缓存）；读失败时该项为空，页面显示「没有可用情景」。
import { loadCompanies, loadLynch, lynchFor, type Company, type Market } from '../../data/companies'

export type HoldingScenario = {
  market: Market
  /** 现价与日期（研究页行情刷新） */
  price: number | null
  priceDate: string | null
  bear: number | null
  base: number | null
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
  if (!s || s.price.status !== 'ok' || s.price.value == null || s.price.high != null) return null
  return s.price.value
}

export function scenarioOf(c: Company): HoldingScenario | null {
  if (!c.scenarios?.length) return null
  return {
    market: c.market,
    price: c.marketRefresh?.price ?? null,
    priceDate: c.marketRefresh?.priceDate ?? null,
    bear: pointOf(c, /悲观|Bear/i),
    base: pointOf(c, /基准|Base/i),
  }
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

export async function loadHoldingResearch(codes: readonly string[]): Promise<Record<string, HoldingResearch>> {
  const [us, ndx, lynch] = await Promise.all([
    loadCompanies('us').catch(() => [] as Company[]),
    loadCompanies('ndx').catch(() => [] as Company[]),
    loadLynch(),
  ])
  const out: Record<string, HoldingResearch> = {}
  for (const code of codes) {
    const c = us.find(x => x.code === code && x.scenarios?.length) ?? ndx.find(x => x.code === code && x.scenarios?.length)
    const l = lynchFor(lynch.data, { market: 'ndx', code })
    out[code] = {
      scenario: c ? scenarioOf(c) : null,
      lynch: l && l.t && l.t !== '数据不足' ? { t: l.t, g: num(l.g), rg: num(l.rg), pe: num(l.pe) } : null,
    }
  }
  return out
}
