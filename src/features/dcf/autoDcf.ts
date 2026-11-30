// 预填库里每家公司按默认假设算出的 DCF 摘要，供公司列表、候选池显示与筛选。
// 与 DCF 页“一键估算”用同一套规则（deriveAutoFill + assess），列表里看到的数和点进去的一致。
import { deriveAutoFill, type AutoFill, type AutoStatus, type PrefillItem, type PrefillLibrary } from "./autofill.ts";
import { assess, type Credibility } from "./assessment.ts";
import { calculateSheetDcf } from "./engine.ts";
import { valueFinancial } from "./financialModel.ts";
import type { DcfSheetInput } from "./types.ts";
// 只引类型：本文件也被 scripts/dcf-prefill.mjs 在 Node 里直接加载（工作流不装依赖），不能静态引入依赖 zod 的外壳模块
import type { DatasetMeta } from "../../utils/datasetEnvelope.ts";
import { AUTO_STATUS, autoDcfKey, parseAutoSummary, type AutoDcf, type AutoSummaryCredibility, type AutoSummaryStatus, type SummaryRow } from "./autoDcfSummary.ts";
export { autoDcfKey, parseAutoSummary, type AutoDcf };

// 摘要模块不依赖估值引擎（服务端也要用），这里在编译期保证两边的取值一致
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
export type AutoSummaryInSync = [Same<AutoStatus, AutoSummaryStatus>, Same<Credibility, AutoSummaryCredibility>] extends [true, true] ? true : never;
export const autoSummaryInSync: AutoSummaryInSync = true;

/** 表单字符串（亿）→ 引擎输入 */
export function inputFromFill(item: PrefillItem, fill: AutoFill): DcfSheetInput {
  const n = (k: keyof typeof fill.values) => (fill.values[k] == null || fill.values[k] === "" ? null : Number(fill.values[k]));
  return {
    company: item.n, code: item.c, market: item.m, currency: item.ccy, moneyUnit: "yi", shareUnit: "yi", baseYear: Number(fill.meta.baseYear),
    baseFcf: n("baseFcf"), growth: n("growth"), perpetualGrowth: n("perpetualGrowth"), discountRate: n("discountRate"), cash: n("cash"), debt: n("debt"),
    shares: n("shares"), currentPrice: n("currentPrice"), ebitda: n("ebitda"), marketCap: n("marketCap"), beta: n("beta"), interestExpense: n("interestExpense"),
    pretaxIncome: n("pretaxIncome"), taxPaid: n("taxPaid"), riskFreeRate: n("riskFreeRate"), marketReturn: n("marketReturn"), fadeYears: n("fadeYears"), minority: n("minority"),
  };
}
const AMOUNT_FIELDS = ["baseFcf", "cash", "debt", "minority", "ebitda", "marketCap", "interestExpense", "pretaxIncome", "taxPaid"] as const;
/** A+H：把 A 股的引擎输入整体折成港元（金额 × 汇率，比率不变），H 股合理价恰好 = A 股合理价 × 汇率 */
export function scaleInput(input: DcfSheetInput, rate: number, over: Partial<DcfSheetInput>): DcfSheetInput {
  const out: DcfSheetInput = { ...input, ...over };
  for (const k of AMOUNT_FIELDS) { const v = input[k]; out[k] = v == null ? null : v * rate; }
  return out;
}

export function buildAutoDcf(lib: PrefillLibrary): Map<string, AutoDcf> {
  const out = new Map<string, AutoDcf>();
  const inputs = new Map<string, { input: DcfSheetInput; status: AutoFill["status"] }>();
  const meta = (item: PrefillItem) => ({ current: item.px, currency: item.ccy, priceDate: item.pxDate || null, ...(item.pxLive ? { priceLive: true } : {}) });
  const evaluate = (item: PrefillItem, input: DcfSheetInput, status: AutoFill["status"]): AutoDcf => {
    if (status === "financial") {
      const v = valueFinancial(item, lib.riskFree);
      return { status, fair: null, buyBelow: null, credibility: null, ...meta(item), ...(v.fair != null ? { model: { method: v.method, fair: v.fair, buyBelow: v.buyBelow, credibility: v.credibility } } : {}) };
    }
    const ok = status === "ok" && calculateSheetDcf(input).status === "calculated";
    const a = ok ? assess(input, item, null) : null;
    if (a?.outlier) return { status: "outlier", fair: null, buyBelow: null, credibility: a.credibility, ...meta(item) };
    const fair = a?.scenarios[1].price ?? null;
    // 股权价值为负（12 家，2026-11-30）多为负债口径或现金流低谷，不是合理价：标数据不全，不发布负数
    if (fair != null && fair <= 0) return { status: "incomplete", fair: null, buyBelow: null, credibility: null, ...meta(item) };
    return { status: ok ? "ok" : status === "ok" ? "incomplete" : status, fair, buyBelow: a?.buyBelow ?? null, credibility: a?.credibility ?? null, ...meta(item) };
  };
  const later: PrefillItem[] = [];
  for (const item of lib.items) {
    if (item.ah) { later.push(item); continue; }
    const fill = deriveAutoFill(item, lib.riskFree);
    const input = inputFromFill(item, fill);
    inputs.set(`${item.m}:${item.c}`, { input, status: fill.status });
    out.set(autoDcfKey(item.m, item.c), evaluate(item, input, fill.status));
  }
  // A+H 的 H 股：同一套 A 股输入折港元，只换现价（贵贱、可信度按 H 股现价判断）
  for (const item of later) {
    const a = inputs.get(`cn:${item.ah!.code}`), rate = item.fx?.rate;
    if (a && rate) {
      out.set(autoDcfKey(item.m, item.c), evaluate(item, scaleInput(a.input, rate, { company: item.n, code: item.c, market: "hk", currency: item.ccy, currentPrice: item.px }), a.status));
    } else {
      const fill = deriveAutoFill(item, lib.riskFree);
      out.set(autoDcfKey(item.m, item.c), evaluate(item, inputFromFill(item, fill), fill.status));
    }
  }
  return out;
}

/**
 * 编码为紧凑摘要：{ "cn:600519": [状态, 合理价, 买入参考价, 可信度, 现价, 币种, 现价日期, 是否盘中价, 替代模型, 模型合理价, 模型买入参考价, 模型可信度] }；
 * 第 7 列起为后加，解析时可缺；没有替代模型的行只写前 8 列。
 */
export function encodeAutoSummary(map: Map<string, AutoDcf>, generatedAt: string): { schemaVersion: 1; generatedAt: string; items: Record<string, SummaryRow> } {
  const r = (v: number | null) => (v == null ? null : Number(v.toPrecision(6)));
  const items: Record<string, SummaryRow> = {};
  for (const [key, a] of map) {
    const row: SummaryRow = [AUTO_STATUS.indexOf(a.status), r(a.fair), r(a.buyBelow), a.credibility ? a.credibility[0] : null, a.current, a.currency, a.priceDate ?? null, a.priceLive ? 1 : 0];
    if (a.model) row.push(a.model.method.toLowerCase(), r(a.model.fair), r(a.model.buyBelow), a.model.credibility ? a.model.credibility[0] : null);
    items[key] = row;
  }
  return { schemaVersion: 1, generatedAt, items };
}

let pending: Promise<Map<string, AutoDcf>> | null = null;
let summaryMeta: DatasetMeta | null = null;
/** 最近一次读到的 dcf-auto.json 外壳（数据日、允许滞后）；退回预填库现算或未读到时为 null */
export const autoDcfDatasetMeta = (): DatasetMeta | null => summaryMeta;
/** 全站共用一次加载：优先用约 30KB 的预算摘要，缺失时退回下载整个预填库现算；都失败返回空表，不影响页面其他内容 */
export function loadAutoDcf(fetchImpl: typeof fetch = fetch): Promise<Map<string, AutoDcf>> {
  if (!pending) {
    const base = (import.meta as { env?: Record<string, string | undefined> }).env?.BASE_URL ?? "/";
    const get = (name: string) => fetchImpl(`${base}data/${name}`, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))));
    pending = get("dcf-auto.json")
      .then((body) => {
        const parsed = parseAutoSummary(body);
        if (!parsed) return Promise.reject(new Error("bad summary"));
        // 外壳模块按需加载（只在浏览器读数据时用到）
        return import("../../utils/datasetEnvelope.ts").then(
          ({ unwrapDataset }) => { try { summaryMeta = unwrapDataset(body).meta; } catch { summaryMeta = null; } return parsed; },
          () => { summaryMeta = null; return parsed; },
        );
      })
      .catch(() => get("dcf-prefill.json").then((lib: PrefillLibrary) => (lib?.schemaVersion === 1 && Array.isArray(lib.items) ? buildAutoDcf(lib) : new Map())))
      .catch(() => { pending = null; return new Map<string, AutoDcf>(); });
  }
  return pending;
}
/** 仅测试用 */
export function resetAutoDcf(): void { pending = null; summaryMeta = null; }
