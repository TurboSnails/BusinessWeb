import { describe, expect, it } from "vitest";
import { assess, credibility, scenarios } from "./assessment";
import { calculateSheetDcf } from "./engine";
import type { PrefillItem } from "./autofill";
import type { DcfSheetInput } from "./types";

const input = (over: Partial<DcfSheetInput> = {}): DcfSheetInput => ({
  company: "x", code: "x", market: "cn", currency: "CNY", moneyUnit: "yi", shareUnit: "yi", baseYear: 2025,
  baseFcf: 100, growth: 8, perpetualGrowth: 2.5, discountRate: 9, cash: 0, debt: 0, shares: 10, currentPrice: 100, ebitda: null,
  marketCap: null, beta: null, interestExpense: null, pretaxIncome: null, taxPaid: null, riskFreeRate: null, marketReturn: null, fadeYears: 5, ...over,
});
const YI = 1e8;
const steady = { years: [["2025", 0, 120 * YI, 20 * YI], ["2024", 0, 110 * YI, 20 * YI], ["2023", 0, 100 * YI, 20 * YI], ["2022", 0, 95 * YI, 20 * YI]] } as unknown as PrefillItem;

describe("估值判断", () => {
  it("三情景：悲观增速减半且折现+1%，乐观增速×1.5（最多+5点）且折现−1%，价格依次升高", () => {
    const [bear, base, bull] = scenarios(input());
    expect([bear.growth, bear.discountRate, bull.growth, bull.discountRate]).toEqual([4, 10, 12, 8]);
    expect(base.price).toBeCloseTo(calculateSheetDcf(input()).price!, 6);
    expect(bear.price!).toBeLessThan(base.price!);
    expect(bull.price!).toBeGreaterThan(base.price!);
    expect(scenarios(input({ growth: 14 }))[2].growth).toBe(19);
  });
  it("可信度：现金流稳定为高；有负现金流为低；手动填写为中", () => {
    expect(credibility(steady, 0.6).level).toBe("high");
    const neg = { years: [...steady.years.slice(0, 3), ["2022", 0, 5 * YI, 20 * YI]] } as unknown as PrefillItem;
    expect(credibility(neg, 0.6)).toMatchObject({ level: "low" });
    expect(credibility(null, 0.6).level).toBe("medium");
    expect(credibility(steady, 0.9).reasons.join()).toContain("终值占企业价值 90%");
  });
  it("最近 12 个月现金流明显低于估值起点：年报再稳也至多为中", () => {
    const withTtm = (ocf: number) => ({ ...steady, fy: "2025-12-31", ttm: { end: "2026-09-30", ocf: ocf * YI, capex: 20 * YI } }) as unknown as PrefillItem;
    // 起点 =（TTM + 90 + 80）/ 3：TTM 80 → 起点 83；TTM 40 → 起点 70，只剩 57%
    expect(credibility(withTtm(100), 0.6).level).toBe("high");
    const weak = credibility(withTtm(60), 0.6);
    expect(weak.level).toBe("medium");
    expect(weak.reasons.join()).toContain("最近 12 个月自由现金流只有估值起点的 57%");
    expect(credibility(withTtm(10), 0.6)).toMatchObject({ level: "medium" });
  });
  it("买入参考价按可信度留安全边际，结论随现价位置变化", () => {
    const fair = calculateSheetDcf(input()).price!;
    const cheap = assess(input({ currentPrice: fair * 0.5 }), steady, null)!;
    expect(cheap.requiredMargin).toBe(0.2);
    expect(cheap.buyBelow).toBeCloseTo(fair * 0.8, 6);
    expect(cheap.tone).toBe("good");
    expect(assess(input({ currentPrice: fair * 0.9 }), steady, null)!.verdict).toContain("可列入观察");
    expect(assess(input({ currentPrice: fair * 10 }), steady, 25)!.verdict).toContain("市场隐含未来五年增速约 25.0%");
    expect(assess(input({ baseFcf: -5 }), steady, null)).toBeNull();
  });
  it("合理价超过现价 3 倍：可信度低、不给买入参考价（A+H 股本、币种口径错误不能变成买点）", () => {
    const fair = calculateSheetDcf(input()).price!;
    const odd = assess(input({ currentPrice: fair / 4 }), steady, null)!;
    expect(odd.outlier).toBe(true);
    expect(odd.credibility).toBe("low");
    expect(odd.buyBelow).toBeNull();
    expect(odd.verdict).toContain("合理价异常，需人工核对");
    expect(odd.credibilityReasons.join()).toContain("未给买入参考价");
  });
  it("合理价不到现价 1/3：可信度至多为中", () => {
    const fair = calculateSheetDcf(input()).price!;
    const rich = assess(input({ currentPrice: fair * 4 }), steady, null)!;
    expect(rich.outlier).toBe(false);
    expect(rich.credibility).toBe("medium");
    expect(rich.buyBelow).toBeCloseTo(fair * 0.7, 6);
  });
});
