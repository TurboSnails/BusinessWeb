import { describe, expect, it } from "vitest";
import { calculateMultiples, EBITDA_BANDS } from "./multiples.ts";
import { sampleInput } from "./fixtures.ts";

// EBITDA 200、现金 50、负债 200、股本 10 → 企业价值 1000/1700/2400，股权价值再减净负债 150 → 85、155、225
describe("calculateMultiples", () => {
  it("倍数得到企业价值，扣净负债后才是每股价格", () => {
    const bands = calculateMultiples(sampleInput());
    expect(bands.map((b) => b.price)).toEqual([85, 155, 225]);
    expect(bands.map((b) => b.label)).toEqual(["Low", "Mid", "High"]);
    expect(bands.every((b) => b.status === "calculated")).toBe(true);
  });

  it("金额与股本单位换算后结果不变", () => {
    const bands = calculateMultiples(
      sampleInput({ moneyUnit: "yi", shareUnit: "yi", ebitda: 2e-6, cash: 5e-7, debt: 2e-6, shares: 1e-7 }),
    );
    expect(bands[0].price).toBeCloseTo(85, 6);
  });

  it("少数股东权益也要扣除；净负债吞掉企业价值时不给价格", () => {
    expect(calculateMultiples(sampleInput({ minority: 100 }))[0].price).toBe(75);
    const bands = calculateMultiples(sampleInput({ debt: 1100 }));
    expect(bands[0].status).toBe("notApplicable");
    expect(bands[0].price).toBeNull();
    expect(bands[1].price).toBeCloseTo(65, 6);
  });

  it("现金、负债未填时按 0 并在说明里写明", () => {
    const [low] = calculateMultiples(sampleInput({ cash: null, debt: null }));
    expect(low.price).toBe(100);
    expect(low.reason).toContain("现金、有息负债未填按 0");
  });

  it("EBITDA 未填 → 缺数据", () => {
    const bands = calculateMultiples(sampleInput({ ebitda: null }));
    expect(bands.every((b) => b.status === "missingData")).toBe(true);
    expect(bands.every((b) => b.price === null)).toBe(true);
  });

  it("EBITDA 为负（亏损或金融股）→ 不适用", () => {
    const bands = calculateMultiples(sampleInput({ ebitda: -50 }));
    expect(bands).toHaveLength(EBITDA_BANDS.length);
    expect(bands.every((b) => b.status === "notApplicable")).toBe(true);
  });

  it("股本非正 → 输入无效", () => {
    const bands = calculateMultiples(sampleInput({ shares: 0 }));
    expect(bands.every((b) => b.status === "invalidInput")).toBe(true);
  });
});
