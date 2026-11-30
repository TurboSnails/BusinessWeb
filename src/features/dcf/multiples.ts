import type {
  DcfSheetInput,
  DcfStatus,
  MultipleBand,
} from "./types.ts";
import { toBaseAmount, toBaseShares } from "./units.ts";

/** 原表 E8/F8/G8 的三档 EBITDA 倍数：Low 5×、Mid 8.5×、High 12× */
export const EBITDA_BANDS: Array<{ label: string; multiple: number }> = [
  { label: "Low", multiple: 5 },
  { label: "Mid", multiple: 8.5 },
  { label: "High", multiple: 12 },
];

/**
 * EBITDA 倍数法：EV/EBITDA 倍数得到的是企业价值，不是股权价值。
 * 隐含每股价格 =（EBITDA × 倍数 + 现金及投资 − 有息负债 − 少数股东权益）÷ 总股本，
 * 与 DCF 引擎用同一座股权桥；现金、负债缺失时按 0 计入并在说明里写明。
 * 金融股与亏损公司没有可用的 EBITDA，整块标为不适用，不参与买卖结论。
 */
export function calculateMultiples(
  input: Pick<DcfSheetInput, "ebitda" | "shares" | "moneyUnit" | "shareUnit" | "cash" | "debt" | "minority">,
  bands = EBITDA_BANDS,
): MultipleBand[] {
  const shares = toBaseShares(input.shares, input.shareUnit);
  const ebitda = toBaseAmount(input.ebitda, input.moneyUnit);
  const cash = toBaseAmount(input.cash ?? null, input.moneyUnit);
  const debt = toBaseAmount(input.debt ?? null, input.moneyUnit);
  const minority = toBaseAmount(input.minority ?? null, input.moneyUnit);
  const netAdjust = (cash ?? 0) - (debt ?? 0) - (minority ?? 0);
  const gaps = [cash == null && "现金", debt == null && "有息负债"].filter(Boolean);
  const gapNote = gaps.length ? `；${gaps.join("、")}未填按 0` : "";

  const reasonOf = (status: DcfStatus, reason: string) =>
    bands.map(({ label, multiple }) => ({
      label,
      multiple,
      price: null,
      status,
      reason,
    }));

  if (shares == null || shares <= 0)
    return reasonOf("invalidInput", "流通股数必须为正");
  if (ebitda == null)
    return reasonOf("missingData", "未填写 EBITDA");
  if (ebitda <= 0)
    return reasonOf(
      "notApplicable",
      "EBITDA 为负或为零（金融股、亏损公司），倍数估值不适用",
    );

  return bands.map(({ label, multiple }) => {
    const equity = ebitda * multiple + netAdjust;
    const price = equity / shares;
    if (!Number.isFinite(price))
      return { label, multiple, price: null, status: "invalidInput", reason: "计算溢出，请检查金额与股本单位" };
    if (equity <= 0)
      return { label, multiple, price: null, status: "notApplicable", reason: `${multiple}× EBITDA 的企业价值不足以覆盖净负债，股权价值为负` };
    return { label, multiple, price, status: "calculated", reason: `${multiple}× EBITDA，已扣净负债与少数股东权益${gapNote}` };
  });
}
