import { hold } from "../utils/hold";
import BridgeSetup from "../components/valuation/BridgeSetup";
import NoCliHint, { noCliDetected } from "../components/valuation/NoCliHint";
import { bridgeOutdated } from "../services/localBridge";
import { backendLabel, loginHintForError } from "../components/valuation/backends";
import type { BridgeState } from "../services/localBridge";
import { Page } from '../components/ui'
import PlainCard from '../components/PlainCard'
import PlainFold from '../components/PlainFold'
import { laterPeriod, presentValue } from "../features/valuation/compareValues";
import { useCallback, useMemo, useEffect, useRef, useState } from "react";
import { PageTitle } from "../components/ui/PageTabs";
import { Link, useSearchParams } from "react-router-dom";
import { dcfLinkFromValuationQuery } from "../features/dcf/prefill";
import {
  BarChart3,
  Search,
  RefreshCw,
  Play,
  Square,
  Server,
} from "lucide-react";
import {
  connectValuation,
  fetchBackends,
  searchCompanies,
  parseSecurityQuery,
  startValuation,
  subscribeValuation,
  cancelValuation,
  getValuation,
  hostedPage,
} from "../services/valuationApi";
import {
  loadReportArchive,
  reportIdentity,
  removeStandaloneReport,
  METHODS,
  METHOD_LABELS,
  importReport,
  validateSnapshot,
} from "../features/valuation";
import type {
  Backend,
  BackendInfo,
  SecurityIdentity,
  ValuationReport,
  FinancialSnapshot,
} from "../features/valuation";
import { ReportDifferences } from "../components/valuation/ReportReview";
import Results from "../components/valuation/Results";
import {
  STEPS,
  clearLast,
  clearRunning,
  elapsedText,
  loadLast,
  loadRunning,
  saveLast,
  saveRunning,
  stepOf,
} from "../features/valuation/session";
import "../components/valuation/valuation.css";
import { preference, remember, useModelOptions } from "../components/valuation/useModelOptions";

export default function Valuation() {
  const [params] = useSearchParams();
  const code = params.get("code")?.trim() || "";
  const market = code ? params.get("market")?.trim().toLowerCase() || "" : "";
  return <ValuationWorkspace key={JSON.stringify([market, code])} market={market} code={code} />;
}

function ValuationWorkspace({ market, code }: { market: string; code: string }) {
  const [restored] = useState(() => {
    const matches = (security?: SecurityIdentity) => !code ||
      (security?.code?.toUpperCase() === code.toUpperCase() && (!market || security.market === market));
    const job = loadRunning();
    const running = job && matches(job.security) ? job : null;
    const previous = loadLast();
    return {
      running,
      otherJob: job && !running ? job : null,
      last: previous && matches(previous.snapshot.security) &&
        (!running || (running.security?.code === previous.snapshot.security.code &&
          running.security.market === previous.snapshot.security.market)) ? previous : null,
    };
  });
  const [query, setQuery] = useState(
      code ? (market ? market + ":" + code : code)
        : restored.running?.security?.code || restored.last?.snapshot.security.code || "",
    ),
    [connected, setConnected] = useState(false),
    // 第一次探测本地服务有没有结果；没出结果前不下「没装」的结论
    [probed, setProbed] = useState(false),
    [bridge, setBridge] = useState<BridgeState | null>(null),
    [backends, setBackends] = useState<BackendInfo[]>([]),
    [backend, setBackend] = useState<Backend>("codex"),
    // 登录提示要对应实际失败任务启动时的 CLI，而不是之后下拉框里选中的
    [startedBackend, setStartedBackend] = useState<Backend>(restored.running?.backend ?? "codex"),
    [bridgeVersion, setBridgeVersion] = useState<string | null>(null),
    [scanning, setScanning] = useState(false),
    [startedModel, setStartedModel] = useState(restored.running?.model ?? ""),
    [candidates, setCandidates] = useState<SecurityIdentity[]>([]),
    [security, setSecurity] = useState<SecurityIdentity | null>(
      restored.running?.security || restored.last?.snapshot.security || null,
    ),
    [error, setError] = useState(""),
    [resume, setResume] = useState(restored.running),
    [interrupted, setInterrupted] = useState(false),
    [busy, setBusy] = useState(!!restored.running),
    [status, setStatus] = useState(restored.running ? "正在恢复任务进度…" : ""),
    [stage, setStage] = useState<string>(""),
    [startedAt, setStartedAt] = useState<number | null>(
      restored.running?.startedAt ?? null,
    ),
    [now, setNow] = useState(() => Date.now()),
    [activity, setActivity] = useState<{ chars: number; preview: string } | null>(null),
    [runLog, setRunLog] = useState<{ at: string; text: string }[]>([]),
    [job, setJob] = useState<string | null>(restored.running?.id ?? null),
    [report, setReport] = useState<ValuationReport | null>(restored.last),
    [original, setOriginal] = useState<ValuationReport | null>(restored.last),
    [snapshot, setSnapshot] = useState<FinancialSnapshot | null>(
      restored.last?.snapshot ?? null,
    ),
    [archive, setArchive] = useState(loadReportArchive),
    [archiveQuery, setArchiveQuery] = useState(""),
    [limit, setLimit] = useState(10),
    [archiveMessage, setArchiveMessage] = useState(""),
    [searching, setSearching] = useState(false),
    [importing, setImporting] = useState(false),
    [draft, setDraft] = useState(""),
    [previousRun, setPreviousRun] = useState<ValuationReport | null>(null),
    [selected, setCompare] = useState<ValuationReport | null>(null);
  const mounted = useRef(false),
    stop = useRef<(() => void) | null>(null),
    connection = useRef(0);
  const installed = backends.some(b => b.id === backend && b.installed);
  const options = useModelOptions(backend, connected && installed && !scanning);
  const { model, models, manual, modelId } = options;
  const saved = archive.reports;
  const refreshArchive = () => setArchive(loadReportArchive());
  const filtered = useMemo(() => saved.filter(r =>
    [r.snapshot.security.name, r.snapshot.security.code, r.backend, r.requestedModelId, r.resolvedModelId, r.createdAt, new Date(r.createdAt).toLocaleString("zh-CN")]
      .join(" ").toLowerCase().includes(archiveQuery.trim().toLowerCase())), [archiveQuery, saved]);
  const history = previousRun ? [previousRun, ...saved.filter(r => reportIdentity(r) !== reportIdentity(previousRun))] : saved;
  const comparable = report ? history.filter(r => r.createdAt !== report.createdAt &&
    r.snapshot.security.code === report.snapshot.security.code &&
    r.snapshot.security.market === report.snapshot.security.market) : [];
  const newer = report ? laterPeriod(report, comparable) : null;
  const compare = comparable.find(r => r.createdAt === selected?.createdAt);
  const canStart = connected && installed && !!modelId && !!security && !restored.otherJob && !busy && !searching && !importing;

  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [busy]);
  const showReport = useCallback((value: ValuationReport) => {
    setCandidates([]);
    setCompare(null);
    setError("");
    setStatus("");
    setReport(value);
    setOriginal(value);
    setSnapshot(value.snapshot);
    setSecurity(value.snapshot.security);
    setQuery(value.snapshot.security.code);
    saveLast(value);
  }, []);
  const finishWith = useCallback((value: ValuationReport) => {
    const previous = loadLast();
    showReport(value);
    if (previous && previous.createdAt !== value.createdAt &&
        previous.snapshot.security.market === value.snapshot.security.market &&
        previous.snapshot.security.code === value.snapshot.security.code) {
      setPreviousRun(previous);
      setCompare(previous);
    }
    setBusy(false);
    setStage("completed");
    setStatus("估值完成");
    clearRunning();
  }, [showReport]);
  // auto：页面打开时的自动连接，线上页面只在该浏览器连上过时才探测本机
  const connect = useCallback(async (launch = true, auto = false) => {
    const id = ++connection.current;
    setError("");
    setScanning(true);
    if (hostedPage && launch) setBridge({ kind: "starting" });
    try {
      const health = await connectValuation({ launch, auto });
      if (id !== connection.current) return;
      setBridgeVersion(health.bridgeVersion ?? null);
      setConnected(true);
      setProbed(true);
      setBridge(null);
      const list = await fetchBackends();
      if (id !== connection.current) return;
      setBackends(list);
      const preferred = loadRunning()?.backend || preference();
      setBackend(
        list.find((b) => b.id === preferred)?.id ||
          list.find((b) => b.id === "codex" && b.installed)?.id ||
          list.find((b) => b.installed)?.id ||
          "codex",
      );
    } catch (e) {
      if (id !== connection.current) return;
      setConnected(false);
      setBackends([]);
      const state = (e as { bridgeState?: BridgeState }).bridgeState;
      setBridge(state ?? null);
      if (!state) setError("无法连接本地估值服务");
      if (restored.running && loadRunning()?.id === restored.running.id) {
        // 服务连上后再接着恢复任务（见下方 connected 的 effect）
        setBusy(false);
        setStatus("本地估值服务未连接，连接后会接着显示之前的任务进度");
      }
    } finally {
      if (id === connection.current) {
        setProbed(true);
        setScanning(false);
      }
    }
  }, [restored.running]);
  useEffect(() => {
    let active = true;
    mounted.current = true;
    queueMicrotask(() => { if (active) void connect(false, true); });
    return () => {
      active = false;
      mounted.current = false;
      stop.current?.();
    };
  }, [connect]);

  async function find(term = query) {
    if (!term.trim() || busy || searching || importing || !connected) return;
    setQuery(term);
    setSearching(true);
    setStatus("");
    setCandidates([]);
    setError("");
    setSecurity(null);
    setSnapshot(null);
    setReport(null);
    setOriginal(null);
    clearLast();
    try {
      const list = await searchCompanies(term);
      const matched = list[0];
      if (list.length === 1 && parseSecurityQuery(term).term.toUpperCase() === matched.code) {
        setSecurity(matched);
      } else {
        setCandidates(list);
      }
      if (!list.length) setError("没有找到匹配证券，请使用股票代码");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSearching(false);
    }
  }
  const attach = useCallback((id: string) => {
    stop.current?.();
    // 服务会从头重放事件，先清空，避免重复
    setActivity(null);
    setRunLog([]);
    stop.current = subscribeValuation(
      id,
      (event) => {
        setInterrupted(false);
        if (event.stage) setStage(event.stage);
        if (event.type === "activity" && typeof event.payload.chars === "number")
          setActivity({ chars: event.payload.chars, preview: event.payload.preview || "" });
        if (event.payload.message) {
          const text = event.payload.message;
          const at = event.at || new Date().toISOString();
          setRunLog((log) => (log[log.length - 1]?.text === text ? log : [...log, { at, text }].slice(-8)));
        }
        if (event.payload.snapshot) setSnapshot(event.payload.snapshot);
        setStatus(
          event.payload.message ||
            (
              {
                collecting: "正在采集财报",
                analyzing: "模型正在分析",
                calculating: "正在计算估值",
                completed: "估值完成",
                cancelled: "已取消",
                failed: "分析失败",
              } as Record<string, string>
            )[event.type] ||
            "模型运行中",
        );
        if (event.type === "completed" && event.payload.report)
          finishWith(event.payload.report);
        if (event.type === "failed" || event.type === "cancelled") {
          setBusy(false);
          setStage("");
          setError(event.payload.error || "");
          clearRunning();
        }
      },
      (closed) => {
        setInterrupted(true);
        setStatus(closed ? "进度连接已关闭，请重新获取任务状态" : "连接中断，正在自动重连…");
      },
    );
  }, [finishWith]);
  useEffect(() => {
    if (!connected) return;
    const running = resume;
    if (!running || loadRunning()?.id !== running.id) return;
    let active = true;
    const id = running.id;
    setBusy(true);
    setError("");
    setInterrupted(false);
    setStatus("正在恢复任务进度…");
    if (running.backend) setBackend(running.backend);
    getValuation(id)
      .then((value) => {
        if (!active) return;
        setJob(id);
        if (value.report) finishWith(value.report);
        else if (!["cancelled", "failed"].includes(value.state)) {
          setBusy(true);
          setStage(value.state);
          attach(id); // 服务会重放这个任务的全部事件，进度与已采集的财报随之恢复
        } else {
          setBusy(false);
          setStatus(value.state === "cancelled" ? "任务已取消" : "");
          if (value.error) setError(value.error);
          clearRunning();
        }
      })
      .catch((err) => {
        if (!active) return;
        // 临时断网时任务仍可能在本机执行，只有确认不存在时才允许重新提交。
        if (err.status !== 404) {
          setInterrupted(true);
          setStatus("暂时无法读取任务，请检查本机服务。恢复进度不会重复调用模型。");
          return;
        }
        setBusy(false);
        setStatus("");
        setError("没能接上之前的任务（本地估值服务可能已重启），请重新开始");
        clearRunning();
      });
    return () => { active = false; };
  }, [connected, resume, finishWith, attach]);
  async function start(reuse = false) {
    if (!security || !canStart) return;
    setJob(null);
    setInterrupted(false);
    setStartedModel(modelId);
    setActivity(null);
    setRunLog([]);
    setError("");
    setStartedBackend(backend);
    setBusy(true);
    setStatus("正在启动");
    setStage("queued");
    // 重跑失败或取消时保留现有报告，直到收到新结果。
    if (!reuse) setSnapshot(null);
    const began = Date.now();
    setStartedAt(began);
    setNow(began);
    try {
      const value = await startValuation({
        security,
        backend,
        modelId,
        ...(reuse ? { snapshot: report?.snapshot ?? snapshot ?? undefined } : {}),
      });
      setJob(value.id);
      saveRunning({ id: value.id, security, backend, model: modelId, startedAt: began });
      if (mounted.current) attach(value.id);
    } catch (e) {
      setError((e as Error).message);
      setStatus(report ? "下方保留上次报告" : "");
      setSnapshot(snapshot);
      setBusy(false);
    }
  }
  return (
    <Page className="valuation-page">
      <div className="valuation-shell">
        <PageTitle>公司估值工作台</PageTitle>
        {!probed && !connected && (
          <div className="plain-card hold-height" style={hold(245, 195)} role="status">
            正在准备…
          </div>
        )}
        <PlainFold
          id="valuation-start"
          title="开始一次估值"
          defaultOpen={connected || !!bridge}
          plain={
            connected
              ? "确认上市公司和模型后，生成三种情景。财务数据和估值结果由程序校验、复算。"
              : probed
                ? "连接这台电脑上已登录的 CLI，也可以直接查看历史报告。"
                : "正在检查本机服务…"
          }
        >
          <div className="valuation-card valuation-setup">
            <div className="valuation-service">
              <p className={connected ? "valuation-connected" : "valuation-muted"}>
                <Server size={14} /> {connected ? "本地服务已连接" : "本地服务未连接"}
              </p>
              {connected && (
                <button
                  className="valuation-rescan"
                  disabled={scanning || busy || searching}
                  onClick={() => void connect(false)}
                >
                  <RefreshCw size={14} />
                  {scanning ? "正在检测 CLI…" : "重新检测 CLI"}
                </button>
              )}
            </div>
            {!connected && (
              <details className="valuation-warning" open={!!bridge}>
                <summary>连接本机估值服务</summary>
                {hostedPage ? (
                  bridge ? (
                    <BridgeSetup state={bridge} onConnected={() => void connect()} />
                  ) : (
                    <p>无法连接本地估值服务，请点“重新连接”。</p>
                  )
                ) : (
                  <p>
                    在 BusinessWeb 目录启动 <code>npm run valuation:server</code>
                    ，同时运行 <code>npm run dev</code>。模型调用使用本机凭证：pi （<code>/login</code> 或 API
                    key）或已登录的 CLI。
                  </p>
                )}
                <div className="valuation-fallback">
                  <button className="valuation-primary" disabled={scanning} onClick={() => void connect()}>
                    <RefreshCw size={14} />
                    {scanning ? "正在连接…" : bridge?.kind === "idle" ? "连接本机服务" : "重新连接"}
                  </button>
                </div>
              </details>
            )}
            {connected &&
              !scanning &&
              ((hostedPage && bridgeOutdated(bridgeVersion)) || noCliDetected(backends)) && (
                <NoCliHint outdated={hostedPage && bridgeOutdated(bridgeVersion)} bridgeVersion={bridgeVersion} />
              )}
            {restored.otherJob && (
              <p className="valuation-warning">
                {restored.otherJob.security
                  ? `${restored.otherJob.security.name}（${restored.otherJob.security.code}）`
                  : "上一次估值"}
                有待恢复的任务。
                <Link to="/valuation">查看上一次任务</Link>，结束后可开始新的估值。
              </p>
            )}
            <div className="valuation-form-grid">
              <div className="valuation-company-input">
                <label htmlFor="valuation-symbol">公司名称或代码</label>
                <div className="valuation-inline">
                  <input
                    id="valuation-symbol"
                    autoComplete="off"
                    value={query}
                    disabled={busy || searching || importing}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setStatus("");
                      setError("");
                      setCandidates([]);
                      setSecurity(null);
                      setSnapshot(null);
                      setReport(null);
                      setOriginal(null);
                    }}
                    placeholder="腾讯 / 600519 / AAPL"
                    onKeyDown={(e) => {
                      if (
                        !e.nativeEvent.isComposing &&
                        e.key === "Enter" &&
                        connected &&
                        !busy &&
                        !searching &&
                        query.trim()
                      )
                        void find();
                    }}
                  />
                  <button
                    disabled={!connected || !query.trim() || searching || busy || importing}
                    onClick={() => void find()}
                  >
                    <Search size={16} />
                    {searching ? "查找中…" : "查找公司"}
                  </button>
                </div>
              </div>
              {connected && (
                <>
                  <div>
                    <label htmlFor="valuation-cli">本地 CLI</label>
                    <select
                      id="valuation-cli"
                      value={backend}
                      disabled={scanning || busy || !backends.some((b) => b.installed)}
                      onChange={(e) => {
                        setError("");
                        setBackend(e.target.value as Backend);
                        remember("valuation-backend", e.target.value);
                      }}
                    >
                      {scanning ? (
                        <option value={backend}>检测中…</option>
                      ) : (
                        (backends.length ? backends : [{ id: "codex" as Backend, installed: false }]).map((b) => (
                          <option key={b.id} value={b.id} disabled={!b.installed}>
                            {backendLabel(b.id)}
                            {b.installed ? "" : "（未安装）"}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                  <div className="valuation-model">
                    <label htmlFor="valuation-model">模型版本</label>
                    <div className="valuation-inline">
                      <select
                        id="valuation-model"
                        value={model}
                        disabled={!installed || scanning || options.loading || busy}
                        onChange={(e) => options.select(e.target.value)}
                      >
                        {!model && (
                          <option value="" disabled>
                            {scanning || options.loading ? "正在读取模型…" : "请选择模型"}
                          </option>
                        )}
                        {!models.length && installed && !options.loading && !scanning && (
                          <option value="default">CLI 默认模型（别名）</option>
                        )}
                        {models.map((m) => (
                          <option key={m.modelId} value={m.modelId}>
                            {m.displayName}
                            {m.availability === "verified"
                              ? " · 已验证"
                              : m.availability === "unavailable"
                                ? " · 上次失败"
                                : ""}
                          </option>
                        ))}
                        <option value="manual">手动填写模型 ID</option>
                      </select>
                      <button
                        aria-label="刷新模型版本"
                        title="刷新模型版本"
                        disabled={!installed || options.loading || scanning || busy}
                        onClick={options.refresh}
                      >
                        <RefreshCw size={16} />
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
            {connected && !busy && !security && !candidates.length && !query && (
              <div className="valuation-examples">
                <span>试一试</span>
                {[
                  ["贵州茅台", "600519"],
                  ["腾讯", "00700"],
                  ["苹果", "AAPL"],
                ].map(([name, ticker]) => (
                  <button key={ticker} disabled={searching} onClick={() => void find(ticker)}>
                    {name} {ticker}
                  </button>
                ))}
              </div>
            )}
            {connected && !scanning && !installed && backends.some((b) => b.installed) && (
              <p role="status" className="valuation-warning">
                上次使用的 CLI 当前不可用，请选择其他已安装的 CLI。
              </p>
            )}
            {model === "manual" && (
              <label className="valuation-manual">
                具体模型 ID
                <input
                  value={manual}
                  maxLength={200}
                  disabled={busy}
                  onChange={(e) => options.setManual(e.target.value)}
                  placeholder="填写此 CLI 支持的完整模型 ID"
                />
              </label>
            )}
            {options.error && (
              <p role="alert" className="valuation-warning">
                读取模型失败。{options.error}。可以刷新列表，或明确选择默认模型、手动填写 ID。
              </p>
            )}
            {installed && !scanning && !options.loading && !options.error && !model && (
              <p role="status" className="valuation-warning">
                未找到可沿用的模型，请重新选择。
              </p>
            )}
            {candidates.length > 0 && !security && (
              <div className="valuation-candidates" role="group" aria-label="选择上市公司">
                <span>请确认上市公司及交易市场</span>
                {candidates.map((c) => (
                  <button
                    key={c.market + c.code}
                    onClick={() => {
                      setSecurity(c);
                      setQuery(c.code);
                      setCandidates([]);
                    }}
                  >
                    {c.name} · {c.code} · {c.market.toUpperCase()} · {c.quoteCurrency}
                  </button>
                ))}
              </div>
            )}
            {security && (
              <p className="valuation-selection" role="status">
                已选择 {security.name} · {security.market.toUpperCase()} · {security.code} ·{" "}
                {security.quoteCurrency}
              </p>
            )}
            {connected && !busy && (
              <p className="valuation-cli-note">
                {modelId && (
                  <strong>
                    {backendLabel(backend)} · {modelId === "default" ? "CLI 默认模型" : modelId}
                  </strong>
                )}
                <span>开始后，本机 CLI 将财务快照交给模型，可能使用云端服务和账户额度。</span>
              </p>
            )}
            <div className="valuation-actions">
              <button className="valuation-primary" disabled={!canStart} onClick={() => start()}>
                <Play size={15} />
                开始估值
              </button>
              {!busy && (snapshot || report) && security && (
                <button disabled={!canStart} onClick={() => start(true)}>
                  使用同一财报，换模型重跑
                </button>
              )}
              {busy && job && interrupted && (
                <button
                  onClick={() => {
                    stop.current?.();
                    setResume({ id: job, backend: startedBackend });
                  }}
                >
                  <RefreshCw size={14} />
                  恢复任务进度
                </button>
              )}
              {busy && job && (
                <button onClick={() => cancelValuation(job).catch((e) => setError(e.message))}>
                  <Square size={14} />
                  取消任务
                </button>
              )}
            </div>
            {busy ? (
              <div className="valuation-run" role="status" aria-live="polite">
                <p className="valuation-context">
                  {security?.name} · {backendLabel(startedBackend)} ·{" "}
                  {startedModel === "default" ? "CLI 默认模型" : startedModel || "恢复中的任务"}
                </p>
                <ol className="valuation-steps" aria-label="估值进度">
                  {STEPS.map((label, i) => {
                    const current = stepOf(stage);
                    const state = i < current ? "done" : i === current ? "current" : "todo";
                    return (
                      <li key={label} className={`valuation-step is-${state}`}>
                        <span className="valuation-step__dot" aria-hidden="true">
                          {state === "current" ? (
                            <span className="valuation-spinner" />
                          ) : state === "done" ? (
                            "✓"
                          ) : (
                            i + 1
                          )}
                        </span>
                        {label}
                      </li>
                    );
                  })}
                </ol>
                <p className="valuation-progress">
                  <span>{status || "模型运行中"}</span>
                  {startedAt && <span className="valuation-elapsed">已用时 {elapsedText(now - startedAt)}</span>}
                </p>
                {stage === "analyzing" && snapshot && (
                  <p className="valuation-muted">
                    已取得 {Object.values(snapshot.facts).filter((f) => f.value != null).length}{" "}
                    个有效字段，正在生成悲观、基准、乐观三种情景。
                    {!activity?.chars && "部分 CLI 会在分析结束后一次性返回结果。"}
                  </p>
                )}
                {activity && activity.chars > 0 && (
                  <div className="valuation-stream">
                    <span className="valuation-muted">
                      模型已输出 {activity.chars.toLocaleString()} 字 · 最新片段
                    </span>
                    {activity.preview && (
                      <details>
                        <summary>查看原始输出片段</summary>
                        <code>…{activity.preview}</code>
                      </details>
                    )}
                  </div>
                )}
                {runLog.length > 0 && (
                  <ol className="valuation-log" aria-label="运行记录">
                    {runLog.map((e) => (
                      <li key={e.at + e.text}>
                        <time>{new Date(e.at).toLocaleTimeString("zh-CN", { hour12: false })}</time>
                        {e.text}
                      </li>
                    ))}
                  </ol>
                )}
                <p className="valuation-muted">
                  可以在当前标签页切换页面或刷新。请保持本机服务运行，完成后可保存或导出报告。
                </p>
              </div>
            ) : (
              status && (
                <p role="status" className="valuation-progress">
                  {status}
                </p>
              )
            )}
            {error && (
              <p role="alert" className="valuation-error">
                {error}
                {loginHintForError(startedBackend, error) &&
                  `（${backendLabel(startedBackend)} 可能未登录：${loginHintForError(startedBackend, error)}）`}
              </p>
            )}
          </div>
        </PlainFold>
        {probed && !connected && (
          <PlainCard
            testId="valuation-summary"
            rows={[]}
            title="输入公司名，就能粗算值多少钱"
            action={
              <>
                输入公司名或代码。查得到财报时，可以估一个参考价。查不到，可以自己填数。这里的 DCF
                计算器无需连接本机服务。
                <Link className="valuation-quick__go" to={dcfLinkFromValuationQuery(query, security)}>
                  查公司并估算
                </Link>
              </>
            }
          />
        )}
        {snapshot && (busy || !report) && (
          <section className="valuation-card">
            <h2>已取得的财务资料</h2>
            <p>
              {snapshot.security.name} · {Object.values(snapshot.facts).filter((f) => f.value != null).length}{" "}
              个有效字段 · {snapshot.sources.length} 个来源
            </p>
            <details>
              <summary>查看字段明细</summary>
              <p>{Object.keys(snapshot.facts).join(" · ") || "未取得有效指标"}</p>
            </details>
            <p className="valuation-muted">{snapshot.missing.join("；")}</p>
          </section>
        )}
        <section className="valuation-card valuation-archive">
          {(archive.unavailable || archive.corrupt > 0) && <p role="alert">
            {archive.unavailable ? "本机存储读取受限，历史可能不完整。" : `有 ${archive.corrupt} 项记录损坏或冲突，已保留原文。`}
            <Link to="/about#local-backup">备份本机记录</Link>
          </p>}
          <details>
            <summary>历史报告与补充数据</summary>
            <fieldset disabled={busy || searching || importing}>
              <div className="valuation-actions">
                <button onClick={refreshArchive}>刷新历史报告</button>
                <label>
                  导入报告
                  <input
                    type="file"
                    accept=".json"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      setImporting(true);
                      e.target.value = "";
                      try {
                        const r = importReport(await file.text());
                        showReport(r);
                      } catch (err) {
                        setError((err as Error).message);
                      } finally {
                        setImporting(false);
                      }
                    }}
                  />
                </label>
              </div>
              {saved.length > 0 && <label>搜索本机报告（{filtered.length} / {saved.length}）
                <input type="search" placeholder="名称、代码、模型或日期" value={archiveQuery}
                  onChange={e => { setArchiveQuery(e.target.value); setLimit(10); }} />
              </label>}
              {saved.length > 0 && <small>报告正文共约 {Math.ceil(archive.characters / 1024)} 千字符。
                <Link to="/about#local-backup">清理前请先备份</Link></small>}
              {archiveMessage && <p role="status">{archiveMessage}</p>}
              {filtered.slice(0, limit).map(r => (
                <div className="valuation-history-row" key={reportIdentity(r)}>
                  <button onClick={() => showReport(r)}>
                    {r.snapshot.security.name} · {r.backend} / {r.resolvedModelId || r.requestedModelId} · {new Date(r.createdAt).toLocaleString("zh-CN")}
                  </button>
                  {archive.standalone.has(reportIdentity(r)) && <button onClick={() => {
                    if (!window.confirm(`确认已备份并移除「${r.snapshot.security.name}」${new Date(r.createdAt).toLocaleString("zh-CN")} 的本机历史报告？此操作无法撤销。`)) return;
                    setArchiveMessage(removeStandaloneReport(r) ?? "已移除本机历史报告。");
                    refreshArchive();
                  }}>移除</button>}
                </div>
              ))}
              {filtered.length > limit && <button onClick={() => setLimit(limit + 10)}>再显示 10 份报告</button>}
              <p>自动数据不足时，可补充带来源的财务快照 JSON。金额使用基础货币单位，并保留字段期间与来源。</p>
              <textarea
                aria-label="补充财务快照"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                rows={5}
                placeholder="粘贴 FinancialSnapshot JSON"
              />
              <button
                onClick={() => {
                  try {
                    const value = JSON.parse(draft),
                      check = validateSnapshot(value);
                    if (!check.ok) throw new Error(check.errors.join("；"));
                    const sourceId = "userProvided";
                    value.sources.push({
                      id: sourceId,
                      title: "用户补充财务资料",
                      url: "",
                    });
                    Object.values(value.facts).forEach((f) => {
                      (f as { sourceId: string }).sourceId = sourceId;
                    });
                    setReport(null);
                    setOriginal(null);
                    setError("");
                    setQuery(value.security.code);
                    setCandidates([]);
                    clearLast();
                    setSnapshot(value);
                    setSecurity(value.security);
                    setStatus("已加载补充财报，请选择模型并点击「使用同一财报，换模型重跑」");
                  } catch (e) {
                    setError((e as Error).message);
                  }
                }}
              >
                加载补充资料
              </button>
            </fieldset>
          </details>
        </section>
        {busy ? null : report ? (
          <>
            {comparable.length > 0 && (
              <section className="valuation-card">
                <h2>模型结果对比</h2>
                {newer && <p>
                  本机另一份报告的营收期末已更新至 {newer.snapshot.facts.revenue.periodEnd}，当前为 {report.snapshot.facts.revenue.periodEnd}。
                  <button onClick={() => setCompare(newer)}>对比更新期数据</button>
                </p>}
                <select
                  aria-label="对比历史报告"
                  value={compare?.createdAt || ""}
                  onChange={(e) => setCompare(comparable.find((r) => r.createdAt === e.target.value) || null)}
                >
                  <option value="">选择同一家公司的报告</option>
                  {comparable.map((r) => (
                    <option key={r.createdAt} value={r.createdAt}>
                      {r.backend} / {r.resolvedModelId || r.requestedModelId} · {new Date(r.createdAt).toLocaleString("zh-CN")}
                    </option>
                  ))}
                </select>
                {compare && (
                  <>
                    <p>
                      {JSON.stringify(compare.snapshot) === JSON.stringify(report.snapshot)
                        ? compare.assumptions.scenarios.base.year === report.assumptions.scenarios.base.year
                          ? "两份报告使用同一财务快照"
                          : "基准情景预测年份不同，未判断估值分歧。"
                        : "财务快照有差异，未判断估值分歧。请核对数据日期与口径。"}
                    </p>
                    <ReportDifferences previous={compare} current={report} adjusted={!!original && original !== report} />
                    {compare.snapshot.security.quoteCurrency === report.snapshot.security.quoteCurrency &&
                      compare.assumptions.scenarios.base.year === report.assumptions.scenarios.base.year && (
                        <div className="valuation-table-wrap">
                          <table>
                            <thead>
                              <tr>
                                <th>基准情景现值（{report.snapshot.security.quoteCurrency}）</th>
                                <th>
                                  {report.backend} / {report.resolvedModelId || report.requestedModelId} · {report.snapshot.asOf}
                                </th>
                                <th>
                                  {compare.backend} / {compare.resolvedModelId || compare.requestedModelId} · {compare.snapshot.asOf}
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {METHODS.map((m) => (
                                <tr key={m}>
                                  <th>{METHOD_LABELS[m]}</th>
                                  <td>{presentValue(report, m)?.toFixed(2) ?? "无可用现值"}</td>
                                  <td>{presentValue(compare, m)?.toFixed(2) ?? "无可用现值"}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                  </>
                )}
              </section>
            )}
            <Results
              key={original && reportIdentity(original)}
              onSaved={refreshArchive}
              originalCreatedAt={original?.createdAt}
              report={report}
              onReset={original && original !== report ? () => showReport(original) : undefined}
              onChange={(value) => {
                setReport(value);
                saveLast(value);
              }}
            />
          </>
        ) : (
          <section className="valuation-empty">
            <BarChart3 size={36} />
            <h2>一家公司，多种估值视角</h2>
            <p>P/E · PEG · P/S · P/B · DCF · 多阶段 DCF</p>
            <p>每种方法分别呈现适用性、三情景结果和关键假设。</p>
          </section>
        )}
      </div>
    </Page>
  );
}
