// 由 DCF 预填库的财报原值推导一组“合理起点”假设。每个字段附来源说明，用户可逐项改动。
// 规则刻意保守、可复核：近 3 期平均自由现金流（FCFF）、营收增速封顶 15%、CAPM WACC 夹在合理区间。
// 口径选择（FCFF 定义、TTM、按现金流币种取无风险利率与永续增长、A+H、ADR、缺失值）见 docs/dcf-methods.md。
import { calculateSheetDcf } from "./engine.ts";
import { calculateWacc } from "./wacc.ts";
import type { Currency, DcfSheetInput, Market } from "./types.ts";
import { fcff, shieldTaxRate } from "../../../scripts/lib/fcf.mjs";

type N = number | null;
export interface PrefillItem {
  m: "cn" | "hk" | "us"; c: string; n: string; g: string[]; px: number; pxDate: string | null; ccy: Currency
  fy: string; fin?: boolean; org?: string
  /**
   * [财年, 营收, 经营现金流, 资本开支, 折旧摊销, 股权激励, 经营活动已付利息, 归母净利润, 普通股权益]，基础单位（元/港元/美元），新到旧。
   * 旧数据只有前 4～6 列；经营活动已付利息：A 股为 0（准则列筹资活动），美股为已付利息，港股为「已付利息(经营)」。
   */
  years: [string, N, N, N, N?, N?, N?, N?, N?][]
  cash: N; inv: N; debt: N; mi?: N; shares: N
  interest: N; pretax: N; tax: N; ebitda: N; ni: N
  beta: N; betaRaw: N; betaWeeks: N
  /** 财报币种 → 报价币种的汇率；src 为统一汇率表 fx.json 里的来源（cfets-ccpr / ecb / yahoo，交叉时用 + 连接），旧数据没有 */
  fx?: { from: string; rate: number; date: string; src?: string }; notes?: string[]; src: string; at: string
  /** 汇率表缺这对币种（如 "RUB/USD"）：条目沿用上次发布的折算数据，自动估值记数据不全 */
  fxGap?: string
  /** 价格取自收盘前的盘中报价（pxTime 为报价时刻 HH:MM），不是收盘价 */
  pxLive?: boolean; pxTime?: string
  /** 现价不是公司库行情快照（companyMarketSnapshot）那一份：快照里没有这只证券，预填库自取报价（3.5 价格一份为准） */
  pxSrc?: "live"
  /** 行业（A股东财一级、港股二级、美股 SIC 归并） */
  ind?: string
  /** 近5年自由现金流收益率位置（%）：当前、分位、中位、最低、最高、样本月数 */
  fyh?: { now: number; pct: number; med: number; lo: number; hi: number; n: number }
  /** 最近一期滚动 12 个月（财年 + 本年累计 − 去年同期累计），end 为最近一期报告期末 */
  ttm?: { end: string; rev: N; ocf: N; capex: N; sbc: N; int: N; ni: N }
  /** 现金、负债、少数股东权益、普通股权益取自的资产负债表日（比财年末新时才有） */
  bs?: string
  /** 普通股权益（归母权益扣优先股、永续债），金融企业 PB-ROE 用 */
  eq?: N
  /** 最近财年每股股息（报价币种），金融企业股息模型用 */
  dps?: number
  /** 现金流的经营币种（选无风险利率与永续增长）；旧数据缺省时按市场推断 */
  cfc?: string
  /** 美股存托凭证：每份 ADS 对应的普通股数；null = 比例未知（拒算每份 ADS 价值） */
  adr?: { per: number | null }
  /** A+H 公司的 H 股：财务数据已换成 A 股 × 汇率；px 为 A 股现价（WACC 市值按 A 股算，两地同一折现率） */
  ah?: { code: string; px: number; pxDate: string | null; hBeta: number | null }
}
export interface RiskFree { value: number; date: string | null; label: string }
export interface PrefillLibrary { schemaVersion: 1; generatedAt: string; riskFree: { cn: RiskFree; us: RiskFree }; universe: number; issues: string[]; items: PrefillItem[] }

export const AUTO_RULES = {
  /** 起始现金流取近几期平均（有比年报新的季报时，第一期为滚动 12 个月） */
  fcfYears: 3,
  growthCap: 15,
  growthFloor: 0,
  /** 永续增长上限；实际取 min(上限, 现金流币种 10 年期国债向下取到 0.5%)，见 perpetualFor */
  perpetualCap: 2.5,
  /** 股权风险溢价：美股接近 Damodaran 隐含 ERP；A股、港股含新兴市场国家风险溢价 */
  erp: { cn: 6, hk: 6.5, us: 4.5 } as Record<"cn" | "hk" | "us", number>,
  debtSpread: 2,
  /** A股/港股的联营、股权及金融投资按账面值的 70% 计入（流动性、控制权与税务折价）；美股为有价证券，按 100% */
  investmentKeep: 0.7,
  /** 维持性口径与默认口径相差超过此比例才提示，避免无意义的选项 */
  altMinDiff: 0.1,
  /** 第 6 年起用多少年把增速线性降到永续（三阶段） */
  fadeYears: 5,
  /** 资本开支超过折旧摊销这个倍数，视为处于扩张投入期，提供维持性资本开支口径 */
  expansionRatio: 1.3,
  /** 折现率合理区间：A股、港股资金成本不宜低于 8%，避免低利率环境下系统性高估 */
  wacc: { cn: [8, 12], hk: [8, 13], us: [7, 12] } as Record<"cn" | "hk" | "us", [number, number]>,
} as const

export type AutoField = "baseFcf" | "growth" | "perpetualGrowth" | "discountRate" | "cash" | "debt" | "shares" | "currentPrice" | "fadeYears" | "minority"
  | "ebitda" | "marketCap" | "beta" | "interestExpense" | "pretaxIncome" | "taxPaid" | "riskFreeRate" | "marketReturn"
export type AutoStatus = "ok" | "financial" | "negativeFcf" | "incomplete" | "outlier"
export interface AutoFill {
  meta: { company: string; code: string; market: Market; currency: Currency; baseYear: string }
  /** 金额以“亿”、股本以“亿股”表示的字符串，可直接放进表单 */
  values: Partial<Record<AutoField, string>>
  sources: Partial<Record<AutoField, string>>
  status: AutoStatus
  statusText: string
  notes: string[]
  /** 可选的替代口径，例如扩张期公司的维持性资本开支自由现金流 */
  alternatives: { field: AutoField; value: string; label: string; reason: string }[]
  /** 本次估算用到的口径（现金流定义、期间、利率币种、A+H、ADR），页面逐条展示 */
  method: { label: string; value: string }[]
}

const YI = 1e8
const yi = (v: number) => String(Number((v / YI).toFixed(Math.abs(v / YI) >= 100 ? 1 : 2)))
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const round = (v: number, step: number) => Math.round(v / step) * step
const fmt = (v: number, d = 1) => Number(v.toFixed(d)).toString()

/** 现金流币种：新数据带 cfc；旧数据 A 股按人民币，港股、美股按报价币种（港股多数其实是人民币，新数据会更正） */
export const cashFlowCurrency = (item: PrefillItem): string => item.cfc ?? (item.m === "cn" ? "CNY" : item.fx?.from ?? item.ccy);
/** 无风险利率按现金流币种取：人民币现金流用中国 10 年期国债，港元（联系汇率）、美元及其他用美国 10 年期国债 */
export function riskFreeFor(item: PrefillItem, riskFree: PrefillLibrary["riskFree"]): RiskFree & { basis: string } {
  const ccy = cashFlowCurrency(item);
  if (ccy === "CNY") return { ...riskFree.cn, basis: item.m === "cn" ? "人民币现金流" : `现金流为人民币（${item.m === "hk" ? "港股" : "美股"}报价），按人民币利率折现` };
  return { ...riskFree.us, basis: ccy === "USD" ? "美元现金流" : ccy === "HKD" ? "港元现金流（联系汇率，参照美债）" : `${ccy} 现金流，暂以美债代替该币种利率` };
}
/** 永续增长不高于该币种长期无风险利率（市场对长期名义增长的定价，Damodaran 的上限规则），向下取到 0.5%，再不超过 2.5% */
export const perpetualFor = (rf: number): number => Math.max(0, Math.min(AUTO_RULES.perpetualCap, Math.floor(rf * 2) / 2));
/** 股权风险溢价与折现率区间按上市市场；人民币现金流的美股（中概 ADR）按 A 股口径 */
const marketBasis = (item: PrefillItem): "cn" | "hk" | "us" => item.ah || (item.m === "us" && cashFlowCurrency(item) === "CNY") ? "cn" : item.m;
/** 美股存托凭证：普通股数 ÷ 每份 ADS 对应股数 = ADS 当量；比例未知返回 null */
export function adsShares(item: PrefillItem): number | null {
  if (item.shares == null) return null;
  if (!item.adr) return item.shares;
  return item.adr.per && item.adr.per > 0 ? item.shares / item.adr.per : null;
}
/** 年度行或 TTM 的 FCFF（scripts/lib/fcf.mjs 统一口径）；经营现金流或资本开支缺失返回 null */
export function rowFcf(row: PrefillItem["years"][number], taxRate: number): number | null {
  return fcff({ ocf: row[2], capex: row[3], sbc: row[5] ?? null, interestInOcf: row[6] ?? null, taxRate });
}
export const itemTaxRate = (item: PrefillItem): number => shieldTaxRate(item.tax, item.pretax);
  /** 起始现金流用的各期：有 TTM 时取代最近财年，再取此前两个财年；否则取最近几个财年 */
export function fcfPeriods(item: PrefillItem): { label: string; fcf: number; sbc: boolean; interest: boolean }[] {
  const tax = itemTaxRate(item);
  const out: { label: string; fcf: number; sbc: boolean; interest: boolean }[] = [];
  const t = item.ttm;
  if (t && t.end > item.fy) {
    const v = fcff({ ocf: t.ocf, capex: t.capex, sbc: t.sbc, interestInOcf: t.int, taxRate: tax });
    if (v != null) out.push({ label: `TTM(截至${t.end})`, fcf: v, sbc: (t.sbc ?? 0) > 0, interest: (t.int ?? 0) > 0 });
  }
  const annualRows = out.length > 0 ? item.years.slice(1) : item.years;
  for (const r of annualRows) {
    const v = rowFcf(r, tax);
    if (v != null) out.push({ label: r[0], fcf: v, sbc: (r[5] ?? 0) > 0, interest: (r[6] ?? 0) > 0 });
  }
  return out.slice(0, AUTO_RULES.fcfYears);
}

/**
 * 首尾两个财年之间隔了几年。52/53 周财年会有相邻两年同标一个年份（年末落在 1 月 1 日与 12 月 31 日），
 * 按标签相减会少算一年、把增速算高；同标时把较早那年及更早的各年往前顺一年。缺失的年份照常计入间隔。
 */
export function fiscalSpan(labels: readonly string[]): number {
  let prev = Number(labels[0]);
  for (const label of labels.slice(1)) prev = Math.min(Number(label), prev - 1);
  return Number(labels[0]) - prev;
}

export function deriveAutoFill(item: PrefillItem, riskFree: PrefillLibrary["riskFree"]): AutoFill {
  const values: AutoFill["values"] = {}, sources: AutoFill["sources"] = {}, notes: string[] = [...(item.notes ?? [])], method: AutoFill["method"] = [];
  const set = (field: AutoField, value: number | null, source: string, asYi = true) => {
    if (value == null || !Number.isFinite(value)) return
    values[field] = asYi ? yi(value) : String(value)
    sources[field] = source
  }
  const fyYear = item.fy.slice(0, 4)
  const report = item.m === "us" ? "10-K" : "年报"
  const bsLabel = item.bs ? `${item.bs} 季报` : `${fyYear}${report}`
  if (item.fx && !item.ah) notes.push(`财报以 ${item.fx.from} 披露，已按 ${item.fx.date} 汇率 ${fmt(item.fx.rate, 4)}${item.fx.src ? `（${fxSrcText(item.fx.src)}）` : ""} 折算为 ${item.ccy}`)
  const rf = riskFreeFor(item, riskFree)
  const basis = marketBasis(item)

  // ---- 起始自由现金流：近 3 期 FCFF 平均（有新季报时第一期为 TTM） ----
  const periods = fcfPeriods(item)
  const avgFcf = periods.length >= 2 ? periods.reduce((s, p) => s + p.fcf, 0) / periods.length : null
  const alternatives: AutoFill["alternatives"] = []
  method.push({ label: "自由现金流", value: "FCFF = 经营现金流 − 资本开支 − 股权激励 + 计入经营活动的已付利息 ×（1 − 税率）" })
  // 金融企业的经营现金流含存贷款变动，不是自由现金流，不预填，避免算出无意义的价格
  if (avgFcf != null && !item.fin) {
    const hasTtm = periods[0].label.startsWith("TTM")
    const span = `${periods[periods.length - 1].label}–${periods[0].label}`
    const extras = [periods.some(p => p.sbc) && "已扣股权激励", periods.some(p => p.interest) && "已加回经营活动中的税后已付利息"].filter(Boolean).join("，")
    set("baseFcf", avgFcf, `近${periods.length}${hasTtm ? "期" : "年"}平均（${span}${hasTtm ? "" : report}：${periods.map(p => yi(p.fcf)).join(" / ")} 亿${extras ? `，${extras}` : ""}）`)
    if (hasTtm) {
      method.push({ label: "期间", value: `滚动 12 个月（截至 ${item.ttm!.end}）取代最近财年，再取此前两个财年；TTM 不与最近财年重复加权` })
    } else method.push({ label: "期间", value: `最近 ${periods.length} 个财年（没有比年报更新、且现金流齐全的季报/中报）` })
    if (!periods.some(p => p.sbc) && item.m !== "us") method.push({ label: "股权激励", value: "数据源标准化报表未单列，未扣除；科技公司可能因此偏高" })
    // 扩张投入期：资本开支明显高于折旧摊销时，多出的部分是为增长而投，可用“维持性资本开支≈折旧摊销”口径对照（按财年，TTM 无折旧数据）
    const annual = item.years.filter(r => r[2] != null && r[3] != null).slice(0, AUTO_RULES.fcfYears)
    const withDa = annual.filter(r => r[4] != null && r[4]! > 0)
    const tax = itemTaxRate(item)
    if (withDa.length === annual.length && annual.length >= 2) {
      const capex = annual.reduce((s, r) => s + r[3]!, 0), da = withDa.reduce((s, r) => s + r[4]!, 0)
      if (capex > da * AUTO_RULES.expansionRatio) {
        const maint = annual.reduce((s, r) => s + rowFcf([r[0], r[1], r[2], Math.min(r[3]!, r[4]!), r[4], r[5], r[6]], tax)!, 0) / annual.length
        if (Math.abs(maint - avgFcf) > Math.abs(avgFcf) * AUTO_RULES.altMinDiff) alternatives.push({ field: "baseFcf", value: yi(maint), label: `维持性口径 ${yi(maint)} 亿`,
          reason: `近${annual.length}个财年资本开支是折旧摊销的 ${fmt(capex / da)} 倍，处于扩张投入期；把超出折旧的部分视为增长投资，自由现金流约 ${yi(maint)} 亿。该口径隐含这些投资能带来增长，适合投入期确定性较高的公司。` })
      }
    }
  }

  // ---- 五年成长率：营收复合增速，封顶 15%、不低于 0 ----
  const revs = item.years.filter(([, r]) => r != null && r > 0)
  if (revs.length >= 3) {
    const span = fiscalSpan(revs.map(([fy]) => fy))
    const cagr = ((revs[0][1]! / revs[revs.length - 1][1]!) ** (1 / span) - 1) * 100
    const g = round(clamp(cagr, AUTO_RULES.growthFloor, AUTO_RULES.growthCap), 0.5)
    set("growth", g, `近${span}年营收复合增速 ${fmt(cagr)}%${cagr > AUTO_RULES.growthCap ? `，按上限 ${AUTO_RULES.growthCap}%` : cagr < 0 ? "，下滑按 0%" : ""}`, false)
  } else {
    set("growth", 5, "营收历史不足3年，暂按 5%", false)
  }
  const gp = perpetualFor(rf.value)
  set("perpetualGrowth", gp, `${cashFlowCurrency(item)} 现金流：不高于${rf.label} ${fmt(rf.value, 2)}%（长期名义增长的市场定价），上限 ${AUTO_RULES.perpetualCap}%`, false)
  method.push({ label: "永续增长", value: `${fmt(gp)}%：按现金流币种 ${cashFlowCurrency(item)}，取 min(${AUTO_RULES.perpetualCap}%, ${rf.label}向下取 0.5%)` })

  // ---- 股本：存托凭证按 ADS 当量（4.5） ----
  let adrBlocked = false
  const shares = adsShares(item)
  if (item.adr) {
    if (shares == null) {
      adrBlocked = true
      notes.push("存托凭证（ADS）换算比例未知：股数是普通股、价格是每份 ADS，比例缺失时算出的每份价值会差一个倍数，所以不预填股数；请按 20-F 或存托协议查到比例后，手动填写 ADS 当量股数")
      method.push({ label: "存托凭证", value: "ADS 换算比例缺失，拒算每份 ADS 价值" })
    } else {
      set("shares", shares, `${fyYear}${report}普通股 ${yi(item.shares!)} 亿股 ÷ ${item.adr.per}（1 ADS = ${item.adr.per} 股普通股）= ADS 当量`)
      method.push({ label: "存托凭证", value: `1 ADS = ${item.adr.per} 股普通股，股数折成 ADS 当量后与 ADS 价格相除` })
    }
  } else set("shares", item.shares, item.ah ? `A 股总股本（含 H 股），与 A 股相同` : `${fyYear}${report}总股本`)
  const pxOrigin = item.pxSrc === "live" ? "；公司库行情快照无此证券，预填库自取报价" : ""
  set("currentPrice", item.px, item.pxLive ? `${item.pxDate ?? ""} 盘中价（${item.pxTime ?? "收盘前"}，非收盘价${pxOrigin}）` : `${item.pxDate ?? ""} 收盘价${pxOrigin ? `（${pxOrigin.slice(1)}）` : ""}`, false)
  // WACC 用的市值：A+H 的 H 股按 A 股市值折港元（两地同一折现率）
  const marketCap = shares == null ? null : item.ah ? item.ah.px * (item.fx?.rate ?? 1) * shares : item.px * shares

  // ---- 资产负债表 ----
  const keep = item.m === "us" ? 1 : AUTO_RULES.investmentKeep
  const inv = Math.max(0, item.inv ?? 0) * keep
  const cashTotal = item.cash == null && item.inv == null ? null : (item.cash ?? 0) + inv
  set("cash", cashTotal, `${bsLabel}：现金 ${item.cash == null ? "—" : yi(item.cash)} 亿${inv ? item.m === "us" ? ` + 有价证券 ${yi(inv)} 亿` : ` + 金融及联营投资账面值 ${yi(item.inv!)} 亿 × ${keep * 100}%` : ""}`)
  if (item.m !== "us" && item.cash != null && inv > Math.max(item.cash, 0)) notes.push(`投资资产（按七折 ${yi(inv)} 亿）超过现金，估值对这部分很敏感；上市投资可按市值、非上市投资宜保守`)
  set("minority", item.mi ?? 0, item.mi ? `${bsLabel}少数股东权益（账面值），属于子公司其他股东` : "报表无少数股东权益")
  set("fadeYears", AUTO_RULES.fadeYears, `三阶段：高增长 5 年后，再用 ${AUTO_RULES.fadeYears} 年把增速降到永续增长率`, false)
  if (item.bs) method.push({ label: "资产负债表", value: `现金、负债、少数股东权益取 ${item.bs} 最新一期报表` })

  // ---- 有息负债：缺失不当 0（4.4） ----
  let debtMissing: string | null = null
  if (item.debt != null) {
    set("debt", item.debt, `${bsLabel}有息负债（借款、债券、租赁），不含应付账款等经营负债`)
    if (!item.fin && item.debt === 0 && (item.interest ?? 0) > 0)
      debtMissing = `有息负债为 0，但${fyYear}${report}有利息支出 ${yi(item.interest!)} 亿：借款科目可能未取全，不按 0 出价，请对照财报补填`
  } else if (!item.fin) {
    debtMissing = `有息负债缺失：未取到借款、债券等科目，不按 0 计${(item.interest ?? 0) > 0 ? `；报表另有利息支出 ${yi(item.interest!)} 亿` : ""}。请按财报补填有息负债后再看结果`
  }
  set("ebitda", item.ebitda, `${fyYear}${report}：经营利润 + 折旧摊销`)

  // ---- WACC 各项 ----
  const erp = AUTO_RULES.erp[basis]
  set("riskFreeRate", Number(rf.value.toFixed(2)), `${rf.label}${rf.date ? ` ${rf.date}` : ""}（${rf.basis}）`, false)
  set("marketReturn", Number((rf.value + erp).toFixed(2)), `无风险利率 + 股权风险溢价 ${erp}%${basis !== item.m ? "（人民币现金流按 A 股口径）" : ""}`, false)
  set("beta", item.beta ?? 1, item.beta != null ? `${item.ah ? "A 股" : ""}近${item.betaWeeks}周周线回归 ${fmt(item.betaRaw ?? item.beta, 2)}，经 Blume 调整` : "历史不足，按 1", false)
  method.push({ label: "折现利率", value: `${rf.label}（${rf.basis}）+ β × 股权风险溢价 ${erp}%` })
  if (marketCap != null) set("marketCap", marketCap, item.ah ? `A 股现价 ${item.ah.px} × 汇率 ${fmt(item.fx?.rate ?? 1, 4)} × 总股本（与 A 股同一资本结构）` : item.adr ? "ADS 价格 × ADS 当量" : "现价 × 总股本")
  const debtForWacc = item.debt ?? (debtMissing ? null : 0)
  let interest = item.interest
  if ((interest == null || interest <= 0) && (debtForWacc ?? 0) > 0) {
    interest = debtForWacc! * (rf.value + AUTO_RULES.debtSpread) / 100
    set("interestExpense", interest, `未披露利息支出，按无风险利率 + ${AUTO_RULES.debtSpread}% 估算`)
  } else set("interestExpense", interest ?? 0, `${fyYear}${report}利息支出`)
  set("pretaxIncome", item.pretax, `${fyYear}${report}税前利润`)
  set("taxPaid", item.tax, `${fyYear}${report}所得税`)

  const draft: DcfSheetInput = {
    company: item.n, code: item.c, market: item.m, currency: item.ccy, moneyUnit: "yi", shareUnit: "yi", baseYear: Number(fyYear),
    baseFcf: null, growth: null, perpetualGrowth: null, discountRate: null, cash: null, shares: null, currentPrice: null, ebitda: null,
    marketCap: num(values.marketCap), beta: num(values.beta), debt: num(values.debt), interestExpense: num(values.interestExpense),
    pretaxIncome: num(values.pretaxIncome), taxPaid: num(values.taxPaid), riskFreeRate: num(values.riskFreeRate), marketReturn: num(values.marketReturn),
  }
  const wacc = calculateWacc(draft)
  if (wacc.status === "calculated" && wacc.wacc != null) {
    const [lo, hi] = AUTO_RULES.wacc[basis]
    const r = round(clamp(wacc.wacc, lo, hi), 0.1)
    set("discountRate", Number(r.toFixed(1)), `WACC ${fmt(wacc.wacc, 2)}%${r !== round(wacc.wacc, 0.1) ? `，按 ${lo}%～${hi}% 合理区间取 ${fmt(r)}%` : ""}${item.ah ? "；与 A 股同一折现率" : ""}`, false)
  } else set("discountRate", 10, `WACC 无法计算（${wacc.reason}），暂按 10%`, false)
  if (item.ah) method.push({ label: "A+H", value: `财务数据、股本、β 与折现率同 A 股 ${item.ah.code}；H 股合理价 = A 股合理价 × 人民币兑港元 ${fmt(item.fx?.rate ?? 1, 4)}` })

  let status: AutoStatus = "ok", statusText = "已按公开财报自动估算，可逐项修改"
  if (item.fxGap) { status = "incomplete"; statusText = `站内汇率表缺 ${item.fxGap} 汇率，财报金额无法按当日汇率折成报价币种；汇率补齐前不给自动估值` }
  else if (item.fin) { status = "financial"; statusText = `${item.org || "金融"}企业的现金流含存贷款、保费等业务资金，不适用 DCF；已改用 PB-ROE 模型（见下方「金融企业估值」），股息模型作对照` }
  else if (adrBlocked) { status = "incomplete"; statusText = "存托凭证换算比例未知，不能把普通股口径的价值直接和 ADS 价格比较；补齐比例（ADS 当量股数）后再看结果" }
  else if (avgFcf == null || shares == null) { status = "incomplete"; statusText = "关键财报数据不全，已填入可取得的部分，请补齐后再看结果" }
  else if (debtMissing) { status = "incomplete"; statusText = debtMissing }
  else if (item.cash == null && item.inv == null) { status = "incomplete"; statusText = "未取到现金及投资，估值会漏掉账上现金，请按财报补填现金后再看结果" }
  else if (avgFcf <= 0) { status = "negativeFcf"; statusText = "近年平均自由现金流为负，DCF 不适用；可改看市销率或等待现金流转正" }
  return { meta: { company: item.n, code: item.c, market: item.m, currency: item.ccy, baseYear: fyYear }, values, sources, status, statusText, notes, alternatives, method }
}
const num = (s: string | undefined) => s == null || s === "" ? null : Number(s)
const FX_SRC_TEXT: Record<string, string> = { "cfets-ccpr": "人民币汇率中间价", ecb: "欧洲央行参考汇率", yahoo: "Yahoo 报价", "ecb-frankfurter": "欧洲央行参考汇率（兜底）" }
/** 汇率来源短名：交叉汇率的多个来源用「、」连接 */
const fxSrcText = (src: string) => src.split("+").map(s => FX_SRC_TEXT[s] ?? s).join("、")

/** 按名称或代码搜索：精确代码优先，其次代码前缀、名称前缀，再次名称包含 */
export function searchPrefill(items: PrefillItem[], query: string, limit = 8): PrefillItem[] {
  const q = query.trim().toLowerCase().replace(/^(sh|sz|hk|us)/, "")
  if (!q) return []
  const score = (i: PrefillItem) => {
    const code = i.c.toLowerCase(), name = i.n.toLowerCase()
    if (code === q || code.replace(/^0+/, "") === q.replace(/^0+/, "")) return 0
    if (code.startsWith(q)) return 1
    if (name.startsWith(q)) return 2
    if (name.includes(q)) return 3
    return 9
  }
  return items.map(i => [i, score(i)] as const).filter(([, s]) => s < 9).sort((a, b) => a[1] - b[1]).slice(0, limit).map(([i]) => i)
}

/**
 * 反向 DCF：其余假设不变，求使合理价等于现价的五年成长率（%）。
 * 合理价随成长率单调递增，用二分法；超出 -30%～60% 视为无法用成长解释，返回 null。
 */
export function impliedGrowth(input: DcfSheetInput): number | null {
  const price = input.currentPrice;
  if (price == null || price <= 0) return null;
  const at = (g: number) => calculateSheetDcf({ ...input, growth: g }).price;
  let lo = -30, hi = 60;
  const pLo = at(lo), pHi = at(hi);
  if (pLo == null || pHi == null || pLo > price || pHi < price) return null;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2, p = at(mid);
    if (p == null) return null;
    if (p < price) lo = mid; else hi = mid;
  }
  return Math.round(((lo + hi) / 2) * 10) / 10;
}
