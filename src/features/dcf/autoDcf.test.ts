import { describe, expect, it } from "vitest";
import { buildAutoDcf, autoDcfKey, encodeAutoSummary, parseAutoSummary } from "./autoDcf";
import { dcfOf } from "../candidates/links";
import { matchDcfFilter } from "./filter";
import type { PrefillItem, PrefillLibrary } from "./autofill";
import type { DcfRecord } from "./types";

const YI = 1e8;
const item = (c: string, extra: Partial<PrefillItem> = {}): PrefillItem => ({
  m: "cn", c, n: c, g: ["沪深300"], px: 100, pxDate: "2026-10-20", ccy: "CNY", fy: "2025-12-31",
  years: [["2025", 300 * YI, 120 * YI, 20 * YI], ["2024", 280 * YI, 110 * YI, 20 * YI], ["2023", 260 * YI, 100 * YI, 20 * YI]],
  cash: 50 * YI, inv: 0, debt: 0, shares: 10 * YI, interest: 0, pretax: 100 * YI, tax: 25 * YI, ebitda: 120 * YI, ni: 75 * YI,
  beta: 1, betaRaw: 1, betaWeeks: 104, src: "", at: "", ...extra,
});
const lib: PrefillLibrary = { schemaVersion: 1, generatedAt: "", universe: 3, issues: [],
  riskFree: { cn: { value: 1.65, date: null, label: "" }, us: { value: 4.2, date: null, label: "" } },
  items: [item("600001"), item("600002", { fin: true, org: "银行" }), item("600003", { px: 10000 })] };
const record = (code: string, price: number, mos: number) => ({ market: "cn", code, savedAt: "2026-10-01T00:00:00Z", input: { currency: "CNY" }, result: { price, mos } }) as unknown as DcfRecord;

describe("列表里的 DCF：本人优先、自动补位、按最新价", () => {
  const auto = buildAutoDcf(lib);
  const tools = { dcf: [record("600003", 12000, 0.5)], valuation: [], grid: [], auto };
  it("自动估值给出合理价、买入参考价；金融企业标为不适用", () => {
    const a = auto.get(autoDcfKey("cn", "600001"))!;
    expect(a.status).toBe("ok");
    expect(a.fair).toBeGreaterThan(0);
    expect(a.buyBelow).toBeCloseTo(a.fair! * 0.8, 6);
    expect(auto.get(autoDcfKey("cn", "600002"))).toMatchObject({ status: "financial", fair: null });
  });
  it("本人记录优先，安全边际按最新价重算而不是保存时的值", () => {
    const d = dcfOf("cn", "600003", tools, "2026-10-20")!;
    expect(d.source).toBe("mine");
    expect(d.currentFresh).toBe(true);
    expect(d.mos).toBeCloseTo((12000 - 10000) / 10000, 10);
    expect(dcfOf("cn", "600001", tools)!.source).toBe("auto");
    expect(dcfOf("cn", "999999", tools)).toBeUndefined();
  });
  it("筛选：有估值 / 不适用 / 我算过的 / 低于买入参考价", () => {
    const fin = dcfOf("cn", "600002", tools);
    expect(matchDcfFilter("done", fin)).toBe(false);
    expect(matchDcfFilter("none", fin)).toBe(true);
    expect(matchDcfFilter("mine", dcfOf("cn", "600003", tools))).toBe(true);
    expect(matchDcfFilter("mine", dcfOf("cn", "600001", tools))).toBe(false);
    const cheap = { price: 200, mos: 1, current: 100, buyBelow: 160 };
    expect(matchDcfFilter("buy", cheap)).toBe(true);
    expect(matchDcfFilter("buy", { ...cheap, current: 170 })).toBe(false);
  });
  it("ADS 每份价值是普通股的 4 倍，比例缺失时不出价", () => {
    const direct = item("PDD", { m: "us", ccy: "USD", cfc: "CNY", shares: 40 * YI });
    const ordinary = buildAutoDcf({ ...lib, items: [direct] }).get(autoDcfKey("us", "PDD"))!;
    const converted = buildAutoDcf({ ...lib, items: [{ ...direct, adr: { per: 4 } }] }).get(autoDcfKey("us", "PDD"))!;
    expect(ordinary.status).toBe("ok");
    expect(converted.fair).toBeCloseTo(ordinary.fair! * 4, 6);
    const unknown = buildAutoDcf({ ...lib, items: [{ ...direct, adr: { per: null } }] }).get(autoDcfKey("us", "PDD"))!;
    expect(unknown).toMatchObject({ status: "incomplete", fair: null });
  });
  it("A+H 的 H 股合理价等于 A 股乘汇率", () => {
    const a = item("601899");
    const h = item("02899", { m: "hk", ccy: "HKD", px: 100, fx: { from: "CNY", rate: 1.1774, date: "2026-11-30" },
      ah: { code: "601899", px: 100, pxDate: "2026-11-30", hBeta: 0.8 } });
    const values = buildAutoDcf({ ...lib, items: [a, h] });
    const av = values.get(autoDcfKey("cn", "601899"))!, hv = values.get(autoDcfKey("hk", "02899"))!;
    expect(hv.fair).toBeCloseTo(av.fair! * 1.1774, 6);
  });
  it("缺失负债和非正股权价值均为数据不全，不发布负合理价", () => {
    const values = buildAutoDcf({ ...lib, items: [item("600010", { debt: null }), item("600011", { debt: 99999 * YI })] });
    expect(values.get(autoDcfKey("cn", "600010"))).toMatchObject({ status: "incomplete", fair: null });
    expect(values.get(autoDcfKey("cn", "600011"))).toMatchObject({ status: "incomplete", fair: null });
  });
  it("金融企业 PB-ROE 价值只放 model，不进入 DCF fair", () => {
    const bank = item("000001", { fin: true, org: "银行", eq: 200 * YI, dps: 0.6,
      years: [["2025", 300 * YI, 120 * YI, 20 * YI, null, null, 0, 30 * YI, 200 * YI],
        ["2024", 280 * YI, 110 * YI, 20 * YI, null, null, 0, 28 * YI, 180 * YI],
        ["2023", 260 * YI, 100 * YI, 20 * YI, null, null, 0, 25 * YI, 160 * YI]] });
    const value = buildAutoDcf({ ...lib, items: [bank] }).get(autoDcfKey("cn", "000001"))!;
    expect(value).toMatchObject({ status: "financial", fair: null });
    expect(value.model?.method).toBe("pbRoe");
    expect(value.model?.fair).toBeGreaterThan(0);
  });
  it("合理价超过现价 3 倍时单独标 outlier 并从默认筛选排除；低于 1/3 仍保留", () => {
    const values = buildAutoDcf({ ...lib, items: [item("600061", { px: 1 }), item("600003", { px: 10000 })] });
    const odd = values.get(autoDcfKey("cn", "600061"))!;
    expect(odd).toMatchObject({ status: "outlier", fair: null, buyBelow: null, credibility: "low" });
    const tools = { dcf: [], valuation: [], grid: [], auto: values };
    expect(dcfOf("cn", "600061", tools)?.price).toBeNull();
    expect(matchDcfFilter("done", dcfOf("cn", "600061", tools))).toBe(false);
    expect(matchDcfFilter("none", dcfOf("cn", "600061", tools))).toBe(true);
    const low = values.get(autoDcfKey("cn", "600003"))!;
    expect(low.status).toBe("ok");
    expect(low.fair).toBeGreaterThan(0);
    expect(low.credibility).toBe("medium");
    const parsed = parseAutoSummary(JSON.parse(JSON.stringify(encodeAutoSummary(values, "t"))))!;
    expect(parsed.get(autoDcfKey("cn", "600061"))).toMatchObject({ status: "outlier", fair: null });
  });
  it("云端预算的摘要解析后与浏览器现算完全一致", async () => {
    const parsed = parseAutoSummary(JSON.parse(JSON.stringify(encodeAutoSummary(auto, "t"))))!;
    expect([...parsed.keys()].sort()).toEqual([...auto.keys()].sort());
    for (const [k, v] of auto) {
      const p = parsed.get(k)!;
      expect(p.status).toBe(v.status);
      expect(p.credibility).toBe(v.credibility);
      if (v.fair != null) expect(p.fair!).toBeCloseTo(v.fair, 3); else expect(p.fair).toBeNull();
    }
    expect(parseAutoSummary({ schemaVersion: 2, items: {} })).toBeNull();
    // 现价日期随摘要往返；旧版 6 列摘要没有日期也能解析
    expect(parsed.get(autoDcfKey("cn", "600001"))?.priceDate).toBe("2026-10-20");
    const old = parseAutoSummary({ schemaVersion: 1, items: { "cn:1": [0, 10, 8, "m", 9, "CNY"] } })!;
    expect(old.get("cn:1")).toMatchObject({ current: 9, priceDate: null });
    expect(old.get("cn:1")?.priceLive).toBeUndefined();
  });
});
