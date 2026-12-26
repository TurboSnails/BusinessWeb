import { hold } from "../utils/hold";
import { Page, PageDataFreshness, TableWrap } from '../components/ui'
import { useEffect, useState } from "react";
import { datasetErrorText, loadDataJson, loadDataset } from "../utils/dataJson";
import type { DatasetFreshness } from "../utils/datasetEnvelope";
import { PageTitle } from "../components/ui/PageTabs";
import PlainCard from "../components/PlainCard";
import PlainFold, { openFold } from "../components/PlainFold";
import { NewerReview } from "../features/research/ReviewNotes";
import { useReviewedGates, type ReviewedGate } from "../features/research/reviewedGates";
import {
  Building2,
  Calculator,
  Search,
  Percent,
  Save,
  TrendingUp,
} from "lucide-react";
import {
  CURRENCY_LABELS,
  MARKET_LABELS,
  MONEY_UNIT_LABELS,
  SHARE_UNIT_LABELS,
  calculateMultiples,
  calculateSensitivity,
  calculateSheetDcf,
  calculateWacc,
  deleteDcfRecord,
  formatMoney,
  formatPct,
  formatPrice,
  formatScaleHint,
  formatShares,
  formatSignedPct,
  makeDcfKey,
  makeDcfRecord,
  loadDcfRecords,
  parseDcfPrefill,
  parseNumber,
  saveDcfRecord,
  toBaseAmount,
  toBaseShares,
  deriveAutoFill,
  impliedGrowth,
  searchPrefill,
  CREDIBILITY_LABEL,
  assess,
  peerStats,
} from "../features/dcf";
import { useCandidates } from "../features/candidates/useCandidates";
import type { CandidateMarket } from "../features/candidates/validation";
import { findCandidate, hasCandidate } from "../features/candidates/store";
import { VerdictCard, type MarketContext } from "../features/dcf/VerdictCard";
import { AUTO_DCF_MAX_MULTIPLE, autoDcfExclusion } from "../features/dcf/participation";
import { FinancialCard } from "../features/dcf/FinancialCard";
import { MethodNotes } from "../features/dcf/MethodNotes";
import { valueFinancial } from "../features/dcf/financialModel";
import type {
  AutoField,
  AutoFill,
  Currency,
  DcfRecord,
  PrefillItem,
  PrefillLibrary,
  DcfSheetInput,
  Market,
  MoneyUnit,
  MultipleBand,
  ShareUnit,
} from "../features/dcf";
import "../features/dcf/dcf.css";
import { withBase } from "../data/notesLinks";

const NUMERIC_FIELDS = [
  "baseFcf",
  "fadeYears",
  "minority",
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
] as const;
type NumericField = (typeof NUMERIC_FIELDS)[number];

export function dcfPriceRelation(mos: number | null | undefined): string {
  if (mos == null || !Number.isFinite(mos)) return "暂不可比";
  if (mos > 0) return "现价低于模型合理价";
  if (mos < 0) return "现价高于模型合理价";
  return "现价等于模型合理价";
}

interface DcfForm {
  company: string;
  code: string;
  market: Market;
  currency: Currency;
  moneyUnit: MoneyUnit;
  shareUnit: ShareUnit;
  baseYear: string;
  values: Record<NumericField, string>;
}

function emptyForm(): DcfForm {
  const values = {} as Record<NumericField, string>;
  for (const key of NUMERIC_FIELDS) values[key] = "";
  return {
    company: "",
    code: "",
    market: "cn",
    currency: "CNY",
    moneyUnit: "yi",
    shareUnit: "yi",
    baseYear: String(new Date().getFullYear()),
    // 成长率、永续增长率、折现率给一组常用起点，其余留空
    values: { ...values, growth: "5", perpetualGrowth: "2", discountRate: "10" },
  };
}

function toInput(form: DcfForm): DcfSheetInput {
  const numbers = {} as Record<NumericField, number | null>;
  for (const key of NUMERIC_FIELDS) numbers[key] = parseNumber(form.values[key]);
  return {
    company: form.company,
    code: form.code,
    market: form.market,
    currency: form.currency,
    moneyUnit: form.moneyUnit,
    shareUnit: form.shareUnit,
    baseYear: Number(form.baseYear) || new Date().getFullYear(),
    ...numbers,
  };
}

function fromInput(input: DcfSheetInput): DcfForm {
  const values = {} as Record<NumericField, string>;
  for (const key of NUMERIC_FIELDS) {
    const v = input[key];
    values[key] = v == null ? "" : String(v);
  }
  return {
    company: input.company,
    code: input.code,
    market: input.market,
    currency: input.currency,
    moneyUnit: input.moneyUnit,
    shareUnit: input.shareUnit,
    baseYear: String(input.baseYear),
    values,
  };
}

interface AutoHint {
  source?: string;
  autoValue?: string;
  onReset?(): void;
}

function Field({
  label,
  hint,
  value,
  onChange,
  auto,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange(next: string): void;
  auto?: AutoHint;
}): JSX.Element {
  const modified = auto?.autoValue != null && value.trim() !== auto.autoValue;
  // 提示文字放在 label 外面：否则会和字段名连在一起变成可访问名称的一部分
  return (
    <div className={`dcf-field${auto?.autoValue != null ? (modified ? " is-modified" : " is-auto") : ""}`}>
      <label>
        {label}
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
      <small>{hint ?? ""}</small>
      {auto?.autoValue != null &&
        (modified ? (
          <small className="dcf-auto">
            已手动修改（自动值 {auto.autoValue}）
            <button type="button" className="dcf-link" onClick={auto.onReset}>
              恢复
            </button>
          </small>
        ) : (
          <small className="dcf-auto">自动 · {auto.source}</small>
        ))}
    </div>
  );
}

function Select<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ id: T; label: string }>;
  onChange(next: T): void;
}): JSX.Element {
  return (
    <div className="dcf-field">
      <label>
        {label}
        <select value={value} onChange={(e) => onChange(e.target.value as T)}>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <small />
    </div>
  );
}

const asOptions = <T extends string>(labels: Record<T, string>) =>
  (Object.keys(labels) as T[]).map((id) => ({ id, label: labels[id] }));

/** 从公司研究页带来的公司、市场、币种与当前价；其余假设仍由自己对照财报填写 */
function initialForm(): { form: DcfForm; fromResearch: string; priceDate?: string } {
  const form = emptyForm();
  const pre = typeof window === "undefined" ? null : parseDcfPrefill(window.location.search);
  if (!pre) return { form, fromResearch: "" };
  form.company = pre.company;
  form.code = pre.code;
  form.market = pre.market;
  form.currency = pre.currency;
  if (pre.currentPrice != null) form.values.currentPrice = String(pre.currentPrice);
  return { form, fromResearch: pre.company || pre.code, priceDate: pre.priceDate };
}

export default function Dcf(): JSX.Element {
  const [initial] = useState(initialForm);
  const [form, setForm] = useState<DcfForm>(initial.form);
  const [records, setRecords] = useState<DcfRecord[]>(() => loadDcfRecords());
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [library, setLibrary] = useState<PrefillLibrary | null | "error">(null);
  // 预填库的数据日与是否过期（统一外壳 + 交易日历）；读取失败时记下原因
  const [libraryState, setLibraryState] = useState<{ freshness: DatasetFreshness | null; error: string | null }>({ freshness: null, error: null });
  const [query, setQuery] = useState("");
  const [auto, setAuto] = useState<AutoFill | null>(null);
  const [item, setItem] = useState<PrefillItem | null>(null);
  // 完整参数默认收起：多数人只用上面的一键估算；库里没有这家、读不到库或打开存过的公司时才展开
  const [advanced, setAdvanced] = useState(false);
  const [cycle, setCycle] = useState<CycleReport | null>(null);
  const [candNotice, setCandNotice] = useState("");

  useEffect(() => {
    let active = true;
    loadDataJson<CycleReport | null>("market-cycle-report.json")
      .then((body) => { if (active && Array.isArray(body?.records)) setCycle(body); })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    loadDataset<PrefillLibrary>("dcf-prefill.json")
      .then(({ data: body, freshness }) => {
        if (!active) return;
        if (body?.schemaVersion !== 1 || !Array.isArray(body.items)) { setLibraryState({ freshness: null, error: "数据结构异常" }); throw new Error("bad"); }
        setLibraryState({ freshness, error: null });
        setLibrary(body);
        // 从公司研究页带代码进来时，库里有就直接估算
        const code = initial.form.code.trim();
        const hit = code ? body.items.find((i) => i.c === code && i.m === initial.form.market) : null;
        if (hit) applyItem(hit, body);
        else if (code) setAdvanced(true);
      })
      .catch((e: unknown) => {
        if (!active) return;
        setLibrary("error");
        setAdvanced(true);
        setLibraryState((prev) => prev.error ? prev : { freshness: null, error: datasetErrorText(e) });
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function applyItem(item: PrefillItem, lib: PrefillLibrary) {
    const fill = deriveAutoFill(item, lib.riskFree);
    setForm((f) => {
      const values = { ...emptyForm().values };
      for (const key of NUMERIC_FIELDS) values[key] = fill.values[key as AutoField] ?? "";
      return { ...f, ...fill.meta, moneyUnit: "yi", shareUnit: "yi", values };
    });
    setAuto(fill);
    setItem(item);
    setAdvanced(false);
    setCandNotice("");
    setQuery("");
    setError("");
    setNotice("");
  }
  /** 用户自己点选的：回到最上面的结论卡 */
  function pick(item: PrefillItem, lib: PrefillLibrary) {
    applyItem(item, lib);
    requestAnimationFrame(() => document.getElementById("dcf-summary")?.scrollIntoView?.({ block: "start" }));
  }
  const autoHint = (field: NumericField): AutoHint | undefined => {
    const autoValue = auto?.values[field as AutoField];
    if (autoValue == null) return undefined;
    return { source: auto?.sources[field as AutoField], autoValue, onReset: () => setNumber(field, autoValue) };
  };
  const matches = library && library !== "error" ? searchPrefill(library.items, query) : [];

  const input = toInput(form);
  const rawResult = calculateSheetDcf(input);
  const waccResult = calculateWacc(input);
  const bands = calculateMultiples(input);
  const implied = rawResult.status === "calculated" ? impliedGrowth(input) : null;
  const assessment = assess(input, item && item.c === input.code ? item : null, implied);
  const result = assessment?.outlier
    ? { ...rawResult, status: "notApplicable" as const, price: null, mos: null, verdict: null, reason: "合理价异常，需人工核对；不发布合理价、买入参考价或敏感性区间" }
    : rawResult;
  const sensitivity = assessment?.outlier ? null : calculateSensitivity(input);
  const current = item && item.c === input.code ? item : null;
  // 假设一项没动过的自动预填，和公司页用同一条「能不能用」规则；动过的保留原结论，偏高时只加提醒
  const pristine = !!auto && !!current && current.m === input.market && current.ccy === input.currency
    && form.moneyUnit === "yi" && form.shareUnit === "yi"
    && NUMERIC_FIELDS.every((k) => form.values[k] === (auto.values[k as AutoField] ?? ""));
  const fair = assessment && !assessment.outlier && input.currentPrice && input.currentPrice > 0 ? rawResult.price : null;
  const excluded = pristine && fair != null
    && !!autoDcfExclusion({ source: "auto", price: fair, current: input.currentPrice, credibility: assessment!.credibility });
  const warning = !pristine && fair != null && fair / input.currentPrice! > AUTO_DCF_MAX_MULTIPLE ? "比现价高出一倍以上，先核对假设。" : null;
  const market = marketContext(cycle, current);
  const peers = current && library && library !== "error" ? peerStats(library.items, current) : null;
  const finValuation = current?.fin && library && library !== "error" ? valueFinancial(current, library.riskFree) : null;
  const cand = useCandidates(true);
  const candMarket: CandidateMarket | null = current ? (current.m === "us" && !current.g.includes("研究公司") ? "ndx" : current.m) : null;
  const inPool = !!candMarket && hasCandidate(cand.items, candMarket, current!.c);
  const candidateNote = () => assessment
    ? `DCF ${new Date().toISOString().slice(0, 10)}：基准 ${formatPrice(assessment.scenarios[1].price, input.currency)}，买入参考 ${formatPrice(assessment.buyBelow, input.currency)}${excluded ? "（不参与判断）" : ""}（可信度${CREDIBILITY_LABEL[assessment.credibility]}，增速 ${input.growth}%、折现 ${input.discountRate}%）`
    : "";
  const key = makeDcfKey(input);
  const existing = records.find((r) => r.key === key) ?? null;

  // 公司库按最新财报重看过的，新结论放在电脑粗算前面（和机会雷达同一套取法）
  const reviewed = useReviewedGates();
  const review = current && current.m === input.market
    ? reviewed?.find((g) => g.code === current.c && (["us", "ndx", "adr"].includes(g.market) ? "us" : g.market) === current.m)
    : undefined;
  const roughFair = current?.fin ? finValuation?.fair ?? null : result.status === "calculated" ? result.price : null;
  const summary = current || result.status === "calculated" || assessment?.outlier
    ? roughSummary({ fair: roughFair, price: input.currentPrice, currency: input.currency, excluded, outlier: !!assessment?.outlier, review })
    : null;

  function setNumber(field: NumericField, value: string) {
    setForm((f) => ({ ...f, values: { ...f.values, [field]: value } }));
  }
  function setMeta<K extends keyof DcfForm>(field: K, value: DcfForm[K]) {
    setForm((f) => ({ ...f, [field]: value }));
  }

  function save() {
    setError("");
    setNotice("");
    const outcome = saveDcfRecord(
      makeDcfRecord(input, {
        result,
        wacc: waccResult,
        multiples: bands,
      }),
    );
    if (!outcome.ok) {
      setError(outcome.error ?? "保存失败");
      return;
    }
    setRecords(loadDcfRecords());
    setNotice(
      existing
        ? `已覆盖 ${existing.company} 上一次的分析记录`
        : `已保存 ${input.company.trim() || input.code.trim() || "未命名"} 的分析记录`,
    );
  }

  function load(record: DcfRecord) {
    setAdvanced(true);
    setForm(fromInput(record.input));
    setError("");
    setNotice(`已载入 ${record.company} 的分析记录，可修改后重新保存`);
    openFold("dcf-result");
  }

  function remove(record: DcfRecord) {
    if (!window.confirm(`确定删除 ${record.company} 的这条估值记录吗？`)) return;
    const outcome = deleteDcfRecord(record.key);
    if (!outcome.ok) {
      setError(outcome.error ?? "删除失败");
      return;
    }
    setRecords(loadDcfRecords());
    setNotice(`已删除 ${record.company} 的记录`);
  }

  const amountHint = (field: NumericField) =>
    formatScaleHint(toBaseAmount(parseNumber(form.values[field]), form.moneyUnit));
  const shareHint = () =>
    formatScaleHint(toBaseShares(parseNumber(form.values.shares), form.shareUnit));

  return (
    <Page className="dcf-page">
      <PageTitle>算算一家公司值多少钱</PageTitle>
      <div className="hold-height" style={hold(40, 40)}><PageDataFreshness datasets={[{ label: "预填库价格", freshness: libraryState.freshness, error: libraryState.error }]} /></div>
      <div className="page-toolbar">
        <span className="page-toolbar__note">
          输入公司名，按它以后能赚到的现金估一个合理价。算出来的数是粗算，只当参考；公司页上如果有「新结论」，以新结论为准。
        </span>
        <a
          className="dcf-button dcf-button--ghost"
          href={withBase("/downloads/dcf-wacc-model.xlsx")}
          download="現金流折現估值模型(含WACC).xlsx"
        >
          下载 Excel 模板
        </a>
      </div>

      <details className="dcf-how">
        <summary>用的是什么算法、记录存在哪</summary>
        <p>五年现金流折现 + 终值 + 股权桥接，口径与原表一致；记录只存在当前浏览器。</p>
      </details>

      {initial.fromResearch && !auto && form.code === initial.form.code && form.company === initial.form.company && form.market === initial.form.market && form.currency === initial.form.currency && (
        <p className="dcf-banner" role="status">
          已从公司研究页带入 {initial.fromResearch}。{initial.form.values.currentPrice && form.values.currentPrice === initial.form.values.currentPrice && <>研究价格 {form.values.currentPrice} {form.currency}（{initial.priceDate ?? '日期待核'}）。</>}请按最新财报核对自由现金流、股本、现金和负债。
        </p>
      )}

      {summary && <div id="dcf-summary"><PlainCard testId="dcf-summary" {...summary} /></div>}

      <section className="dcf-card dcf-quick">
        <div className="dcf-head">
          <span className="dcf-badge">
            <Search size={18} />
          </span>
          <div>
            <h2>一键估算</h2>
            <p>
              输入公司名或股票代码，会按公开财报自动填好数字，算出一个合理价。觉得哪个数不对可以改，结果马上重算。
              {library && library !== "error" && ` 当前覆盖沪深300、恒指、恒生科技、纳指100及研究公司共 ${library.items.length} 家。`}
            </p>
          </div>
        </div>
        <div className="dcf-search">
          <input
            type="search"
            aria-label="搜索股票名称或代码"
            placeholder={library === "error" ? "预填库暂不可用，可在下方手动填写" : "例如：茅台、600519、腾讯、00700、AAPL"}
            value={query}
            disabled={library === "error"}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && matches[0] && library && library !== "error") pick(matches[0], library);
            }}
          />
          {query.trim() && library && library !== "error" && (
            <ul className="dcf-search__list" aria-label="搜索结果">
              {matches.length === 0 && <li className="dcf-muted">库里没有这家公司。<button type="button" className="dcf-manual" onClick={() => { setAdvanced(true); setQuery(""); }}>自己填数估算</button></li>}
              {matches.map((item) => (
                <li key={`${item.m}:${item.c}`}>
                  <button type="button" onClick={() => pick(item, library)}>
                    <strong>{item.n}</strong>
                    <span>{item.c} · {MARKET_LABELS[item.m]} · {item.g.join("、")}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {auto && (
          <div className={`dcf-auto-summary is-${auto.status}`} role="status">
            <p>
              <strong>{auto.meta.company}</strong> · {auto.statusText}
            </p>
            {current && current.m === input.market && current.ccy === input.currency && form.values.currentPrice === auto.values.currentPrice && input.currentPrice != null && (
              <p>本次估算采用预填库{current.pxLive ? '盘中价' : '收盘价'} {formatPrice(input.currentPrice, input.currency)}（{current.pxDate ?? '日期待核'}）。</p>
            )}
            <PlainFold id="dcf-fill" title="这次是怎么自动填的" plain={auto.alternatives.length ? `用公开财报自动填的，有 ${auto.alternatives.length} 处可以换个算法。` : "用公开财报自动填的，不改也能看结果。"}>
            {auto.alternatives.map((alt) => (
              <p key={alt.field + alt.value} className="dcf-auto-alt">
                {alt.reason}
                <button
                  type="button"
                  className="dcf-button dcf-button--ghost"
                  onClick={() => setNumber(alt.field as NumericField, alt.value)}
                  disabled={form.values[alt.field as NumericField] === alt.value}
                >
                  改用{alt.label}
                </button>
              </p>
            ))}
            {auto.notes.length > 0 && (
              <ul className="dcf-notes">
                {auto.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            )}
            {auto.method.length > 0 && (
              <ul className="dcf-notes dcf-method-list" aria-label="本次估算口径">
                {auto.method.map((m) => (
                  <li key={m.label}><strong>{m.label}</strong>：{m.value}</li>
                ))}
              </ul>
            )}
            <p className="dcf-muted">
              这是按统一规则得到的起点，不是目标价：成长率与折现率对结果影响最大，可以在下方“关键假设”里拖动调整。
            </p>
            </PlainFold>
          </div>
        )}
      </section>

      {finValuation && current && (
        <PlainFold id="dcf-fin" title={`金融企业估值（PB-ROE）· ${current.n}`} plain="银行、保险、券商换一种算法：看它用自己的钱赚得多不多。">
          <div className="dcf-card">
            <p className="dcf-muted">银行、保险、券商的现金流含存贷款与保费等业务资金，不适用 DCF；按净资产回报率与股权成本定价，股息贴现作对照。仅为研究参考，不是买卖指令。</p>
            <FinancialCard v={finValuation} currency={current.ccy} price={current.px} />
          </div>
        </PlainFold>
      )}

      <MethodNotes riskFree={library && library !== "error" ? library.riskFree : null} />

      {assessment && (
        <PlainFold id="dcf-verdict" title={`估值结论${input.company ? ` · ${input.company}` : ""}`}
          plain={assessment.outlier ? "电脑算得太离谱，需要人工核对。" : `往坏里算每股 ${formatPrice(assessment.scenarios[0].price, input.currency)}，往好里算 ${formatPrice(assessment.scenarios[2].price, input.currency)}。`}>
        <div className="dcf-card">
          <p className="dcf-muted">三种情景给出价格区间；买入参考价已按可信度留出安全边际。仅为研究参考，不是买卖指令。</p>
          <VerdictCard
            a={assessment}
            excluded={excluded}
            warning={warning}
            currency={input.currency}
            price={input.currentPrice}
            impliedGrowth={implied}
            growth={input.growth}
            market={market}
            history={current?.fyh}
            peers={peers}
            onPeer={(code) => {
              const hit = library && library !== "error" ? library.items.find((i) => i.c === code && i.m === current?.m) : null;
              if (hit && library && library !== "error") { applyItem(hit, library); window.scrollTo({ top: 0, behavior: "smooth" }); }
            }}
            candidate={candMarket && current ? {
              inPool,
              onAdd: async () => {
                setCandNotice("");
                if (!inPool) {
                  const added = await cand.toggleWithResult(candMarket, current.c);
                  if (added.cloudError?.kind === "conflict") return;
                }
                const saved = await cand.setNote(candMarket, current.c, candidateNote());
                if (saved.localSaved && saved.cloudError?.kind !== "conflict") {
                  setCandNotice(`已${inPool ? "更新" : "加入"}候选池并保存到本机：${current.n}。可在“候选池”页查看`);
                }
              },
              onRemove: async () => {
                setCandNotice("");
                if (findCandidate(cand.items, { market: candMarket, code: current.c })?.decisions?.length) { setCandNotice(`${current.n} 有决策记录，请到“候选池”页移除`); return; }
                const removed = await cand.toggleWithResult(candMarket, current.c);
                if (removed.localSaved && removed.cloudError?.kind !== "conflict") setCandNotice(`已从候选池移出并保存到本机：${current.n}`);
              },
            } : null}
          />
          {cand.localError && <p className="dcf-error dcf-gap-sm" role="alert">{cand.localError} <button type="button" className="dcf-button dcf-button--ghost" onClick={() => { if (cand.retryLocal()) setCandNotice("候选修改已保存到本机，可在“候选池”页查看"); }}>重试本机保存</button></p>}
          {cand.message && <p className="dcf-error dcf-gap-sm" role="alert">{cand.message}</p>}
          {candNotice && <p className="dcf-muted dcf-gap-sm" role="status">{candNotice}</p>}
        </div>
        </PlainFold>
      )}

      {result.status === "calculated" && (
        <PlainFold id="dcf-keys" title="关键假设" plain={`现在按每年多赚 ${input.growth ?? 0}%、要求每年回报 ${input.discountRate ?? 0}% 算的。`}>
        <div className="dcf-card">
          <p className="dcf-muted">这几项对结果影响最大。拖动看看合理价怎么变：假设差一点，结果可能差很多。</p>
          <div className="dcf-sliders">
            {KEY_SLIDERS.map((k) => (
              <KeySlider key={k.field} spec={k} value={form.values[k.field]} autoValue={auto?.values[k.field as AutoField]} onChange={(v) => setNumber(k.field, v)} />
            ))}
          </div>
        </div>
        </PlainFold>
      )}

      <details className="dcf-advanced" open={advanced} onToggle={(e) => setAdvanced((e.target as HTMLDetailsElement).open)}>
        <summary>想自己改数字，再点开 · 完整参数（进阶）：财报数据、WACC（公司用钱的平均成本）、EBITDA 倍数（另一种对照算法）{auto ? " · 已自动填好，不改也能看结果" : ""}</summary>

      <section className="dcf-card">
        <div className="dcf-head">
          <span className="dcf-badge">
            <Building2 size={18} />
          </span>
          <div>
            <h2>公司与单位</h2>
            <p>金额与股本按所选单位填写，换算后参与计算；汇率不自动换算，请自行统一口径。</p>
          </div>
        </div>
        <div className="dcf-form">
          <Field
            label="公司名称"
            hint="用于识别同一家公司"
            value={form.company}
            onChange={(v) => setMeta("company", v)}
          />
          <Field
            label="股票代码"
            hint="A股/港股/美股代码"
            value={form.code}
            onChange={(v) => setMeta("code", v)}
          />
          <Select
            label="市场"
            value={form.market}
            options={asOptions(MARKET_LABELS)}
            onChange={(v) => setMeta("market", v)}
          />
          <Select
            label="币种"
            value={form.currency}
            options={asOptions(CURRENCY_LABELS)}
            onChange={(v) => setMeta("currency", v)}
          />
          <Select
            label="金额单位"
            value={form.moneyUnit}
            options={asOptions(MONEY_UNIT_LABELS)}
            onChange={(v) => setMeta("moneyUnit", v)}
          />
          <Select
            label="股本单位"
            value={form.shareUnit}
            options={asOptions(SHARE_UNIT_LABELS)}
            onChange={(v) => setMeta("shareUnit", v)}
          />
          <Field
            label="基年"
            hint="现金流表的起始年份"
            value={form.baseYear}
            onChange={(v) => setMeta("baseYear", v)}
          />
        </div>
      </section>

      <section className="dcf-card">
        <div className="dcf-head">
          <span className="dcf-badge">
            <Calculator size={18} />
          </span>
          <div>
            <h2>现金流折现假设</h2>
            <p>基年现金流不折现，往后推五年；第五年并入终值后一起折现。</p>
          </div>
        </div>
        <div className="dcf-form">
          <Field
            label="起始自由现金流"
            hint={amountHint("baseFcf")}
            value={form.values.baseFcf}
            onChange={(v) => setNumber("baseFcf", v)}
            auto={autoHint("baseFcf")}
          />
          <Field
            label="五年成长率 (%)"
            hint="每年复利增长"
            value={form.values.growth}
            onChange={(v) => setNumber("growth", v)}
            auto={autoHint("growth")}
          />
          <Field
            label="永续增长率 (%)"
            hint="通常取 2%~3%"
            value={form.values.perpetualGrowth}
            onChange={(v) => setNumber("perpetualGrowth", v)}
            auto={autoHint("perpetualGrowth")}
          />
          <Field
            label="过渡期年数"
            hint="0 = 原表两阶段；建议 5"
            value={form.values.fadeYears}
            onChange={(v) => setNumber("fadeYears", v)}
            auto={autoHint("fadeYears")}
          />
          <Field
            label="期望折现率 (%)"
            hint="可填入下方算出的 WACC"
            value={form.values.discountRate}
            onChange={(v) => setNumber("discountRate", v)}
            auto={autoHint("discountRate")}
          />
          <Field
            label="现金及其他投资"
            hint={amountHint("cash")}
            value={form.values.cash}
            onChange={(v) => setNumber("cash", v)}
            auto={autoHint("cash")}
          />
          <Field
            label="有息负债"
            hint={amountHint("debt")}
            value={form.values.debt}
            onChange={(v) => setNumber("debt", v)}
            auto={autoHint("debt")}
          />
          <Field
            label="少数股东权益"
            hint={amountHint("minority")}
            value={form.values.minority}
            onChange={(v) => setNumber("minority", v)}
            auto={autoHint("minority")}
          />
          <Field
            label="流通股数"
            hint={shareHint()}
            value={form.values.shares}
            onChange={(v) => setNumber("shares", v)}
            auto={autoHint("shares")}
          />
          <Field
            label="当前股价"
            hint="每股价格，不随金额单位换算"
            value={form.values.currentPrice}
            onChange={(v) => setNumber("currentPrice", v)}
            auto={autoHint("currentPrice")}
          />
        </div>
      </section>

      <section className="dcf-card">
        <div className="dcf-head">
          <span className="dcf-badge">
            <Percent size={18} />
          </span>
          <div>
            <h2>加权平均资本成本 WACC</h2>
            <p>负债按税后成本计入，股权按 CAPM 估算；有息负债沿用上一张卡的输入。</p>
          </div>
        </div>
        <div className="dcf-form">
          <Field
            label="市值"
            hint={amountHint("marketCap")}
            value={form.values.marketCap}
            onChange={(v) => setNumber("marketCap", v)}
            auto={autoHint("marketCap")}
          />
          <Field
            label="β 值"
            hint="未填按 1 估算"
            value={form.values.beta}
            onChange={(v) => setNumber("beta", v)}
            auto={autoHint("beta")}
          />
          <Field
            label="利息支出"
            hint={amountHint("interestExpense")}
            value={form.values.interestExpense}
            onChange={(v) => setNumber("interestExpense", v)}
            auto={autoHint("interestExpense")}
          />
          <Field
            label="税前收入"
            hint={amountHint("pretaxIncome")}
            value={form.values.pretaxIncome}
            onChange={(v) => setNumber("pretaxIncome", v)}
            auto={autoHint("pretaxIncome")}
          />
          <Field
            label="所得税"
            hint={amountHint("taxPaid")}
            value={form.values.taxPaid}
            onChange={(v) => setNumber("taxPaid", v)}
            auto={autoHint("taxPaid")}
          />
          <Field
            label="无风险利率 (%)"
            hint="国债收益率"
            value={form.values.riskFreeRate}
            onChange={(v) => setNumber("riskFreeRate", v)}
            auto={autoHint("riskFreeRate")}
          />
          <Field
            label="市场预期回报 (%)"
            hint="股指长期年化"
            value={form.values.marketReturn}
            onChange={(v) => setNumber("marketReturn", v)}
            auto={autoHint("marketReturn")}
          />
        </div>
        <div className="dcf-actions dcf-gap">
          {waccResult.status === "calculated" ? (
            <>
              <strong>
                WACC {formatPct(waccResult.wacc)} · 股权成本{" "}
                {formatPct((waccResult.costOfEquity ?? 0) * 100)} · 负债成本{" "}
                {formatPct((waccResult.costOfDebt ?? 0) * 100)} · 税率{" "}
                {formatPct((waccResult.taxRate ?? 0) * 100)}
              </strong>
              <button
                type="button"
                className="dcf-button dcf-button--ghost"
                onClick={() =>
                  setNumber("discountRate", (waccResult.wacc ?? 0).toFixed(2))
                }
              >
                用 WACC 作为折现率
              </button>
            </>
          ) : (
            <span className="dcf-muted">{waccResult.reason}</span>
          )}
        </div>
        {waccResult.notes.length > 0 && (
          <ul className="dcf-notes">
            {waccResult.notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
      </section>

      <section className="dcf-card">
        <div className="dcf-head">
          <span className="dcf-badge">
            <TrendingUp size={18} />
          </span>
          <div>
            <h2>EBITDA 倍数（对照参考）</h2>
            <p>隐含每股价格 =（EBITDA × 倍数 + 现金 − 有息负债 − 少数股东权益）÷ 总股本；倍数得到的是企业价值，须先扣净负债。金融股与亏损公司不适用。</p>
          </div>
        </div>
        <div className="dcf-form">
          <Field
            label="EBITDA"
            hint={amountHint("ebitda")}
            value={form.values.ebitda}
            onChange={(v) => setNumber("ebitda", v)}
            auto={autoHint("ebitda")}
          />
        </div>
        <div className="dcf-metrics dcf-gap">
          {bands.map((band) => (
            <BandCard key={band.label} band={band} currency={input.currency} />
          ))}
        </div>
      </section>

      </details>

      {/* 还没选公司、也没展开参数时，结果全是空格，先不显示 */}
      <div hidden={!advanced && !form.company.trim() && !form.code.trim() && result.status !== "calculated"}>
      <PlainFold id="dcf-result" title="估值结果（明细）" plain={result.status === "calculated" ? `每股值 ${formatPrice(result.price, input.currency)}。点开看分年的钱，也能保存。` : "现在还算不出来，点开看缺什么。"}>
      <div className="dcf-card">
        <p className="dcf-muted">{result.reason}</p>
        <div className="dcf-metrics">
          <div className="dcf-metric">
            <small>企业价值 EV</small>
            <strong>{formatMoney(result.enterpriseValue ?? null, input.currency)}</strong>
          </div>
          <div className="dcf-metric">
            <small>股权价值</small>
            <strong>{formatMoney(result.equityValue ?? null, input.currency)}</strong>
          </div>
          <div className="dcf-metric">
            <small>股票合理价</small>
            <strong>{formatPrice(result.price, input.currency)}</strong>
          </div>
          <div className="dcf-metric">
            <small>安全边际</small>
            <strong
              className={
                result.mos == null ? "" : result.mos > 0 ? "dcf-up" : "dcf-down"
              }
            >
              {result.mos == null ? "—" : formatSignedPct(result.mos * 100)}
            </strong>
            <span className="dcf-verdict">{dcfPriceRelation(result.mos)}</span>
          </div>
        </div>
        <div className="dcf-metrics dcf-gap">
          <div className="dcf-metric">
            <small>终值（未折现）</small>
            <strong>{formatMoney(result.terminalValue ?? null, input.currency)}</strong>
          </div>
          <div className="dcf-metric">
            <small>终值占 EV</small>
            <strong>{formatPct((result.terminalShare ?? 0) * 100, 1)}</strong>
          </div>
          <div className="dcf-metric">
            <small>流通股数</small>
            <strong>{formatShares(toBaseShares(input.shares, input.shareUnit))}</strong>
          </div>
          <div className="dcf-metric">
            <small>当前股价</small>
            <strong>{formatPrice(input.currentPrice, input.currency)}</strong>
          </div>
        </div>

        {result.cashflows.length > 0 && (
          <TableWrap label="逐年自由现金流">
          <table className="dcf-table">
            <thead>
              <tr>
                <th>年份</th>
                {result.cashflows.map((_, i) => (
                  <th key={i}>{input.baseYear + i + 1}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>自由现金流</td>
                {result.cashflows.map((flow, i) => (
                  <td key={i}>{formatMoney(flow, input.currency)}</td>
                ))}
              </tr>
            </tbody>
          </table>
          </TableWrap>
        )}

        {result.warnings.length > 0 && (
          <ul className="dcf-notes">
            {result.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}

        <div className="dcf-actions dcf-gap">
          <button type="button" className="dcf-button" onClick={save}>
            <Save size={15} />{" "}
            {existing ? `保存并覆盖 ${existing.company} 的记录` : "保存本次分析"}
          </button>
          {existing && (
            <span className="dcf-muted">
              上次保存于 {new Date(existing.savedAt).toLocaleString("zh-CN")}
            </span>
          )}
        </div>
        {notice && (
          <p className="dcf-muted dcf-gap-sm" role="status">
            {notice}
          </p>
        )}
        {error && (
          <p className="dcf-error dcf-gap-sm" role="alert">
            {error}
          </p>
        )}
      </div>
      </PlainFold>
      </div>

      {sensitivity && (
        <PlainFold id="dcf-sens" title="敏感性矩阵：折现率 × 永续增长率" plain={`假设改一改，每股值在 ${formatPrice(sensitivity.minPrice, input.currency)} 到 ${formatPrice(sensitivity.maxPrice, input.currency)} 之间。`}>
        <div className="dcf-card">
          <p className="dcf-muted">估值是一个区间，不是一个点。其余假设不变，只看这两项变动时的合理价；带框为当前假设。</p>
          <div className="dcf-sens">
            <table className="dcf-table" aria-label="DCF 敏感性矩阵">
              <thead>
                <tr>
                  <th className="dcf-sens__corner">折现率 \ 永续增长</th>
                  {sensitivity.perpetualGrowths.map((g) => (
                    <th key={g}>{formatPct(g)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sensitivity.cells.map((row, ri) => (
                  <tr key={sensitivity.discountRates[ri]}>
                    <td>{formatPct(sensitivity.discountRates[ri])}</td>
                    {row.map((cell, ci) => (
                      <td
                        key={cell.perpetualGrowth}
                        className={ri === 2 && ci === 2 ? "dcf-sens__center" : undefined}
                        style={sensitivityStyle(cell.mos)}
                        title={
                          cell.mos == null
                            ? undefined
                            : `安全边际 ${formatSignedPct(cell.mos * 100)}`
                        }
                      >
                        {cell.price == null ? "—" : formatPrice(cell.price, input.currency)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="dcf-sens__legend" aria-hidden="true">
            <span><i className="dcf-sens__swatch is-high" />高于现价（越红越高）</span>
            <span><i className="dcf-sens__swatch is-low" />低于现价（越绿越低）</span>
          </div>
          <p className="dcf-muted dcf-gap-sm">
            合理价区间 {formatPrice(sensitivity.minPrice, input.currency)} ~{" "}
            {formatPrice(sensitivity.maxPrice, input.currency)}
            {sensitivity.positiveShare != null &&
              `；25 种组合中 ${Math.round(sensitivity.positiveShare * 25)} 种高于现价`}
            。"—"表示折现率不高于永续增长率，终值无意义。
          </p>
        </div>
        </PlainFold>
      )}

      <PlainFold id="dcf-saved" title="已保存的公司" plain={records.length ? `存了 ${records.length} 条，点开可以载入或删除。` : "还没有存过，不用管。"}>
      <div className="dcf-card">
        <p className="dcf-muted">最多保留 20 条；同一家公司再次保存会覆盖上一次的记录。</p>
        {records.length === 0 ? (
          <p className="dcf-empty">还没有保存过估值记录。</p>
        ) : (
          records.map((record) => (
            <div className="dcf-record" key={record.key}>
              <div className="dcf-record__main">
                <strong>
                  {record.company}
                  {record.code ? ` · ${record.code}` : ""}
                </strong>
                <small>
                  {MARKET_LABELS[record.market]} ·{" "}
                  {new Date(record.savedAt).toLocaleString("zh-CN")} · 合理价{" "}
                  {formatPrice(record.result.price, record.input.currency)} ·
                  安全边际 {formatSignedPct((record.result.mos ?? 0) * 100)}
                  {record.debtBasis !== "interestBearing" && " · 旧口径（按总负债扣减，合理价可能偏低）"}
                </small>
              </div>
              <div className="dcf-actions">
                <button
                  type="button"
                  className="dcf-button dcf-button--ghost"
                  onClick={() => load(record)}
                >
                  载入
                </button>
                <button
                  type="button"
                  className="dcf-button dcf-button--danger"
                  onClick={() => remove(record)}
                >
                  删除
                </button>
              </div>
            </div>
          ))
        )}
      </div>
      </PlainFold>
    </Page>
  );
}

/** 最上面那张卡：只换说法。有公司库的新结论时放在电脑粗算前面 */
function roughSummary({ fair, price, currency, excluded, outlier, review }: {
  fair: number | null; price: number | null; currency: Currency; excluded: boolean; outlier: boolean; review?: ReviewedGate;
}): Omit<Parameters<typeof PlainCard>[0], "testId"> {
  const ok = !outlier && fair != null && fair > 0 && price != null && price > 0;
  const cheap = ok && price < fair;
  const percent = ok ? Math.round(Math.abs(cheap ? 1 - price / fair : price / fair - 1) * 100) : 0;
  const versus = !ok ? "" : price === fair ? "和粗算差不多" : `${cheap ? "便宜" : "贵"} ${percent}%`;
  const rough = outlier ? "这家公司电脑算不准，需要人工核对"
    : ok ? `电脑粗算每股值 ${formatPrice(fair, currency)}，现在 ${formatPrice(price, currency)}，${versus}`
      : "电脑还算不出这家公司值多少钱";
  const rows = [
    { id: "fair", label: "电脑粗算每股值", word: ok ? formatPrice(fair, currency) : "算不出", tone: "missing" as const },
    { id: "price", label: "现在每股", word: price != null && price > 0 ? formatPrice(price, currency) : "没有", tone: "missing" as const },
    ...(ok ? [{ id: "versus", label: "现价比粗算值", word: versus, tone: "mid" as const }] : []),
  ];
  if (review) return {
    title: "这家公司有新结论，先看新结论",
    action: <><NewerReview review={review} after="" />。以这条为准，电脑粗算只当参考。</>,
    rows,
  };
  return {
    title: rough,
    action: excluded ? "不用做事。这个估值多半算偏了，别当买点。" : ok ? "不用做事。这只是粗算，别只凭它买卖。" : "不用做事。缺的数字可以在下面自己填。",
    rows,
  };
}

/** 安全边际越高越红、越低越绿（红涨绿跌），深浅随幅度，50% 封顶 */
function sensitivityStyle(mos: number | null): React.CSSProperties | undefined {
  if (mos == null) return undefined;
  const alpha = Math.min(Math.abs(mos) / 0.5, 1) * 0.35;
  const rgb = mos >= 0 ? "196, 80, 63" : "63, 154, 98";
  return { background: `rgba(${rgb}, ${alpha.toFixed(3)})` };
}

function BandCard({
  band,
  currency,
}: {
  band: MultipleBand;
  currency: Currency;
}): JSX.Element {
  return (
    <div className="dcf-metric">
      <small>
        {band.label} · {band.multiple}× EBITDA
      </small>
      <strong>{formatPrice(band.price, currency)}</strong>
      {band.status !== "calculated" && <small className="dcf-muted">{band.reason}</small>}
    </div>
  );
}

interface CycleReport {
  records: { weekEnding: string; markets: Record<"csi300" | "hsi" | "hstech", { legacyState: string; shadow: { trendState: string; valuationZone: string } }> }[];
}
/** 个股所在市场的牛熊周期状态：A股看沪深300，港股科技看恒生科技，其余港股看恒指；美股暂无 */
function marketContext(report: CycleReport | null, item: PrefillItem | null): MarketContext | null {
  const latest = report?.records?.[0];
  if (!latest || !item || item.m === "us") return null;
  const id = item.m === "cn" ? "csi300" : item.g.includes("恒生科技") ? "hstech" : "hsi";
  const m = latest.markets[id];
  if (!m) return null;
  const label = { csi300: "A股（沪深300）", hsi: "港股（恒生指数）", hstech: "港股（恒生科技）" }[id];
  return { label, state: m.legacyState, trend: m.shadow.trendState, zone: m.shadow.valuationZone, weekEnding: latest.weekEnding };
}

interface SliderSpec { field: NumericField; label: string; min: number; max: number; step: number; unit: string; explain: string }
const KEY_SLIDERS: SliderSpec[] = [
  { field: "growth", label: "五年成长率", min: -10, max: 30, step: 0.5, unit: "%", explain: "未来 5 年自由现金流每年增长多少。参考历史增速和行业前景；成熟公司通常 3%～8%。" },
  { field: "discountRate", label: "折现率", min: 5, max: 16, step: 0.1, unit: "%", explain: "你要求的年回报率。越高，未来的钱折算到今天越不值钱，合理价越低；风险越大的公司应越高。" },
  { field: "perpetualGrowth", label: "永续增长率", min: 0, max: 4, step: 0.1, unit: "%", explain: "十年以后的长期增速，通常 2%～3%，不应高于经济的长期名义增速。" },
  { field: "fadeYears", label: "过渡期", min: 0, max: 10, step: 1, unit: " 年", explain: "高增长结束后，用几年逐步降到长期增速。0 年表示一步到位，最保守。" },
];
function KeySlider({ spec, value, autoValue, onChange }: { spec: SliderSpec; value: string; autoValue?: string; onChange(v: string): void }): JSX.Element {
  const n = parseNumber(value);
  const current = n == null ? spec.min : Math.min(spec.max, Math.max(spec.min, n));
  return (
    <div className="dcf-slider">
      <div className="dcf-slider__top">
        <span>{spec.label}</span>
        <strong>{n == null ? "—" : `${n}${spec.unit}`}</strong>
      </div>
      <input type="range" aria-label={spec.label} min={spec.min} max={spec.max} step={spec.step} value={current} onChange={(e) => onChange(e.target.value)} />
      <small>
        {spec.explain}
        {autoValue != null && value.trim() !== autoValue && (
          <button type="button" className="dcf-link" onClick={() => onChange(autoValue)}>恢复自动值 {autoValue}{spec.unit}</button>
        )}
      </small>
    </div>
  );
}
