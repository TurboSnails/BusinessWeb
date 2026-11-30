// 金融企业（银行、保险、券商，及美股 SIC 60–63）估值：PB-ROE 为主，股息贴现作对照（docs/dcf-methods.md 第 6 节）。
// 金融企业的经营现金流含存贷款、保费、客户资金变动，不是自由现金流，套 DCF 没有意义。
// PB-ROE（剩余收益模型的稳态形式）：合理市净率 = (ROE − g) / (股权成本 − g)，合理价 = 每股普通股净资产 × 合理市净率。
// 股权成本的无风险利率、风险溢价与永续增长沿用统一币种规则，但股权成本有独立 10% 下限；可信度与安全边际沿用 DCF 阈值。
import { AUTO_RULES, adsShares, cashFlowCurrency, perpetualFor, riskFreeFor, type PrefillItem, type PrefillLibrary } from "./autofill.ts";
import { ASSESSMENT_RULES, type Credibility } from "./assessment.ts";

export const FIN_RULES = {
  /** ROE 取近几年平均（归母净利润 ÷ 期初期末平均普通股权益） */
  roeYears: 3,
  /** 股权成本的独立下限，不能套用 DCF 的 WACC 8% 下限 */
  coeFloor: 10,
  /** ROE 年际变异系数超过此值视为不稳定 */
  volatileCv: 0.25,
} as const;

export interface FinancialValuation {
  method: "pbRoe";
  label: "PB-ROE";
  status: "ok" | "incomplete";
  /** 算不出时的原因；算出时为一句口径说明 */
  reason: string;
  fair: number | null;
  buyBelow: number | null;
  credibility: Credibility | null;
  credibilityReasons: string[];
  bvps: number | null;
  /** 近几年平均 ROE（小数） */
  roe: number | null;
  roeYears: { year: string; roe: number }[];
  /** 股权成本、永续增长（小数） */
  coe: number;
  growth: number;
  justifiedPb: number | null;
  currentPb: number | null;
  /** 现价隐含的股权成本（小数）：g + (ROE − g) / 现价市净率 */
  impliedCoe: number | null;
  /** 股息贴现对照：每股股息 ×(1+g)/(股权成本 − g) */
  ddm: { dps: number; fair: number } | null;
  inputs: { label: string; value: string }[];
  verdict: string;
  tone: "good" | "neutral" | "caution";
}

const pct = (v: number, d = 1) => `${(v * 100).toFixed(d)}%`;
const money = (v: number) => Number(v.toPrecision(4)).toString();

/** 逐年 ROE：归母净利润 ÷ 期初期末平均普通股权益（缺期初时用期末） */
export function roeHistory(item: PrefillItem): { year: string; roe: number }[] {
  const out: { year: string; roe: number }[] = [];
  item.years.forEach((r, i) => {
    const ni = r[7], end = r[8], beg = item.years[i + 1]?.[8];
    if (ni == null || end == null || end <= 0) return;
    const base = beg != null && beg > 0 ? (end + beg) / 2 : end;
    out.push({ year: r[0], roe: ni / base });
  });
  return out;
}

export function valueFinancial(item: PrefillItem, riskFree: PrefillLibrary["riskFree"]): FinancialValuation {
  const rf = riskFreeFor(item, riskFree);
  const basis = item.ah || (item.m === "us" && cashFlowCurrency(item) === "CNY") ? "cn" : item.m;
  const erp = AUTO_RULES.erp[basis];
  const beta = item.beta ?? 1;
  const [, hi] = AUTO_RULES.wacc[basis];
  const lo = FIN_RULES.coeFloor;
  const coeRaw = rf.value + beta * erp;
  const coe = Math.min(hi, Math.max(lo, coeRaw)) / 100;
  const g = perpetualFor(rf.value) / 100;
  const history = roeHistory(item).slice(0, FIN_RULES.roeYears);
  const roe = history.length >= 2 ? history.reduce((s, h) => s + h.roe, 0) / history.length : null;
  const shares = adsShares(item);
  const equity = item.eq ?? item.years[0]?.[8] ?? null;
  const bvps = equity != null && shares != null && shares > 0 ? equity / shares : null;
  const currentPb = bvps != null && bvps > 0 ? item.px / bvps : null;
  const ddm = item.dps != null && item.dps > 0 && coe > g ? { dps: item.dps, fair: (item.dps * (1 + g)) / (coe - g) } : null;
  const inputs: FinancialValuation["inputs"] = [
    { label: "每股普通股净资产", value: bvps == null ? "—" : `${money(bvps)} ${item.ccy}（${item.bs ?? item.fy} 归母权益扣优先股、永续债 ÷ ${item.ah ? "A 股" : ""}总股本）` },
    { label: "ROE", value: roe == null ? "—" : `${pct(roe)}（近 ${history.length} 年平均：${history.map(h => `${h.year} ${pct(h.roe)}`).join(" / ")}）` },
    { label: "股权成本", value: `${pct(coe)}（${rf.label} ${rf.value.toFixed(2)}% + β ${beta.toFixed(2)} × 股权风险溢价 ${erp}%${Math.abs(coe * 100 - coeRaw) > 1e-9 ?`，按 ${lo}%～${hi}% 区间取` : ""}）` },
    { label: "永续增长", value: `${pct(g)}（不高于${rf.label}，上限 ${AUTO_RULES.perpetualCap}%）` },
  ];
  const base = { method: "pbRoe" as const, label: "PB-ROE" as const, bvps, roe, roeYears: history, coe, growth: g, currentPb, ddm, inputs };
  const fail = (reason: string): FinancialValuation => ({ ...base, status: "incomplete", reason, fair: null, buyBelow: null, credibility: null, credibilityReasons: [], justifiedPb: null, impliedCoe: null, verdict: reason, tone: "neutral" });
  if (bvps == null || bvps <= 0) return fail("缺普通股净资产或股本，无法用 PB-ROE 估值");
  if (roe == null) return fail("可用的 ROE 不足 2 年（缺归母净利润或权益），无法用 PB-ROE 估值");
  if (roe <= g) return fail(`近年平均 ROE ${pct(roe)} 不高于永续增长 ${pct(g)}，PB-ROE 给不出正的合理市净率；更适合按清算价值或资产质量判断`);
  const justifiedPb = (roe - g) / (coe - g);
  const fair = bvps * justifiedPb;
  const impliedCoe = currentPb != null && currentPb > 0 ? g + (roe - g) / currentPb : null;
  // 可信度：ROE 年数、是否亏损、是否稳定；合理价偏离现价过远视为口径问题
  const reasons: string[] = [];
  let level = "high" as Credibility;
  const down = (to: Credibility, why: string) => { reasons.push(why); if (to === "low" || level === "high") level = to; };
  if (history.length < FIN_RULES.roeYears) down("medium", `只有 ${history.length} 年 ROE`);
  if (history.some(h => h.roe <= 0)) down("low", "近年有亏损年份");
  else {
    const cv = Math.sqrt(history.reduce((s, h) => s + (h.roe - roe) ** 2, 0) / history.length) / roe;
    if (cv > FIN_RULES.volatileCv) down("medium", `ROE 年际波动大（变异系数 ${cv.toFixed(2)}）`);
    else reasons.push(`近 ${history.length} 年 ROE 均为正且较稳定`);
  }
  const ratio = item.px > 0 ? fair / item.px : null;
  const outlier = ratio != null && ratio > ASSESSMENT_RULES.outlierMultiple;
  if (outlier) down("low", `合理价超过现价 ${ASSESSMENT_RULES.outlierMultiple} 倍，多半是权益或股本口径问题，未给买入参考价`);
  else if (ratio != null && ratio < 1 / ASSESSMENT_RULES.outlierMultiple && level === "high") down("medium", `合理价不到现价的 1/${ASSESSMENT_RULES.outlierMultiple}，需结合资产质量与成长性判断`);
  const margin = ASSESSMENT_RULES.margin[level];
  const buyBelow = outlier ? null : fair * (1 - margin);
  let verdict: string, tone: FinancialValuation["tone"];
  if (outlier) { verdict = `PB-ROE 合理价是现价的 ${ratio!.toFixed(1)} 倍，更可能是数据口径问题；未给买入参考价，请先核对净资产与股本。`; tone = "caution"; }
  else if (level === "low") { verdict = "ROE 不稳定（有亏损年份），PB-ROE 结果仅供参考，需结合资产质量、拨备与资本充足率判断。"; tone = "caution"; }
  else if (buyBelow != null && item.px <= buyBelow) { verdict = `现价低于 PB-ROE 买入参考价（已留 ${margin * 100}% 安全边际），现价隐含股权成本 ${impliedCoe != null ? pct(impliedCoe) : "—"}，高于模型的 ${pct(coe)}。`; tone = "good"; }
  else if (item.px <= fair) { verdict = `现价低于 PB-ROE 合理价但安全边际不足 ${margin * 100}%，可列入观察。`; tone = "neutral"; }
  else { verdict = `现价高于 PB-ROE 合理价，市场按市净率 ${currentPb?.toFixed(2) ?? "—"} 定价，隐含股权成本 ${impliedCoe != null ? pct(impliedCoe) : "—"}，低于模型的 ${pct(coe)}。`; tone = "caution"; }
  return {
    ...base, status: "ok", reason: `合理市净率 = (ROE ${pct(roe)} − g ${pct(g)}) ÷ (股权成本 ${pct(coe)} − g) = ${justifiedPb.toFixed(2)} 倍`,
    fair, buyBelow, credibility: level, credibilityReasons: reasons, justifiedPb, impliedCoe, verdict, tone,
  };
}
