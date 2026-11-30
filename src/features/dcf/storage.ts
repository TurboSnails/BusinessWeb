import type {
  DcfRecord,
  DcfSheetInput,
  DcfSheetResult,
  DcfStatus,
  Market,
  MultipleBand,
  WaccResult,
} from "./types.ts";
import { securityId } from "../../../scripts/lib/security-id.mjs";

const KEY = "businessweb.dcf.v1";
const MAX_RECORDS = 20;

const finite = (n: unknown) => typeof n === "number" && Number.isFinite(n);
const nullable = (n: unknown) => n === null || finite(n);
const isStatus = (v: unknown): v is DcfStatus =>
  ["calculated", "notApplicable", "missingData", "invalidInput"].includes(
    v as string,
  );
type Rec = Record<string, unknown>;
/** 与 list.includes(x) 相同，只是接受 unknown */
const oneOf = (list: readonly string[], x: unknown) => list.includes(x as string);
const strings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string");

function normalizeCode(code: string): string {
  return code.trim().toUpperCase().replace(/\s+/g, "");
}
function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, "");
}

/**
 * 公司唯一键（docs/TODO-投资工具优化.md 6.2）：
 * - 代码能对上证券主数据主键时用 `dcf|<主键>`（`dcf|HK.00700`、`dcf|US.BRK-B`、`dcf|CN.SH.600519`），
 *   名称不再参与：港股 700 / 00700、美股 BRK.B / BRK-B、名称写法不同都算同一家；
 * - 否则沿用旧写法 `dcf|市场|代码|名称`（「其他」市场、代码不规范时），代码和名称都没填时落到「未命名」。
 * 旧键（2026-12-01 前全部是四段式）读出时由 migrateDcfRecords 改成新键，findDcfRecord / deleteDcfRecord 也认旧键。
 * 记录本身的 schemaVersion 保持 1：结构没变，旧标签页仍能读出新键的记录，不会在它保存时被过滤掉。
 */
export function makeDcfKey(
  input: Pick<DcfSheetInput, "market" | "code" | "company">,
): string {
  const code = normalizeCode(input.code ?? "");
  const name = normalizeName(input.company ?? "");
  if (!code && !name) return "未命名";
  const id = code && input.market !== "other" ? securityId({ market: input.market, code }) : null;
  if (id) return `dcf|${id}`;
  return ["dcf", input.market ?? "other", code, name].join("|");
}

/** 任意写法的键（新键原样；旧四段式 `dcf|市场|代码|名称` 按当前规则重算）→ 当前键 */
export function currentDcfKey(key: string): string {
  const parts = key.split("|");
  if (parts.length !== 4 || parts[0] !== "dcf") return key;
  const [, market, code, company] = parts;
  return makeDcfKey({ market: market as Market, code, company });
}

const savedTime = (r: DcfRecord): number => {
  const t = Date.parse(r.savedAt);
  return Number.isFinite(t) ? t : Number.NEGATIVE_INFINITY;
};

/**
 * 旧记录迁到新键：按 makeDcfKey(record.input) 重算键；同一键（同一证券）只留保存时间最新的一条，
 * 位置取最新那条原来的位置；键不同的记录（不同证券、对不上主键的旧写法）都保留。纯函数、幂等；
 * 没有需要迁移的内容时原样返回同一个数组。
 */
export function migrateDcfRecords(records: DcfRecord[]): DcfRecord[] {
  const keyed = records.map((r) => {
    const key = makeDcfKey(r.input);
    return key === r.key ? r : { ...r, key };
  });
  const best = new Map<string, number>();
  keyed.forEach((r, i) => {
    const at = best.get(r.key);
    if (at === undefined || savedTime(r) > savedTime(keyed[at])) best.set(r.key, i);
  });
  const out = keyed.filter((r, i) => best.get(r.key) === i);
  const changed = out.length !== records.length || out.some((r, i) => r !== records[i]);
  return changed ? out : records;
}

function validInput(value: unknown): boolean {
  const v = value as Rec;
  return (
    !!v &&
    typeof v.company === "string" &&
    typeof v.code === "string" &&
    oneOf(["cn", "hk", "us", "other"], v.market) &&
    oneOf(["CNY", "HKD", "USD"], v.currency) &&
    oneOf(["yuan", "wan", "yi"], v.moneyUnit) &&
    oneOf(["share", "wan", "yi"], v.shareUnit) &&
    Number.isFinite(v.baseYear) &&
    [
      "baseFcf",
      "growth",
      "perpetualGrowth",
      "discountRate",
      "cash",
      "debt",
      "shares",
      "currentPrice",
      "ebitda",
      "marketCap",
      "beta",
      "interestExpense",
      "pretaxIncome",
      "taxPaid",
      "riskFreeRate",
      "marketReturn",
    ].every((k) => nullable(v[k])) &&
    ["fadeYears", "minority"].every((k) => v[k] === undefined || nullable(v[k]))
  );
}
function validResult(value: unknown): boolean {
  const v = value as Rec;
  return (
    !!v &&
    isStatus(v.status) &&
    nullable(v.price) &&
    typeof v.reason === "string" &&
    Array.isArray(v.cashflows) &&
    v.cashflows.every(finite) &&
    nullable(v.mos) &&
    (v.verdict === null || v.verdict === "BUY" || v.verdict === "SELL") &&
    strings(v.warnings) &&
    ["enterpriseValue", "terminalValue", "terminalShare", "equityValue"].every(
      (k) => v[k] === undefined || finite(v[k]),
    )
  );
}
function validWacc(value: unknown): boolean {
  const v = value as Rec;
  return (
    !!v &&
    isStatus(v.status) &&
    nullable(v.wacc) &&
    typeof v.reason === "string" &&
    strings(v.notes) &&
    [
      "debtWeight",
      "equityWeight",
      "costOfDebt",
      "costOfEquity",
      "taxRate",
    ].every((k) => nullable(v[k]))
  );
}
const validBands = (v: unknown): boolean =>
  Array.isArray(v) &&
  v.every(
    (item: unknown) => {
      const b = item as Rec;
      return !!b && typeof b.label === "string" && finite(b.multiple) &&
        nullable(b.price) && isStatus(b.status) && typeof b.reason === "string";
    },
  );

export function isDcfRecord(value: unknown): value is DcfRecord {
  try {
    const v = value as DcfRecord;
    return (
      !!v &&
      v.schemaVersion === 1 &&
      typeof v.key === "string" &&
      typeof v.company === "string" &&
      typeof v.code === "string" &&
      typeof v.market === "string" &&
      typeof v.savedAt === "string" &&
      Number.isFinite(Date.parse(v.savedAt)) &&
      validInput(v.input) &&
      validResult(v.result) &&
      validWacc(v.wacc) &&
      validBands(v.multiples)
    );
  } catch {
    return false;
  }
}

/** 读出本机记录；有旧键或重复时迁移并写回（写回失败不影响本次读取，下次再迁） */
export function loadDcfRecords(): DcfRecord[] {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) || "[]");
    const valid: DcfRecord[] = Array.isArray(value) ? value.filter(isDcfRecord) : [];
    const migrated = migrateDcfRecords(valid);
    if (migrated !== valid) persist(migrated);
    return migrated;
  } catch {
    return [];
  }
}

function persist(records: DcfRecord[]): { ok: boolean; error?: string } {
  try {
    localStorage.setItem(KEY, JSON.stringify(records));
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: "分析未保存：浏览器存储不可用或已满，可先截图记录当前结果",
    };
  }
}

/**
 * 保存一次分析。同一证券按 makeDcfKey 只保留最新一条并置顶，
 * 再次分析即覆盖上一次的记录；无法识别主键时才按市场+代码+名称区分。
 */
export function saveDcfRecord(
  record: DcfRecord,
): { ok: boolean; error?: string } {
  if (!isDcfRecord(record))
    return { ok: false, error: "分析未保存：记录结构无效" };
  const saved = { ...record, key: makeDcfKey(record.input) };
  const next = [
    saved,
    ...loadDcfRecords().filter((r) => r.key !== saved.key),
  ].slice(0, MAX_RECORDS);
  return persist(next);
}

export function deleteDcfRecord(key: string): { ok: boolean; error?: string } {
  const target = currentDcfKey(key);
  return persist(loadDcfRecords().filter((r) => r.key !== target));
}

export function findDcfRecord(key: string): DcfRecord | null {
  const target = currentDcfKey(key);
  return loadDcfRecords().find((r) => r.key === target) ?? null;
}

export interface DcfDraft {
  input: DcfSheetInput;
  result: DcfSheetResult;
  wacc: WaccResult;
  multiples: MultipleBand[];
}

export function makeDcfRecord(
  input: DcfSheetInput,
  draft: Omit<DcfDraft, "input">,
  savedAt = new Date().toISOString(),
): DcfRecord {
  return {
    schemaVersion: 1,
    key: makeDcfKey(input),
    company: input.company.trim() || input.code.trim() || "未命名",
    code: input.code.trim(),
    market: input.market as Market,
    savedAt,
    input,
    result: draft.result,
    wacc: draft.wacc,
    multiples: draft.multiples,
    debtBasis: "interestBearing",
  };
}
