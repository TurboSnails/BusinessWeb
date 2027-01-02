// @vitest-environment jsdom
import { it, expect, vi } from "vitest";
import { loadReports, loadReportArchive, removeStandaloneReport, saveReport, exportReport, importReport } from "./storage";
it("ignores unknown report versions without crashing", () => {
  localStorage.setItem(
    "businessweb.valuation.v1",
    JSON.stringify([{ schemaVersion: 99 }]),
  );
  expect(loadReports()).toEqual([]);
  localStorage.clear();
});
it("reports storage errors instead of claiming a save succeeded", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("full");
  });
  expect(saveReport({ schemaVersion: 1 } as never).ok).toBe(false);
  vi.restoreAllMocks();
});

import fixture from "./report.fixture.json";
it('accepts reports from every supported local valuation backend', () => {
  for (const backend of ['pi', 'codex', 'claude', 'opencode', 'agy', 'kimi']) {
    expect(importReport(JSON.stringify({ ...fixture, backend })).backend).toBe(backend)
  }
});
it("rejects malformed nested analysis and DCF in imported reports", () => {
  const valid = importReport(JSON.stringify(fixture));
  expect(valid.snapshot.security.code).toBe("AAPL");
  const badAnalysis = structuredClone(fixture);
  (badAnalysis.assumptions as unknown as { analysis: unknown[] }).analysis = [
    {},
  ];
  expect(() => importReport(JSON.stringify(badAnalysis))).toThrow(/报告格式/);
  const badDcf = structuredClone(fixture);
  (badDcf.assumptions.scenarios.base as unknown as { dcf: unknown }).dcf = {};
  expect(() => importReport(JSON.stringify(badDcf))).toThrow(/报告格式/);
});
it("accepts non-operating discount and shows the effective bridge amount in markdown", () => {
  const report = structuredClone(fixture);
  const dcf = {
    kind: "fcff",
    cashflows: [100],
    discountRate: 0.1,
    terminalGrowth: 0.02,
    shares: 100,
    cash: 1000,
    debt: 500,
    preferred: 0,
    minority: 10,
    nonOperating: 200,
    nonOperatingDiscount: 0.7,
    financingNote: "",
  };
  (report.assumptions.scenarios.base as unknown as { dcf: unknown }).dcf = dcf;
  (report.results.base as unknown as { dcf: unknown }).dcf = {
    status: "calculated",
    price: 15,
    reason: "FCFF / 1年；估值基准日价值；非经营资产按70%计入",
    equityValue: 1500,
    nonOperatingEffective: 140,
  };
  const imported = importReport(JSON.stringify(report));
  const markdown = exportReport(imported, "markdown");
  expect(markdown).toContain("非经营资产按70%计入");
  expect(markdown).toContain("实际生效 140");
});

import { applyRestore, buildLocalBackup } from "../local-backup/backup";

it("第 21 份与同一时刻另一证券不会挤掉旧记录，整库备份可在空浏览器恢复", () => {
  localStorage.clear();
  const report = importReport(JSON.stringify(fixture));
  const raw = JSON.stringify([report, { schemaVersion: 99 }]);
  localStorage.setItem("businessweb.valuation.v1", raw);
  for (let i = 1; i <= 20; i++)
    expect(saveReport({ ...report, createdAt: new Date(Date.parse(report.createdAt) + i).toISOString() }).ok).toBe(true);
  const other = structuredClone(report);
  other.snapshot.security.code = other.assumptions.security.code = "MSFT";
  expect(saveReport(other).ok).toBe(true);
  expect(saveReport({ ...other, cliVersion: "different" }).ok).toBe(false);
  expect(loadReports()).toHaveLength(22);
  expect(loadReportArchive().corrupt).toBe(1);
  const backup = buildLocalBackup(localStorage, "test");
  localStorage.clear();
  expect(applyRestore(localStorage, backup).failed).toEqual([]);
  expect(loadReports()).toHaveLength(22);
  expect(localStorage.getItem("businessweb.valuation.v1")).toBe(raw);
  localStorage.clear();
});

it("旧数组损坏也不重写，空间不足明确提示且保留之前的版本", () => {
  localStorage.clear();
  localStorage.setItem("businessweb.valuation.v1", "{");
  const report = importReport(JSON.stringify(fixture));
  expect(saveReport(report).ok).toBe(true);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
  expect(saveReport({ ...report, createdAt: "2031-01-01T00:00:00Z" }).error).toMatch(/空间不足/);
  expect(loadReportArchive().corrupt).toBe(1);
  expect(loadReports()).toHaveLength(1);
  expect(localStorage.getItem("businessweb.valuation.v1")).toBe("{");
  vi.restoreAllMocks();
  localStorage.clear();
});

it("有笔记或内容已变化时阻止清理，清理单份不会影响旧库", () => {
  const report = importReport(JSON.stringify(fixture));
  localStorage.setItem("businessweb.valuation.v1", "[]");
  saveReport(report);
  const key = "businessweb.valuation.review.v1:us:AAPL:" + report.createdAt;
  localStorage.setItem(key, "test");
  expect(removeStandaloneReport(report)).toMatch(/笔记/);
  localStorage.removeItem(key);
  expect(removeStandaloneReport({ ...report, cliVersion: "v" })).toMatch(/变化/);
  expect(removeStandaloneReport(report)).toBeNull();
  expect(loadReports()).toHaveLength(0);
  expect(localStorage.getItem("businessweb.valuation.v1")).toBe("[]");
  localStorage.clear();
});

import { loadLast } from "./session";
it("会话里损坏的上次报告不能让工作台白屏", () => {
  const bad = structuredClone(fixture);
  Object.assign(bad.snapshot.facts.revenue, { currency: {} });
  for (const raw of ["{", "null", JSON.stringify({ snapshot: fixture.snapshot }), JSON.stringify(bad)]) {
    sessionStorage.setItem("valuation-last", raw);
    expect(loadLast()).toBeNull();
  }
  sessionStorage.setItem("valuation-last", JSON.stringify(fixture));
  expect(loadLast()).toEqual(fixture);
  sessionStorage.removeItem("valuation-last");
});
