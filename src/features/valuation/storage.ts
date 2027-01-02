import type { ValuationReport } from "./types.ts";
import { METHODS, SCENARIOS } from "./types.ts";
import { validateSnapshot } from "./validation.ts";
const KEY = "businessweb.valuation.v1";
const finite = (n: unknown) => typeof n === "number" && Number.isFinite(n);
const nullable = (n: unknown) => n === null || finite(n);
const strings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string");
type Rec = Record<string, unknown>;
function validDcf(value: unknown): boolean {
  const d = value as Rec | null;
  return (
    d === null ||
    (!!d &&
      ["fcff", "fcfe"].includes(d.kind as string) &&
      Array.isArray(d.cashflows) &&
      d.cashflows.length > 0 &&
      d.cashflows.length <= 15 &&
      d.cashflows.every(finite) &&
      finite(d.discountRate) &&
      finite(d.terminalGrowth) &&
      nullable(d.shares) &&
      ["cash", "debt", "preferred", "minority", "nonOperating"].every(
        (k) => d[k] === undefined || nullable(d[k]),
      ) &&
      (d.nonOperatingDiscount === undefined ||
        nullable(d.nonOperatingDiscount)) &&
      (d.financingNote === undefined || typeof d.financingNote === "string") &&
      (d.projections === undefined ||
        (Array.isArray(d.projections) &&
          d.projections.every(
            (item: unknown) =>
              !!item &&
              [
                "revenue",
                "ebitMargin",
                "taxRate",
                "da",
                "capex",
                "workingCapitalIncrease",
              ].every((k) => finite((item as Rec)[k])),
          ))))
  );
}
export function isReport(value: unknown): value is ValuationReport {
  try {
    const v = value as ValuationReport;
    if (
      !v ||
      v.schemaVersion !== 1 ||
      !validateSnapshot(v.snapshot).ok ||
      !v.assumptions ||
      v.assumptions.schemaVersion !== 1 ||
      !v.results ||
      typeof v.createdAt !== "string" ||
      !Number.isFinite(Date.parse(v.createdAt)) ||
      !["pi", "codex", "claude", "opencode", "agy", "kimi"].includes(v.backend) ||
      typeof v.requestedModelId !== "string" ||
      typeof v.cliVersion !== "string" ||
      !(v.resolvedModelId === null || typeof v.resolvedModelId === "string")
    )
      return false;
    const a = v.assumptions,
      ids = new Set(v.snapshot.sources.map((s) => s.id));
    if (
      a.security.code !== v.snapshot.security.code ||
      a.security.market !== v.snapshot.security.market ||
      a.security.quoteCurrency !== v.snapshot.security.quoteCurrency ||
      a.valuationDate !== v.snapshot.asOf ||
      !Array.isArray(a.analysis) ||
      !a.analysis.every(
        (x) =>
          x &&
          typeof x.dimension === "string" &&
          typeof x.conclusion === "string" &&
          typeof x.falsification === "string" &&
          strings(x.evidence) &&
          strings(x.sourceIds) &&
          x.sourceIds.every((id) => ids.has(id)),
      )
    )
      return false;
    return SCENARIOS.every((k) => {
      const s = a.scenarios?.[k];
      return (
        s &&
        typeof s.rationale === "string" &&
        strings(s.sourceIds) &&
        s.sourceIds.every((id) => ids.has(id)) &&
        Number.isInteger(s.year) &&
        finite(s.requiredReturn) &&
        [
          "eps",
          "revenue",
          "bvps",
          "shares",
          "growth",
          "pe",
          "peg",
          "ps",
          "pb",
        ].every((f) => nullable(s[f as keyof typeof s])) &&
        validDcf(s.dcf) &&
        validDcf(s.multistage) &&
        METHODS.every((m) => {
          const r = v.results[k]?.[m],
            suitability = a.methodSuitability?.[m];
          return (
            r &&
            typeof r.reason === "string" &&
            nullable(r.price) &&
            [
              "calculated",
              "notApplicable",
              "missingData",
              "invalidInput",
            ].includes(r.status) &&
            (r.presentPrice === undefined || nullable(r.presentPrice)) &&
            ["enterpriseValue", "equityValue", "terminalShare", "nonOperatingEffective"].every(
              (f) =>
                r[f as keyof typeof r] === undefined ||
                finite(r[f as keyof typeof r]),
            ) &&
            (r.cashflows === undefined ||
              (Array.isArray(r.cashflows) && r.cashflows.every(finite))) &&
            suitability &&
            typeof suitability.applicable === "boolean" &&
            typeof suitability.reason === "string"
          );
        })
      );
    });
  } catch {
    return false;
  }
}
const REPORT_PREFIX = "businessweb.valuation.report.v2:";
export function reportIdentity(report: ValuationReport) {
  const { market, code } = report.snapshot.security;
  return `${market}:${code}:${report.createdAt}`;
}

// 保留 v1 原文。新报告逐份写入，避免写入失败或损坏的旧条目影响其他版本。
export function loadReportArchive() {
  const entries = new Map<string, ValuationReport>();
  let characters = 0;
  let corrupt = 0;
  const standalone = new Set<string>();
  let unavailable = false;
  function accept(value: unknown, key?: string) {
    if (!isReport(value)) { corrupt++; return; }
    const id = reportIdentity(value);
    if (key && key !== REPORT_PREFIX + id) { corrupt++; return; }
    if (key && !entries.has(id)) standalone.add(id);
    if (!entries.has(id)) entries.set(id, value);
    else if (JSON.stringify(entries.get(id)) !== JSON.stringify(value)) corrupt++;
  }
  try {
    const raw = localStorage.getItem(KEY);
    if (raw !== null) {
      characters += raw.length;
      try {
        const legacy: unknown = JSON.parse(raw);
        if (Array.isArray(legacy)) legacy.forEach(item => accept(item));
        else corrupt++;
      } catch { corrupt++; }
    }
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(REPORT_PREFIX)) continue;
      const text = localStorage.getItem(key);
      if (text === null) continue;
      characters += text.length;
      try { accept(JSON.parse(text), key); } catch { corrupt++; }
    }
  } catch { unavailable = true; }
  const reports = [...entries.values()].sort((a,b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  return { reports, corrupt, unavailable, standalone, characters };
}

export function removeStandaloneReport(report: ValuationReport): string | null {
  try {
    const id = reportIdentity(report);
    const key = REPORT_PREFIX + id;
    if (localStorage.getItem("businessweb.valuation.review.v1:" + id) !== null)
      return "这份报告有复查笔记。请先备份并清空笔记。";
    const raw = localStorage.getItem(key);
    if (raw === null || JSON.stringify(JSON.parse(raw)) !== JSON.stringify(report))
      return "记录已变化，请刷新历史报告。";
    localStorage.removeItem(key);
    return null;
  } catch { return "本机记录无法删除，请检查存储权限。"; }
}

export function loadReports(): ValuationReport[] {
  return loadReportArchive().reports;
}

export function saveReport(report: ValuationReport): { ok: boolean; error?: string } {
  if (!isReport(report)) return { ok: false, error: "报告格式无效，无法保存" };
  try {
    const id = reportIdentity(report);
    const key = REPORT_PREFIX + id;
    const text = JSON.stringify(report);
    const current = localStorage.getItem(key);
    let legacy: unknown;
    try { legacy = JSON.parse(localStorage.getItem(KEY) ?? "[]"); }
    catch (error) { if (!(error instanceof SyntaxError)) throw error; }
    const old = Array.isArray(legacy) && legacy.find(r => isReport(r) && reportIdentity(r) === id);
    if ((current !== null && current !== text) || (old && JSON.stringify(old) !== text))
      return { ok: false, error: "同一时刻已有不同内容，未覆盖。请导出当前报告。" };
    if (!old && current === null) localStorage.setItem(key, text);
    return { ok: true };
  } catch (error) {
    const reason = (error as { name?: string } | null)?.name === "QuotaExceededError"
      ? "本机空间不足" : "本机存储不可用";
    return { ok: false, error: reason + "，未保存。请导出当前报告。" };
  }
}
export function importReport(text: string): ValuationReport {
  const value = JSON.parse(text);
  if (!isReport(value)) throw new Error("报告格式或版本不支持");
  return value;
}
export function exportReport(
  report: ValuationReport,
  format: "json" | "markdown",
): string {
  if (format === "json") return JSON.stringify(report, null, 2);
  return [
    `# ${report.snapshot.security.name} 估值报告`,
    `${report.snapshot.security.code} · ${report.snapshot.asOf} · ${report.snapshot.security.quoteCurrency}`,
    `CLI: ${report.backend} ${report.cliVersion}；模型: ${report.requestedModelId}；实际返回: ${report.resolvedModelId || "未提供"}`,
    `## 估值情景`,
    ...SCENARIOS.flatMap((k) => [
      `### ${k}`,
      report.assumptions.scenarios[k].rationale,
      ...METHODS.map(
        (m) =>
          `${m}: ${report.results[k][m].price ?? "不可计算"}；${report.results[k][m].reason}`,
      ),
      ...(["dcf", "multistage"] as const).flatMap((m) => {
        const r = report.results[k][m],
          d = report.assumptions.scenarios[k][m];
        if (r?.nonOperatingEffective == null) return [];
        const pct = (((d?.nonOperatingDiscount ?? 1) as number) * 100).toFixed(0);
        return [
          `${m}股权桥接：非经营资产账面 ${d?.nonOperating ?? "—"}，按 ${pct}% 计入，实际生效 ${r.nonOperatingEffective}`,
        ];
      }),
    ]),
    `## 分析`,
    ...report.assumptions.analysis.map(
      (a) =>
        `${a.dimension}: ${a.conclusion}\n依据：${a.evidence.join("；")}\n证伪：${a.falsification}`,
    ),
    `## 数据缺口`,
    ...report.snapshot.missing,
    `## 来源`,
    ...report.snapshot.sources.map((s) => `- ${s.title}: ${s.url}`),
    `## 完整假设`,
    `\`\`\`json`,
    JSON.stringify(report.assumptions, null, 2),
    `\`\`\``,
  ].join("\n\n");
}
