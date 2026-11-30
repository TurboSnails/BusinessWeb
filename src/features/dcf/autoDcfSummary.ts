// 自动 DCF 预算摘要（public/data/dcf-auto.json）的格式与解析：纯函数、无依赖，
// 站内（autoDcf.ts → 公司列表、候选池）与服务端每日提醒邮件共用同一份解析规则。
// 状态与可信度的取值和 autofill.ts / assessment.ts 一致（autoDcf.ts 里有编译期检查）。
export type AutoSummaryStatus = "ok" | "financial" | "negativeFcf" | "incomplete" | "outlier";
export type AutoSummaryCredibility = "high" | "medium" | "low";
/** 金融企业不用 DCF 时的替代模型（4.6）：目前只有 PB-ROE */
export type AutoModelMethod = "pbRoe";
export const AUTO_MODEL_LABEL: Record<AutoModelMethod, string> = { pbRoe: "PB-ROE" };

export interface AutoDcf {
  status: AutoSummaryStatus;
  /** 基准 DCF 合理价；不适用、数据不全或 outlier 时为 null（金融企业的 PB-ROE 价值不放这里，见 model） */
  fair: number | null;
  buyBelow: number | null;
  credibility: AutoSummaryCredibility | null;
  /** 预填库里的最新股价 */
  current: number;
  currency: string;
  /** 现价的行情日期（YYYY-MM-DD）；旧版摘要没有这一列 */
  priceDate?: string | null;
  /** 现价是收盘前的盘中报价（不是收盘价） */
  priceLive?: boolean;
  /**
   * 金融企业（status = financial）的替代估值：方法标签明确写出，不混进 DCF 的 fair / buyBelow，
   * 避免候选池提醒、机会雷达把 PB-ROE 当成 DCF 买点。
   */
  model?: { method: AutoModelMethod; fair: number; buyBelow: number | null; credibility: AutoSummaryCredibility | null };
}

export const autoDcfKey = (venue: "cn" | "hk" | "us", code: string): string => `${venue}:${code.toUpperCase()}`;

export const AUTO_STATUS: readonly AutoSummaryStatus[] = ["ok", "financial", "negativeFcf", "incomplete", "outlier"];
const CRED: Record<string, AutoSummaryCredibility> = { h: "high", m: "medium", l: "low" };
const MODELS: Record<string, AutoModelMethod> = { pbroe: "pbRoe" };
/**
 * [状态, 合理价, 买入参考价, 可信度, 现价, 币种, 现价日期, 是否盘中价, 替代模型, 模型合理价, 模型买入参考价, 模型可信度]
 * 第 7 列起为后加，解析时可缺。
 */
export type SummaryRow = [number, number | null, number | null, string | null, number, string, (string | null)?, (1 | 0)?, (string | null)?, (number | null)?, (number | null)?, (string | null)?];

/** 解析云端预先算好的摘要（scripts/dcf-prefill.mjs → public/data/dcf-auto.json） */
export function parseAutoSummary(body: unknown): Map<string, AutoDcf> | null {
  const items = (body as { schemaVersion?: number; items?: Record<string, SummaryRow> })?.items;
  if ((body as { schemaVersion?: number })?.schemaVersion !== 1 || !items || typeof items !== "object") return null;
  const out = new Map<string, AutoDcf>();
  for (const [key, [s, fair, buyBelow, cred, current, currency, priceDate, live, method, mFair, mBuy, mCred]] of Object.entries(items))
    if (AUTO_STATUS[s] && Number.isFinite(current)) {
      const m = method ? MODELS[method] : undefined;
      out.set(key, {
        status: AUTO_STATUS[s], fair, buyBelow, credibility: cred ? CRED[cred] ?? null : null, current, currency,
        priceDate: typeof priceDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(priceDate) ? priceDate : null, ...(live === 1 ? { priceLive: true } : {}),
        ...(m && typeof mFair === "number" && Number.isFinite(mFair) ? { model: { method: m, fair: mFair, buyBelow: typeof mBuy === "number" ? mBuy : null, credibility: mCred ? CRED[mCred] ?? null : null } } : {}),
      });
    }
  return out;
}
