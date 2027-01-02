import type { FinancialSnapshot, ValidationResult } from "./types.ts";
export function validateSnapshot(
  value: unknown,
): ValidationResult<FinancialSnapshot> {
  const v = value as FinancialSnapshot;
  if (
    !v ||
    v.schemaVersion !== 1 ||
    !v.security ||
    !["cn", "hk", "us"].includes(v.security.market) ||
    typeof v.security.code !== "string" ||
    typeof v.security.name !== "string" ||
    typeof v.security.exchange !== "string" ||
    typeof v.security.quoteCurrency !== "string" ||
    !v.security.quoteCurrency ||
    typeof v.asOf !== "string" ||
    !v.asOf ||
    !v.facts ||
    !Array.isArray(v.sources) ||
    !Array.isArray(v.peers) ||
    !Array.isArray(v.missing) ||
    !v.missing.every((x) => typeof x === "string") ||
    !v.sources.every(
      (s) =>
        s &&
        typeof s.id === "string" &&
        typeof s.title === "string" &&
        typeof s.url === "string",
    )
  )
    return { ok: false, errors: ["财务快照结构无效"] };
  const ids = new Set(v.sources.map((s) => s.id));
  const errors = Object.entries(v.facts).flatMap(([key, f]) =>
    !f || typeof f !== "object" ||
    (f.value !== null && !Number.isFinite(f.value)) ||
    !ids.has(f.sourceId) ||
    (f.currency != null && typeof f.currency !== "string") ||
    ("note" in f && f.note != null && typeof f.note !== "string") ||
    typeof f.unit !== "string" ||
    !f.unit ||
    typeof f.basis !== "string" ||
    !f.basis ||
    typeof f.periodEnd !== "string" ||
    !f.periodEnd ||
    typeof f.retrievedAt !== "string" ||
    !f.retrievedAt
      ? [`${key}: 指标或来源无效`]
      : [],
  );
  return errors.length ? { ok: false, errors } : { ok: true, value: v };
}
