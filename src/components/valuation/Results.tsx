import { useWide } from '../../hooks/useWide';
import { comparableQuote, methodRange, presentValue, snapshotPrice } from '../../features/valuation/compareValues';
import { ReviewNote } from "./ReportReview";
import { useState } from "react";
import { comprehensiveValuationLink } from '../../features/comprehensive-valuation/links';
import { saveLast } from '../../features/valuation/session';
import { Link } from 'react-router-dom';
import {
  METHODS,
  SCENARIOS,
  METHOD_LABELS,
  calculateReport,
  calculateSensitivity,
  exportReport,
  saveReport,
} from "../../features/valuation";
import type {
  ValuationReport,
  ScenarioKey,
  ScenarioAssumptions,
} from "../../features/valuation";
const scenarioNames = { bear: "悲观", base: "基准", bull: "乐观" };
const fmt = (v: number | null | undefined) =>
  v == null ? "—" : v.toLocaleString("zh-CN", { maximumFractionDigits: 2 });
export default function Results({
  report,
  originalCreatedAt = report.createdAt,
  onChange,
  onReset,
  onSaved,
}: {
  report: ValuationReport;
  /** 切换历史报告时重读笔记，调整同一份报告的假设时保留未保存的文字。 */
  originalCreatedAt?: string;
  onSaved?: () => void;
  onReset?: () => void;
  onChange: (report: ValuationReport) => void;
}) {
  const [scenario, setScenario] = useState<ScenarioKey>("base"),
    [notice, setNotice] = useState("");
  const wide = useWide();
  const { market, code } = report.snapshot.security;
  const conflicts = Object.keys(report.snapshot.facts).filter(key => report.snapshot.facts[key].status === 'conflict');
  const calculated = METHODS.filter(m => report.assumptions.methodSuitability[m].applicable && report.results.base[m].status === "calculated" && report.results.base[m].price != null);
  const range = methodRange(report);
  const quote = comparableQuote(report);
  const current = report.assumptions.scenarios[scenario],
    price = snapshotPrice(report),
    financial = report.snapshot.financial === true;
  function edit(key: keyof ScenarioAssumptions, value: string) {
    const assumptions = structuredClone(report.assumptions);
    const entry = assumptions.scenarios[scenario];
    const n = value === "" ? null : Number(value);
    if (n !== null && !Number.isFinite(n)) return;
    (entry as unknown as Record<string, unknown>)[key] = n;
    onChange(calculateReport(report.snapshot, assumptions, report));
  }
  function download(format: "json" | "markdown") {
    const blob = new Blob([exportReport(report, format)], {
        type: format === "json" ? "application/json" : "text/markdown",
      }),
      url = URL.createObjectURL(blob),
      a = document.createElement("a");
    a.href = url;
    a.download = `${report.snapshot.security.code}-valuation.${format === "json" ? "json" : "md"}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <div className="valuation-results">
      <section className="valuation-card">
        <div className="valuation-section-head">
          <div>
            <span className="valuation-eyebrow">VALUATION RESULTS</span>
            <h2>
              {report.snapshot.security.name}{" "}
              <small>{report.snapshot.security.code}</small>
            </h2>
            <p>
              {report.snapshot.asOf} · {report.snapshot.security.quoteCurrency}{" "}
              · 快照报价 {fmt(price)}{price !== null && "（" + report.snapshot.facts.price.periodEnd + "）"} · {report.backend} / {report.resolvedModelId || (report.requestedModelId === "default" ? "CLI 默认模型" : report.requestedModelId)}
              {onReset ? " · 用户调整" : ""}
            </p>
          </div>
          <div className="valuation-actions">
            <Link to={comprehensiveValuationLink(market, code)} onClick={event => {
              if (!saveLast(report)) {
                event.preventDefault();
                setNotice("浏览器暂时无法暂存报告。请先导出 JSON，再到综合估值页导入。");
              }
            }}>到综合估值比较 PE / PEG / PB</Link>
            <button
              onClick={() => {
                const r = saveReport(report);
                if (r.ok) onSaved?.();
                setNotice(
                  r.ok ? "报告已保存到本机浏览器" : r.error || "保存失败",
                );
              }}
            >
              保存报告
            </button>
            {onReset && <button onClick={onReset}>恢复原始假设</button>}
            <button onClick={() => download("json")}>导出 JSON</button>
            <button onClick={() => download("markdown")}>导出 Markdown</button>
          </div>
        </div>
        {notice && <p role="status">{notice}</p>}
        <p className="valuation-coverage">
          <strong>基准情景 · {calculated.length}/{METHODS.length} 种方法可计算</strong>
          {calculated.length ? calculated.map(m => METHOD_LABELS[m]).join("、") : "请查看下方各方法的限制，核对数据和假设。"}
        </p>
        {quote === null && <p className="valuation-muted">{price === null
          ? "缺少可核对的同币种报价或日期，已跳过报价比较。"
          : "报价早于估值基准日超过 7 天，已跳过报价比较。"}</p>}
        {range && <p className="valuation-muted">
          基准情景下，正现值从 {METHOD_LABELS[range.low.method]} 的 {fmt(range.low.price)} 到 {METHOD_LABELS[range.high.method]} 的 {fmt(range.high.price)} {report.snapshot.security.quoteCurrency}。
          多种方法可能共用假设，请核对下方输入。
        </p>}
        <nav className="valuation-actions" aria-label="复核本次估值">
          <a href="#valuation-evidence">核对数据来源{report.snapshot.missing.length ? `（缺 ${report.snapshot.missing.length} 项）` : ""}</a>
          <a href="#valuation-challenge">查看证伪条件</a>
          <a href="#valuation-assumptions">调整假设</a>
        </nav>
        <div className="valuation-table-wrap">
          <table className="valuation-scenarios">
            <thead>
              <tr>
                <th>估值方法</th>
                {SCENARIOS.map((k) => (
                  <th key={k}>
                    {scenarioNames[k]} · {report.assumptions.scenarios[k].year}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {METHODS.map((m) => {
                const base = report.results.base[m];
                const shared =
                  base.price == null &&
                  SCENARIOS.every((k) => {
                    const result = report.results[k][m];
                    return result.price == null && result.status === base.status && result.reason === base.reason;
                  });
                const reason =
                  financial && (m === "dcf" || m === "multistage")
                    ? "金融企业不适用，改用 PB-ROE，股息贴现作对照"
                    : report.assumptions.methodSuitability[m].reason;
                return (
                  <tr key={m}>
                    <th scope="row">
                      {financial && m === "pb" ? "PB-ROE（金融企业）" : METHOD_LABELS[m]}
                      <label>
                        <input
                          type="checkbox"
                          aria-label={(financial && m === "pb" ? "PB-ROE（金融企业）" : METHOD_LABELS[m]) + "适用"}
                          disabled={financial && (m === "dcf" || m === "multistage")}
                          checked={
                            financial && (m === "dcf" || m === "multistage")
                              ? false
                              : report.assumptions.methodSuitability[m].applicable
                          }
                          onChange={(e) => {
                            const assumptions = structuredClone(report.assumptions);
                            assumptions.methodSuitability[m] = {
                              applicable: e.target.checked,
                              reason:
                                "用户调整适用性；原判断：" +
                                report.assumptions.methodSuitability[m].reason.replace(/^用户调整适用性；原判断：/, ""),
                            };
                            onChange(calculateReport(report.snapshot, assumptions, report));
                          }}
                        />
                        参与计算
                      </label>
                      {reason && (!shared || reason !== base.reason) && (
                        <details>
                          <summary>适用性依据</summary>
                          <small>{reason}</small>
                        </details>
                      )}
                    </th>
                    {shared ? (
                      <td colSpan={3}>
                        <b>
                          {base.status === "notApplicable"
                            ? "不适用"
                            : base.status === "missingData"
                              ? "数据不足"
                              : "不可计算"}
                        </b>
                        <small>{base.reason}</small>
                      </td>
                    ) : (
                      SCENARIOS.map((k) => {
                        const r = report.results[k][m];
                        const present = presentValue(report, m, k);
                        return (
                          <td key={k}>
                            <span className="valuation-scenario-name">
                              {scenarioNames[k]} · {report.assumptions.scenarios[k].year}
                            </span>
                            {r.price !== null && m !== "dcf" && m !== "multistage" &&
                              report.assumptions.scenarios[k].year > Number(report.snapshot.asOf.slice(0, 4)) &&
                              <span>预测年价格（未折现）</span>}
                            <strong>{r.price === null ? "不可计算" : fmt(r.price)}</strong>
                            {present !== null && present !== r.price && (
                              <span>折现至基准日 {fmt(present)}</span>
                            )}
                            {present !== null && quote !== null && (
                              <span>现值相对快照报价 {((present / quote - 1) * 100).toFixed(1)}%</span>
                            )}
                            <small>{r.reason}</small>
                            {r.terminalShare != null && <small>终值占比 {(r.terminalShare * 100).toFixed(1)}%</small>}
                          </td>
                        );
                      })
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {financial && (
          <p className="valuation-warning">
            金融企业估值：不适用 DCF / 多阶段 DCF。PB 行按 PB-ROE 口径解释，合理市净率 =（ROE − 永续增长）÷（股权成本 − 永续增长）；股息贴现只作对照，需结合资产质量、拨备与资本充足率。
          </p>
        )}
        <p className="valuation-muted">
          乘数法显示指定年度预测价格；DCF
          显示估值基准日价值。各方法分别判断，不自动平均。
        </p>
      </section>
      <section className="valuation-card">
        <div className="valuation-section-head">
          <h2 id="valuation-assumptions">假设与敏感性</h2>
          <select
            aria-label="编辑情景"
            value={scenario}
            onChange={(e) => setScenario(e.target.value as ScenarioKey)}
          >
            {SCENARIOS.map((k) => (
              <option key={k} value={k}>
                {scenarioNames[k]}
              </option>
            ))}
          </select>
        </div>
        <p>{current.rationale}</p>
        <div className="valuation-param-grid">
          {(
            [
              ["eps", "预测 EPS"],
              ["revenue", "预测营收"],
              ["bvps", "预测每股净资产"],
              ["shares", "预测股本"],
              ["growth", "盈利增长率（小数）"],
              ["pe", "目标 P/E"],
              ["peg", "目标 PEG"],
              ["ps", "目标 P/S"],
              ["pb", "目标 P/B"],
              ["requiredReturn", "要求回报率（小数）"],
            ] as const
          ).map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                type="number"
                step="any"
                value={current[key] ?? ""}
                onChange={(e) => edit(key, e.target.value)}
              />
            </label>
          ))}
        </div>
        {(["dcf", "multistage"] as const).map((method) => {
          const d = current[method];
          if (!d) return null;
          return (
            <details key={method}>
              <summary>{METHOD_LABELS[method]} · 折现率与永续增长率</summary>
              <div className="valuation-param-grid">
                {(
                  [
                    "discountRate",
                    "terminalGrowth",
                    "cash",
                    "debt",
                    "shares",
                    "preferred",
                    "minority",
                    "nonOperating",
                    "nonOperatingDiscount",
                  ] as const
                ).map((key) => (
                  <label key={key}>
                    {
                      {
                        discountRate: "折现率（小数）",
                        terminalGrowth: "永续增长率（小数）",
                        cash: "现金",
                        debt: "有息债务",
                        shares: "稀释股本",
                        preferred: "优先股",
                        minority: "少数权益",
                        nonOperating: "非经营资产",
                        nonOperatingDiscount: "非经营资产计入系数（0–1，缺省1）",
                      }[key]
                    }
                    <input
                      type="number"
                      step="any"
                      value={d[key] ?? ""}
                      onChange={(e) => {
                        const assumptions = structuredClone(report.assumptions),
                          target = assumptions.scenarios[scenario][method]!;
                        const value =
                          e.target.value === "" ? null : Number(e.target.value);
                        (target as unknown as Record<string, unknown>)[key] =
                          value;
                        onChange(
                          calculateReport(report.snapshot, assumptions, report),
                        );
                      }}
                    />
                  </label>
                ))}
              </div>
              {d.kind === "fcff" &&
                d.nonOperatingDiscount != null &&
                d.nonOperatingDiscount !== 1 && (
                  <p className="valuation-muted">
                    非经营资产按 {(d.nonOperatingDiscount * 100).toFixed(0)}%
                    计入：账面 {fmt(d.nonOperating)} → 实际生效{" "}
                    {fmt(
                      d.nonOperating != null
                        ? d.nonOperating * d.nonOperatingDiscount
                        : null,
                    )}
                  </p>
                )}
              <p>{d.financingNote}</p>
              <div className="valuation-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>折现率</th>
                      <th>永续增长率</th>
                      <th>每股价值</th>
                    </tr>
                  </thead>
                  <tbody>
                    {calculateSensitivity(d).map((cell, i) => (
                      <tr key={i}>
                        <td>{(cell.discountRate * 100).toFixed(1)}%</td>
                        <td>{(cell.terminalGrowth * 100).toFixed(1)}%</td>
                        <td>{fmt(cell.price)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <details>
                <summary>逐年现金流及建模路径</summary>
                <pre>{JSON.stringify(d, null, 2)}</pre>
              </details>
            </details>
          );
        })}
      </section>
      <section className="valuation-card">
        <h2 id="valuation-challenge">多维度分析</h2>
        <div className="valuation-analysis-grid">
          {report.assumptions.analysis.map((a, i) => (
            <article key={i}>
              <h3>{a.dimension}</h3>
              <p>{a.conclusion}</p>
              {a.evidence.length > 0 && <details className="valuation-evidence" open={wide}>
                <summary>查看证据 · {a.evidence.length} 条</summary>
                <ul>{a.evidence.map((entry, j) => <li key={j}>{entry}</li>)}</ul>
              </details>}
              <div className="valuation-actions">
                {a.sourceIds.length ? [...new Set(a.sourceIds)].map(id => {
                  const index = report.snapshot.sources.findIndex(s => s.id === id);
                  return index < 0 ? <span key={id}>未找到来源 {id}</span> :
                    <a key={id} href={`#valuation-source-${index}`}>来源 · {id}</a>;
                }) : <span>未关联来源</span>}
              </div>
              <p className="valuation-muted">证伪条件：{a.falsification}</p>
            </article>
          ))}
        </div>
        <ReviewNote onSaved={onSaved} key={JSON.stringify([market, code, originalCreatedAt])} report={report} />
      </section>
      <section className="valuation-card">
        <h2 id="valuation-evidence">数据、口径与来源</h2>
        {report.snapshot.missing.length > 0 && (
          <div className="valuation-warning">
            数据缺口：{report.snapshot.missing.join("；")}
          </div>
        )}
        {conflicts.length > 0 && <p className="valuation-warning">来源冲突，需复核：{conflicts.join('、')}</p>}
        <details className="valuation-evidence" open={wide}>
          <summary>财务明细 · {Object.keys(report.snapshot.facts).length} 个字段</summary>
          <div className="valuation-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>字段</th>
                  <th>值 / 单位</th>
                  <th>币种</th>
                  <th>期间 / 口径</th>
                  <th>来源</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(report.snapshot.facts).map(([key, f]) => (
                  <tr key={key}>
                    <td>{key}</td>
                    <td>
                      {fmt(f.value)} / {f.unit}
                    </td>
                    <td>{f.currency || "—"}</td>
                    <td>
                      {f.periodEnd} / {f.basis}
                      {(f as { note?: string }).note && (
                        <div className="valuation-muted">
                          {(f as { note?: string }).note}
                        </div>
                      )}
                    </td>
                    <td>{f.sourceId}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
        <ul>
          {report.snapshot.sources.map((s, i) => (
            <li key={s.id} id={`valuation-source-${i}`} tabIndex={-1}>
              {/^https?:\/\//i.test(s.url) ? (
                <a href={s.url} target="_blank" rel="noopener noreferrer">
                  {s.id} · {s.title}
                </a>
              ) : (
                <span>
                  {s.id} · {s.title}
                </span>
              )}
            </li>
          ))}
        </ul>
        <p className="valuation-muted">
          实际模型：{report.resolvedModelId || "CLI未返回具体版本"} · CLI版本：
          {report.cliVersion}。未来参数属于研究假设。
        </p>
      </section>
    </div>
  );
}
