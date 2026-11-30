import { describe, expect, it } from "vitest";
import { valueFinancial } from "./financialModel";
import type { PrefillItem, PrefillLibrary } from "./autofill";

const YI = 1e8;
const riskFree: PrefillLibrary["riskFree"] = {
  cn: { value: 1.65, date: "2026-11-30", label: "中国10年期国债" },
  us: { value: 4.2, date: "2026-11-30", label: "美国10年期国债" },
};
const bank: PrefillItem = {
  m: "cn", c: "000001", n: "样本银行", g: [], px: 12, pxDate: "2026-11-30", ccy: "CNY", fy: "2025-12-31", fin: true, org: "银行",
  years: [["2025", 300 * YI, null, null, null, null, null, 30 * YI, 200 * YI],
    ["2024", 280 * YI, null, null, null, null, null, 28 * YI, 180 * YI],
    ["2023", 260 * YI, null, null, null, null, null, 25 * YI, 160 * YI]],
  cash: null, inv: null, debt: null, shares: 10 * YI, interest: null, pretax: null, tax: null, ebitda: null, ni: 30 * YI,
  eq: 200 * YI, dps: 0.6, beta: 1, betaRaw: 1, betaWeeks: 104, src: "", at: "",
};

describe("金融企业 PB-ROE / 股息模型", () => {
  it("用平均普通股权益计算 ROE，合理 PB 与股息对照分开", () => {
    const v = valueFinancial(bank, riskFree);
    expect(v.status).toBe("ok");
    expect(v.bvps).toBe(20);
    expect(v.roeYears).toHaveLength(3);
    expect(v.roe!).toBeCloseTo((30 / 190 + 28 / 170 + 25 / 160) / 3, 8);
    expect(v.coe).toBe(0.08);
    expect(v.growth).toBe(0.015);
    expect(v.justifiedPb).toBeCloseTo((v.roe! - 0.015) / 0.065, 8);
    expect(v.fair).toBeCloseTo(20 * v.justifiedPb!, 8);
    expect(v.ddm?.fair).toBeCloseTo(0.6 * 1.015 / 0.065, 8);
  });
  it("ADS 比例未知或 ROE 不足时保留空价并说明原因", () => {
    const ads = valueFinancial({ ...bank, m: "us", ccy: "USD", adr: { per: null } }, riskFree);
    expect(ads).toMatchObject({ status: "incomplete", fair: null, bvps: null });
    expect(ads.reason).toContain("缺普通股净资产或股本");
    const short = valueFinancial({ ...bank, years: bank.years.slice(0, 1) }, riskFree);
    expect(short).toMatchObject({ status: "incomplete", fair: null });
    expect(short.reason).toContain("不足 2 年");
  });
  it("A+H 金融企业也复用 A 股股权成本上限", () => {
    const a = valueFinancial({ ...bank, beta: 2 }, riskFree);
    const h = valueFinancial({ ...bank, m: "hk", c: "03968", ccy: "HKD", beta: 2, cfc: "CNY",
      fx: { from: "CNY", rate: 1.1774, date: "2026-11-30" }, ah: { code: "600036", px: 40, pxDate: "2026-11-30", hBeta: 0.7 } }, riskFree);
    expect(a.coe).toBe(0.12);
    expect(h.coe).toBe(a.coe);
  });
});
