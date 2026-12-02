import { STRESS_SCENARIOS, type StressScenario } from "../../data/stressScenarios";
import { RISK_ASSETS, matchRiskAsset, type RiskAssetId, type RiskInputRow } from "./riskContribution";

/**
 * 历史情景压力测试：把当前配置“放回”过去的真实窗口，期初按权重买入、窗口内不再平衡。
 * 只使用真实序列；窗口起点之前没有数据的资产不做替代，单独列出并只计算有数据的部分。
 * 个股行可带自己的复权收盘价（own）：窗口起点已有价格就用它自己；没有时才按 fallback（如「标普500」）近似，并记在 proxied。
 */

/** 个股自己的价格序列（日期升序，复权收盘价） */
export interface OwnSeries {
  dates: readonly string[];
  adjClose: readonly number[];
}

export interface StressInputRow extends RiskInputRow {
  own?: OwnSeries | null;
  /** 现金：窗口内不涨不跌 */
  cash?: boolean;
  /** 没有自己的序列（或窗口起点前还没上市）时用来近似的资产名 */
  fallback?: string | null;
}

export interface StressContributor {
  name: string;
  /** 用自己价格序列的个股为 null */
  assetId: RiskAssetId | null;
  /** 占已覆盖权重的比例 */
  weight: number;
  /** 该资产在窗口内的涨跌 */
  assetReturn: number;
  /** 对组合涨跌的贡献（权重 × 涨跌） */
  contribution: number;
  /** 现金行 */
  cash?: boolean;
}

export interface StressResult {
  scenario: StressScenario;
  /** 有历史数据的权重占输入权重的比例 0~1 */
  coverage: number;
  /** 有数据部分的组合窗口涨跌；没有任何可算资产时为 null */
  portfolioReturn: number | null;
  /** 有数据部分在窗口内从峰值到谷底的最大回撤（正数，周度采样，会略低估日内回撤） */
  maxDrawdown: number | null;
  contributors: StressContributor[];
  /** 该窗口没有数据的已识别资产名称 */
  noData: string[];
  /** 名称识别不了的资产名称 */
  unmatched: string[];
  /** 本窗口用自己价格计算的个股 */
  own: string[];
  /** 本窗口按 fallback 近似的行：[名称, 近似资产] */
  proxied: [string, string][];
}

const labelOf = (id: RiskAssetId) => RISK_ASSETS.find((a) => a.id === id)!.label;

/** 个股序列对齐到情景日期（每个日期取不晚于它的最近收盘），归一为窗口起点 = 1；窗口起点前没有价格返回 null */
export function alignOwnSeries(own: OwnSeries, dates: readonly string[]): number[] | null {
  const out: number[] = [];
  let j = 0;
  let last: number | null = null;
  for (const d of dates) {
    while (j < own.dates.length && own.dates[j] <= d) {
      const v = own.adjClose[j];
      if (Number.isFinite(v) && v > 0) last = v;
      j++;
    }
    if (last == null) return null;
    out.push(last);
  }
  if (!out.length) return null;
  // 起点价格必须离窗口起点不远（10 天内），否则说明当时停牌或数据断档，不能当作窗口起点价
  const firstIdx = own.dates.findIndex((d, i) => d <= dates[0] && (i + 1 >= own.dates.length || own.dates[i + 1] > dates[0]));
  if (firstIdx < 0 || Date.parse(dates[0]) - Date.parse(own.dates[firstIdx]) > 10 * 86400000) return null;
  return out.map((v) => v / out[0]);
}

export function runStressScenario(
  rows: StressInputRow[],
  scenario: StressScenario,
): StressResult {
  const live = rows.filter((r) => Number.isFinite(r.weight) && r.weight > 0);
  const total = live.reduce((s, r) => s + r.weight, 0);
  const unmatched: string[] = [];
  const noData: string[] = [];
  const own: string[] = [];
  const proxied: [string, string][] = [];
  const covered: { name: string; assetId: RiskAssetId | null; weight: number; series: readonly number[]; cash?: boolean }[] = [];

  for (const r of live) {
    if (r.cash) {
      covered.push({ name: r.name, assetId: null, weight: r.weight, series: scenario.dates.map(() => 1), cash: true });
      continue;
    }
    if (r.own) {
      const series = alignOwnSeries(r.own, scenario.dates);
      if (series) {
        covered.push({ name: r.name, assetId: null, weight: r.weight, series });
        own.push(r.name);
        continue;
      }
      // 有自己的价格但覆盖不到这个窗口、又没有可近似的资产（如 2014 年前的比特币）：当时无数据
      if (!r.fallback) {
        noData.push(r.name);
        continue;
      }
    }
    const id = matchRiskAsset(r.fallback ?? r.name);
    if (id == null) {
      unmatched.push(r.name);
      continue;
    }
    const series = scenario.series[id];
    if (!series) {
      if (!noData.includes(labelOf(id))) noData.push(labelOf(id));
      continue;
    }
    if (r.fallback) proxied.push([r.name, labelOf(id)]);
    covered.push({ name: r.name, assetId: id, weight: r.weight, series });
  }

  const coveredTotal = covered.reduce((s, c) => s + c.weight, 0);
  const base = {
    scenario,
    coverage: total > 0 ? coveredTotal / total : 0,
    noData,
    unmatched,
    own,
    proxied,
  };
  if (coveredTotal <= 0) {
    return { ...base, portfolioReturn: null, maxDrawdown: null, contributors: [] };
  }

  const w = covered.map((c) => c.weight / coveredTotal);
  const steps = scenario.dates.length;
  let peak = 0;
  let maxDrawdown = 0;
  let last = 1;
  for (let t = 0; t < steps; t++) {
    const value = covered.reduce((s, c, i) => s + w[i] * c.series[t], 0);
    peak = Math.max(peak, value);
    maxDrawdown = Math.max(maxDrawdown, peak > 0 ? 1 - value / peak : 0);
    last = value;
  }

  const contributors = covered
    .map((c, i) => {
      const assetReturn = c.series[steps - 1] - 1;
      return { name: c.name, assetId: c.assetId, weight: w[i], assetReturn, contribution: w[i] * assetReturn, ...(c.cash ? { cash: true } : {}) };
    })
    .sort((a, b) => a.contribution - b.contribution);

  return { ...base, portfolioReturn: last - 1, maxDrawdown, contributors };
}

export function runAllStressScenarios(rows: StressInputRow[]): StressResult[] {
  return STRESS_SCENARIOS.map((s) => runStressScenario(rows, s));
}

export interface DrawdownLineCheck {
  /** 回撤线（正数，如 0.25） */
  line: number;
  /** 超过回撤线的情景 */
  breached: StressResult[];
  /** 回撤最深的情景 */
  worst: StressResult | null;
  /** 最深那次里非现金部分占已覆盖权重的比例 */
  riskyShare: number | null;
  /**
   * 粗算：要让最深那次守住回撤线，非现金部分约需不超过的比例（同比例缩小、其余为现金）。
   * 已在线内或算不出时为 null。
   */
  riskyShareForLine: number | null;
}

/** 对照回撤线：哪些情景超线，以及按最深一次同比例缩小的粗算 */
export function checkDrawdownLine(results: readonly StressResult[], line: number): DrawdownLineCheck {
  const valid = results.filter((r) => r.maxDrawdown != null);
  const breached = valid.filter((r) => (r.maxDrawdown as number) > line);
  const worst = valid.reduce<StressResult | null>((w, r) => (!w || (r.maxDrawdown as number) > (w.maxDrawdown as number) ? r : w), null);
  const riskyShare = worst ? worst.contributors.filter((c) => !c.cash).reduce((s, c) => s + c.weight, 0) : null;
  const riskyShareForLine = worst && riskyShare != null && (worst.maxDrawdown as number) > line
    ? Math.min(riskyShare, (line / (worst.maxDrawdown as number)) * riskyShare)
    : null;
  return { line, breached, worst, riskyShare, riskyShareForLine };
}

