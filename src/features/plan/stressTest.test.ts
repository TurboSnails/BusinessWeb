import { describe, expect, it } from "vitest";
import { STRESS_SCENARIOS } from "../../data/stressScenarios";
import { alignOwnSeries, checkDrawdownLine, runAllStressScenarios, runStressScenario } from "./stressTest";

const scenario = (id: string) => STRESS_SCENARIOS.find((s) => s.id === id)!;
const FIVE = [
  { name: "红利低波", weight: 20 },
  { name: "纯债基金", weight: 20 },
  { name: "标普500", weight: 20 },
  { name: "黄金ETF", weight: 20 },
  { name: "恒生科技", weight: 20 },
];

describe("历史情景数据", () => {
  it("每个窗口序列长度一致、起点归一为 1，缺数据的资产为 null", () => {
    for (const s of STRESS_SCENARIOS) {
      for (const series of Object.values(s.series)) {
        if (series == null) continue;
        expect(series).toHaveLength(s.dates.length);
        expect(series[0]).toBe(1);
      }
      expect(s.dates[0]).toBe(s.start);
      expect(s.dates[s.dates.length - 1]).toBe(s.end);
    }
    expect(scenario("gfc2008").series.gold).toBeNull();
    expect(scenario("covid2020").series.hstech).toBeNull();
    expect(scenario("hike2022").series.hstech).not.toBeNull();
  });
});

describe("runStressScenario", () => {
  it("2022 加息：五项等权整体小幅下跌，纯债为正、恒生科技拖累最大", () => {
    const r = runStressScenario(FIVE, scenario("hike2022"));
    expect(r.coverage).toBe(1);
    expect(r.portfolioReturn!).toBeLessThan(0);
    expect(r.portfolioReturn!).toBeGreaterThan(-0.15);
    expect(r.contributors[0].name).toBe("恒生科技");
    expect(r.contributors.find((c) => c.name === "纯债基金")!.assetReturn).toBeGreaterThan(0);
    expect(r.maxDrawdown!).toBeGreaterThanOrEqual(-r.portfolioReturn!);
  });

  it("没有数据的资产不替代，只算有数据的部分并列出", () => {
    const r = runStressScenario(FIVE, scenario("gfc2008"));
    expect(r.noData.sort()).toEqual(["恒生科技", "黄金"].sort());
    expect(r.coverage).toBeCloseTo(0.6, 10);
    expect(r.contributors).toHaveLength(3);
  });

  it("单一资产：组合涨跌等于该资产涨跌，回撤不小于终点跌幅", () => {
    const s = scenario("covid2020");
    const r = runStressScenario([{ name: "标普500", weight: 1 }], s);
    const end = s.series.sp500![s.series.sp500!.length - 1] - 1;
    expect(r.portfolioReturn!).toBeCloseTo(end, 10);
    expect(r.maxDrawdown!).toBeGreaterThanOrEqual(-end - 1e-9);
  });

  it("没有可识别资产或权重为空：不给结果", () => {
    expect(runStressScenario([{ name: "某只个股", weight: 10 }], scenario("hike2022")).portfolioReturn).toBeNull();
    expect(runStressScenario([], scenario("hike2022")).coverage).toBe(0);
  });

  it("未识别资产被列出且降低覆盖率", () => {
    const r = runStressScenario([{ name: "标普500", weight: 50 }, { name: "某只个股", weight: 50 }], scenario("hike2022"));
    expect(r.unmatched).toEqual(["某只个股"]);
    expect(r.coverage).toBeCloseTo(0.5, 10);
  });

  it("runAll 覆盖全部情景", () => {
    expect(runAllStressScenarios(FIVE)).toHaveLength(STRESS_SCENARIOS.length);
  });
});

describe("个股用自己的价格", () => {
  const hike = scenario("hike2022");
  // 一只从 2021 年起每天跌 0.1% 的股票（日线，含窗口前的数据）
  const days: string[] = [];
  for (let t = Date.parse("2021-06-01"); t <= Date.parse("2023-01-31"); t += 86400000) days.push(new Date(t).toISOString().slice(0, 10));
  const falling = { dates: days, adjClose: days.map((_, i) => 100 * 0.999 ** i) };

  it("对齐到情景日期并以窗口起点归一", () => {
    const s = alignOwnSeries(falling, hike.dates)!;
    expect(s).toHaveLength(hike.dates.length);
    expect(s[0]).toBe(1);
    expect(s[s.length - 1]).toBeLessThan(0.75);
  });

  it("窗口起点前还没有价格（或断档超过 10 天）返回 null", () => {
    const late = { dates: days.filter((d) => d >= "2022-03-01"), adjClose: falling.adjClose.slice(-days.filter((d) => d >= "2022-03-01").length) };
    expect(alignOwnSeries(late, hike.dates)).toBeNull();
    const gap = { dates: ["2021-10-01", ...days.filter((d) => d >= "2022-03-01")], adjClose: [100, ...late.adjClose] };
    expect(alignOwnSeries(gap, hike.dates)).toBeNull();
  });

  it("有自己序列就不用近似；窗口前未上市才按 fallback 近似并记下", () => {
    const r = runStressScenario([{ name: "某只个股", weight: 1, own: falling, fallback: "标普500" }], hike);
    expect(r.own).toEqual(["某只个股"]);
    expect(r.proxied).toEqual([]);
    expect(r.contributors[0].assetId).toBeNull();
    expect(r.portfolioReturn!).toBeCloseTo(alignOwnSeries(falling, hike.dates)!.at(-1)! - 1, 10);

    const gfc = runStressScenario([{ name: "某只个股", weight: 1, own: falling, fallback: "标普500" }], scenario("gfc2008"));
    expect(gfc.own).toEqual([]);
    expect(gfc.proxied).toEqual([["某只个股", "标普500"]]);
    expect(gfc.portfolioReturn!).toBeCloseTo(scenario("gfc2008").series.sp500!.at(-1)! - 1, 10);
  });

  it("现金不涨不跌；有自己价格却覆盖不到、又没有近似资产的，记为当时无数据", () => {
    const r = runStressScenario([{ name: "标普500", weight: 1 }, { name: "美元现金", weight: 1, cash: true }], hike);
    expect(r.coverage).toBe(1);
    expect(r.portfolioReturn!).toBeCloseTo((hike.series.sp500!.at(-1)! - 1) / 2, 10);
    const btc = { dates: days.filter((d) => d >= "2022-03-01"), adjClose: days.filter((d) => d >= "2022-03-01").map(() => 1) };
    const g = runStressScenario([{ name: "标普500", weight: 1 }, { name: "比特币", weight: 1, own: btc }], hike);
    expect(g.noData).toEqual(["比特币"]);
    expect(g.unmatched).toEqual([]);
  });
});

describe("对照回撤线", () => {
  it("列出超线情景；按最深一次同比例粗算非现金部分上限，现金不算在内", () => {
    const rows = [{ name: "标普500", weight: 80 }, { name: "美元现金", weight: 20, cash: true }];
    const results = runAllStressScenarios(rows);
    const c = checkDrawdownLine(results, 0.25);
    expect(c.worst!.scenario.id).toBe("gfc2008");
    expect(c.breached.map((r) => r.scenario.id)).toContain("gfc2008");
    expect(c.riskyShare).toBeCloseTo(0.8, 10);
    expect(c.riskyShareForLine!).toBeCloseTo((0.25 / c.worst!.maxDrawdown!) * 0.8, 10);
    // 按粗算的比例重跑，最深那次的回撤落在线附近（同比例缩小会略高估回撤，结果不超线）
    const r = c.riskyShareForLine!;
    const rerun = runStressScenario([{ name: "标普500", weight: r }, { name: "美元现金", weight: 1 - r, cash: true }], c.worst!.scenario);
    expect(rerun.maxDrawdown!).toBeLessThanOrEqual(0.25 + 1e-9);
    expect(rerun.maxDrawdown!).toBeGreaterThan(0.2);
  });

  it("都在线内时不给粗算", () => {
    const c = checkDrawdownLine(runAllStressScenarios([{ name: "纯债基金", weight: 1 }]), 0.25);
    expect(c.breached).toEqual([]);
    expect(c.riskyShareForLine).toBeNull();
  });
});

